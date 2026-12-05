import type { AnalysisReport, FindingItem, NeuralSemanticScore, RiskLevel } from '../domain/types';
import { newId, nowUtc } from '../utils/ids';
import { classifyTextWithMl } from './mlClassifier';
import { extractDeadlineHints } from './radarEngine';

const MAX_CONTRACT_LEN = 40_000;

interface ClauseRule {
  id: string;
  tag: string;
  severity: RiskLevel;
  pattern: RegExp;
  negationGuard?: RegExp;
  title: string;
  detail: string;
  question: string;
}

const CLAUSE_RULES: ClauseRule[] = [
  {
    id: 'auto_renew',
    tag: 'AUTO-RENEW TRAP',
    severity: 'warn',
    pattern: /\b(?:automatically\s+renew|auto[- ]?renew(?:s|al)?)\b/i,
    negationGuard: /\b(?:does\s+not|will\s+not|no)\s+auto[- ]?renew/i,
    title: 'Automatically renews unless cancelled ahead of time',
    detail: 'Set a reminder ahead of the notice window so you avoid unwanted renewal charges.',
    question: 'Can auto-renewal be disabled now so the plan ends after the current term?',
  },
  {
    id: 'notice_window',
    tag: 'ADVANCE NOTICE',
    severity: 'warn',
    pattern: /\b(?:cancel(?:led)?|notice)\b.{0,35}\b\d{1,3}\s*days?\s*(?:prior|before|in\s+advance)\b/i,
    title: 'Requires early written notice before cancellation',
    detail: 'Missing the notice cutoff often locks you into another full billing period.',
    question: 'What is the exact cutoff date to cancel without penalty?',
  },
  {
    id: 'non_refundable',
    tag: 'NO REFUNDS',
    severity: 'warn',
    pattern: /\b(?:non[- ]?refundable|no\s+refunds?|waives?\s+all\s+pro[- ]?rata\s+refunds?)\b/i,
    title: 'Payments or deposits marked non-refundable',
    detail: 'Once paid, you may lose partial refunds if you stop early.',
    question: 'Are prorated refunds possible if cancelled within the first 14 days?',
  },
  {
    id: 'lock_in',
    tag: 'LOCK-IN / EXIT FEE',
    severity: 'high',
    pattern: /\b(?:early\s+termination\s+fee|lock[- ]?in\s+period|minimum\s+commitment|liquidated\s+damages)\b/i,
    title: 'Includes a lock-in period or early cancellation penalty',
    detail: 'Leaving early may cost an exit fee or remaining balance.',
    question: 'What is the exact exit fee if I need to cancel early?',
  },
  {
    id: 'unilateral',
    tag: 'ONE-SIDED CHANGES',
    severity: 'warn',
    pattern: /\b(?:at\s+(?:our|its)\s+sole\s+discretion|without\s+prior\s+notice|modify\s+(?:fees|terms)\s+at\s+any\s+time)\b/i,
    title: 'Allows terms or fees to change without prior notice',
    detail: 'The provider can alter rules or pricing unilaterally with minimal warning.',
    question: 'Will you give at least 30 days written notice before changing prices or terms?',
  },
  {
    id: 'deposit_trap',
    tag: 'DEPOSIT DEDUCTION',
    severity: 'high',
    pattern: /\b(?:forfeit\s+(?:the\s+)?security\s+deposit|deduct\s+painting|enter\s+(?:the\s+premises\s+)?without\s+notice)\b/i,
    title: 'Risky rental deposit or entry clause spotted',
    detail: 'Normal wear-and-tear painting or unannounced entry clauses frequently cause deposit disputes.',
    question: 'Can we clarify that normal wear and tear will not be deducted from the security deposit?',
  },
  {
    id: 'arbitration',
    tag: 'LEGAL WAIVER',
    severity: 'warn',
    pattern: /\b(?:binding\s+arbitration|waive\s+(?:your\s+)?right\s+to|indemnify\s+and\s+hold\s+harmless)\b/i,
    title: 'Limits your right to dispute in regular court',
    detail: 'Disputes must go through private arbitration instead of public court.',
    question: 'Does this clause allow small-claims resolution for billing disputes?',
  },
];

