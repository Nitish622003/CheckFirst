import type {
  AnalysisReport,
  CareDecodedItem,
  CareSummary,
  ExtractedDeadlineHint,
  FindingItem,
} from '../domain/types';
import { newId, nowUtc } from '../utils/ids';

const RX_SHORTHAND_MAP: Array<{ pattern: RegExp; code: string; meaning: string }> = [
  { pattern: /\bOD\b/, code: 'OD', meaning: 'Take ONCE daily' },
  { pattern: /\b(?:BD|BID)\b/i, code: 'BD / BID', meaning: 'Take TWICE daily (e.g. morning & night)' },
  { pattern: /\b(?:TDS|TID)\b/i, code: 'TDS / TID', meaning: 'Take 3 TIMES daily (about every 8 hrs)' },
  { pattern: /\bQID\b/i, code: 'QID', meaning: 'Take 4 TIMES daily' },
  { pattern: /\bHS\b/, code: 'HS', meaning: 'Take at BEDTIME' },
  { pattern: /\b(?:SOS|PRN)\b/i, code: 'SOS / PRN', meaning: 'Take ONLY when symptoms occur (as needed)' },
  { pattern: /\bAC\b/, code: 'AC', meaning: 'Take BEFORE meals' },
  { pattern: /\bPC\b/, code: 'PC', meaning: 'Take AFTER meals' },
  { pattern: /\bSTAT\b/i, code: 'STAT', meaning: 'Take IMMEDIATELY as first urgent dose' },
  { pattern: /\bBBF\b/i, code: 'BBF', meaning: 'Take BEFORE breakfast (empty stomach)' },
];

const LAB_MARKERS: Array<{ pattern: RegExp; marker: string; summary: string; question: string }> = [
  {
    pattern: /\bhba1c\b/i,
    marker: 'HbA1c (3-Month Sugar Avg)',
    summary: 'Reflects average blood glucose over ~90 days rather than a single day.',
    question: 'Does my HbA1c trend call for any change in diet, timing, or dose?',
  },
  {
    pattern: /\btsh\b/i,
    marker: 'TSH (Thyroid Screen)',
    summary: 'Measures thyroid stimulating hormone; should be interpreted alongside FT3/FT4 and symptoms.',
    question: 'Should thyroid medication be taken fasting before morning tea/coffee?',
  },
  {
    pattern: /\bcreatinine\b|\begfr\b/i,
    marker: 'Creatinine / eGFR (Kidney Filtration)',
    summary: 'Used to check kidney clearance; critical before adjusting certain painkillers or diabetes tablets.',
    question: 'Are all current medicines safe at this creatinine/eGFR level?',
  },
  {
    pattern: /\b(?:hemoglobin|hb\b|cbc)\b/i,
    marker: 'Hemoglobin / CBC',
    summary: 'Indicates oxygen-carrying red blood cell levels and general blood counts.',
    question: 'If hemoglobin is borderline low, should iron, B12, or folate be checked?',
  },
  {
    pattern: /\b(?:ldl|triglycerides|cholesterol|lipid)\b/i,
    marker: 'Lipid Profile (Cholesterol / LDL)',
    summary: 'Tracks artery lipid fractions (LDL, HDL, triglycerides) over time.',
    question: 'What target LDL number makes sense for my age and risk factors?',
  },
  {
    pattern: /\bvitamin\s*d|25[-\s]?oh\b|\bb12\b/i,
    marker: 'Vitamin D / B12',
    summary: 'Micronutrients tied to fatigue, nerve health, and bone strength.',
    question: 'How many weeks should supplementation continue before re-testing?',
  },
];

function extractRefillDeadlineHints(text: string, refDate = new Date()): ExtractedDeadlineHint[] {
  const hints: ExtractedDeadlineHint[] = [];
  const refillMatch = text.match(
    /\b(?:refill|course|supply|continue|follow[- ]?up|review|next\s+visit)\s*(?:for|in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)\b/i
  );
  if (!refillMatch) return hints;

  const qty = Math.max(1, Number(refillMatch[1]));
  const unit = refillMatch[2].toLowerCase();
  const days = unit.startsWith('week') ? qty * 7 : unit.startsWith('month') ? qty * 30 : qty;
  if (days > 365) return hints;

  const due = new Date(refDate.getTime());
  due.setUTCDate(due.getUTCDate() + Math.max(1, days - 2)); // remind ~2 days ahead of running out

  const isFollowUp = /follow[- ]?up|review|visit/i.test(refillMatch[0]);
  hints.push({
    deadlineType: 'refill',
    title: isFollowUp ? 'Doctor Follow-Up / Review' : `Medicine Refill Due (${qty} ${unit})`,
    merchant: 'Pharmacy / Clinic',
    dueAtUtc: due.toISOString(),
    currency: 'INR',
    billingCycle: 'once',
    confidence: 'high',
  });
  return hints;
}