export function analyzeFinePrint(
  rawText: string,
  rulepackVersion = '2026.11.2',
  neural?: NeuralSemanticScore | null
): AnalysisReport {
  const text = rawText.slice(0, MAX_CONTRACT_LEN);
  const sentences = text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12)
    .slice(0, 400);

  const findings: FindingItem[] = [];
  const matchedRuleIds = new Set<string>();
  const questions: string[] = [];

  for (const sentence of sentences) {
    for (const rule of CLAUSE_RULES) {
      if (matchedRuleIds.has(rule.id)) continue;
      if (rule.negationGuard && rule.negationGuard.test(sentence)) continue;
      if (rule.pattern.test(sentence)) {
        matchedRuleIds.add(rule.id);
        findings.push({
          tag: rule.tag,
          source: 'rule',
          severity: rule.severity,
          title: rule.title,
          detail: rule.detail,
          excerpt: sentence.slice(0, 220),
        });
        questions.push(rule.question);
      }
    }
  }

  const ml = classifyTextWithMl(text);
  const mlScore = ml.trapRiskScore;
  if (mlScore >= 55 && ml.topFeatures.length > 0) {
    findings.push({
      tag: 'ML CLAUSE PATTERN',
      source: 'ml',
      severity: mlScore >= 75 ? 'high' : 'warn',
      title: `ML classifier detected restrictive contract language (${mlScore}%)`,
      detail: `Triggered terms: ${ml.topFeatures.join(', ')}.`,
    });
  }

  let neuralTrapScore: number | null = null;
  if (neural) {
    const net = Math.max(0, Math.min(100, Math.round((neural.trapSim - neural.legitSim * 0.4) * 140)));
    neuralTrapScore = net;
    if (neural.trapSim >= 0.35 && neural.trapSim > neural.legitSim) {
      findings.push({
        tag: 'NEURAL CLAUSE MATCH',
        source: 'neural',
        severity: neural.trapSim >= 0.48 ? 'high' : 'warn',
        title: `Clause resembles restrictive lock-in language (${Math.round(neural.trapSim * 100)}%)`,
        detail: neural.topConcept,
      });
    }
  }

  const deadlineHints = extractDeadlineHints(text);
  const hasHigh = findings.some((f) => f.severity === 'high');
  const detScore = hasHigh ? 78 : findings.length > 0 ? 48 : 8;
  const finalScore =
    neuralTrapScore !== null
      ? Math.min(100, Math.round(detScore * 0.55 + mlScore * 0.25 + neuralTrapScore * 0.2))
      : Math.min(100, Math.round(detScore * 0.72 + mlScore * 0.28));
  const riskLevel: RiskLevel = hasHigh || finalScore >= 58 ? 'high' : findings.length > 0 || finalScore >= 32 ? 'warn' : 'low';

  if (findings.length === 0) {
    findings.push({
      tag: 'NO OBVIOUS TRAPS',
      source: 'rule',
      severity: 'low',
      title: 'No auto-renewal, lock-in, or deposit traps spotted',
      detail: 'Still verify key dates, total cost, and cancellation notice before signing.',
    });
  }

  return {
    id: newId(),
    kind: 'fine_print',
    riskLevel,
    score: finalScore,
    headline:
      riskLevel === 'low'
        ? 'Terms look standard'
        : `${findings.length} term${findings.length > 1 ? 's' : ''} to review`,
    summary:
      riskLevel === 'low'
        ? 'Status: No auto-renewal or hidden lock-in clauses detected.\nNext step: Confirm billing dates and total price before signing.'
        : 'Review: Check highlighted fee or renewal clauses below.\nNext step: Copy the clarification questions before signing.',
    findings,
    ensemble: {
      deterministicScore: detScore,
      mlScore,
      neuralScore: neuralTrapScore,
      neuralActive: neuralTrapScore !== null,
      mlLabel: ml.predicted,
      neuralConcept: neural?.topConcept,
      finalScore,
    },
    urlXRay: [],
    suggestedReply: questions.length > 0 ? `Before I sign, could you clarify:\n• ${questions.slice(0, 3).join('\n• ')}` : undefined,
    deadlineHints,
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