/**
 * Pure offline Health, Prescription & Parent-Care helper (#8 from brainStorm.md).
 * Decodes cryptic Rx shorthand, explains common lab terms in plain language, and extracts refill/follow-up dates.
 */
export function analyzeCareDocument(rawText: string, rulepackVersion = '2026.11.2'): AnalysisReport {
  const text = rawText.slice(0, 25_000);
  const findings: FindingItem[] = [];
  const decodedInstructions: CareDecodedItem[] = [];

  for (const item of RX_SHORTHAND_MAP) {
    const lines = text.split(/\r?\n/);
    const hitLine = lines.find((l) => item.pattern.test(l));
    if (hitLine) {
      decodedInstructions.push({
        code: item.code,
        meaning: item.meaning,
        context: hitLine.trim().slice(0, 72),
      });
    }
  }

  const labHighlights: Array<{ marker: string; summary: string }> = [];
  const doctorQuestions: string[] = [];

  for (const lab of LAB_MARKERS) {
    if (lab.pattern.test(text)) {
      labHighlights.push({ marker: lab.marker, summary: lab.summary });
      doctorQuestions.push(lab.question);
    }
  }

  const doseLineCount = text
    .split(/\r?\n/)
    .filter((l) => /\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|iu|tab|caps?)\b/i.test(l)).length;

  const documentRole: CareSummary['documentRole'] =
    labHighlights.length > 0 && decodedInstructions.length === 0
      ? 'lab_report'
      : decodedInstructions.length > 0 || doseLineCount > 0 || /\brx\b/i.test(text)
        ? 'prescription'
        : 'care_note';

  for (const dec of decodedInstructions) {
    findings.push({
      tag: `RX ${dec.code}`,
      source: 'rule',
      severity: 'low',
      title: `${dec.code}: ${dec.meaning}`,
      detail: dec.context ? `Matched line: "${dec.context}"` : 'Standard prescription timing abbreviation.',
      excerpt: dec.context,
    });
  }

  for (const lab of labHighlights) {
    findings.push({
      tag: 'LAB MARKER',
      source: 'rule',
      severity: 'low',
      title: lab.marker,
      detail: lab.summary,
    });
  }

  if (/\b(?:sos|steroid|antibiotic|insulin|warfarin|blood\s+thinner)\b/i.test(text)) {
    findings.push({
      tag: 'CARE CAUTION',
      source: 'rule',
      severity: 'warn',
      title: 'Check dose timing & completion rules with your pharmacist',
      detail: 'Antibiotics usually require completing the full course; insulin/blood-thinners require strict dose verification.',
    });
    doctorQuestions.push('Can you confirm the exact stop date vs long-term maintenance medicines?');
  }

  if (doctorQuestions.length === 0) {
    doctorQuestions.push('Should each medicine be taken before or after meals, and how long is the course?');
  }

  const deadlineHints = extractRefillDeadlineHints(text);
  if (deadlineHints.length > 0) {
    findings.push({
      tag: 'REFILL / VISIT RADAR',
      source: 'rule',
      severity: 'warn',
      title: `${deadlineHints[0].title} detected`,
      detail: `Suggested reminder ahead of ${deadlineHints[0].dueAtUtc.slice(0, 10)} so no doses are missed.`,
    });
  }

  if (findings.length === 0) {
    findings.push({
      tag: 'CARE CHECK',
      source: 'rule',
      severity: 'low',
      title: 'No cryptic Rx abbreviations flagged in text',
      detail: 'Add refill duration (e.g. "for 30 days") or save photo proof into Vault for parent-care records.',
    });
  }

  const careSummary: CareSummary = {
    documentRole,
    decodedInstructions,
    labHighlights,
    doctorQuestions: Array.from(new Set(doctorQuestions)).slice(0, 4),
    disclaimer: 'Plain-English educational helper only — always verify medicine doses with your doctor or pharmacist.',
  };

  const hasCaution = findings.some((f) => f.severity === 'warn');
  const riskLevel = hasCaution ? 'warn' : 'low';
  const headline =
    documentRole === 'lab_report'
      ? `Lab Guide — ${labHighlights.length} marker${labHighlights.length === 1 ? '' : 's'} explained`
      : `Prescription Guide — ${decodedInstructions.length} instruction${decodedInstructions.length === 1 ? '' : 's'} decoded`;

  const suggestedReply = [
    'Questions for Doctor / Pharmacist:',
    ...careSummary.doctorQuestions.map((q) => `• ${q}`),
  ].join('\n');

  return {
    id: newId(),
    kind: 'care',
    riskLevel,
    score: hasCaution ? 35 : 10,
    headline,
    summary: careSummary.disclaimer,
    findings,
    ensemble: {
      deterministicScore: hasCaution ? 35 : 10,
      mlScore: 10,
      neuralScore: null,
      neuralActive: false,
      mlLabel: 'Care Document',
      finalScore: hasCaution ? 30 : 10,
    },
    urlXRay: [],
    careSummary,
    suggestedReply,
    deadlineHints,
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
