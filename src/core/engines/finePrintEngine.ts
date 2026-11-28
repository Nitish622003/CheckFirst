import type { AnalysisReport, FindingItem, RiskLevel } from '../domain/types';
import { newId, nowUtc } from '../utils/ids';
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
    title: 'Automatically renews unless you cancel ahead of time',
    detail: 'Set a reminder ahead of the notice window so you are not charged for another full cycle.',
    question: 'Can auto-renewal be disabled now so the plan ends at the current term?',
  },
  {
    id: 'notice_window',
    tag: 'ADVANCE NOTICE',
    severity: 'warn',
    pattern: /\b(?:cancel(?:led)?|notice)\b.{0,35}\b\d{1,3}\s*days?\s*(?:prior|before|in\s+advance)\b/i,
    title: 'Requires early written notice before cancellation',
    detail: 'Missing the notice window often triggers an automatic full billing period or penalty.',
    question: 'What is the exact final date to submit cancellation without extra charges?',
  },
  {
    id: 'non_refundable',
    tag: 'NO REFUNDS',
    severity: 'warn',
    pattern: /\b(?:non[- ]?refundable|no\s+refunds?|waives?\s+all\s+pro[- ]?rata\s+refunds?)\b/i,
    title: 'Payments or deposits marked non-refundable',
    detail: 'Once paid, you may not get partial money back if you stop using the service early.',
    question: 'Are prorated refunds allowed if services are cancelled within the first 14 days?',
  },
  {
    id: 'lock_in',
    tag: 'LOCK-IN / EXIT FEE',
    severity: 'high',
    pattern: /\b(?:early\s+termination\s+fee|lock[- ]?in\s+period|minimum\s+commitment|liquidated\s+damages)\b/i,
    title: 'Includes a lock-in period or early cancellation penalty',
    detail: 'Leaving early may cost a penalty fee or remaining balance of the term.',
    question: 'What is the exact exit fee if I need to cancel early?',
  },
  {
    id: 'unilateral',
    tag: 'ONE-SIDED CHANGES',
    severity: 'warn',
    pattern: /\b(?:at\s+(?:our|its)\s+sole\s+discretion|without\s+prior\s+notice|modify\s+(?:fees|terms)\s+at\s+any\s+time)\b/i,
    title: 'Allows terms or fees to change without prior notice',
    detail: 'The provider can alter rules or pricing unilaterally with minimal warning.',
    question: 'Will you provide at least 30 days written notice before any price or term changes?',
  },
  {
    id: 'deposit_trap',
    tag: 'DEPOSIT DEDUCTION',
    severity: 'high',
    pattern: /\b(?:forfeit\s+(?:the\s+)?security\s+deposit|deduct\s+painting|enter\s+(?:the\s+premises\s+)?without\s+notice)\b/i,
    title: 'Risky rental deposit or entry clause spotted',
    detail: 'Normal wear-and-tear painting or unannounced entry clauses often cause deposit disputes.',
    question: 'Can we specify that normal wear and tear will not be deducted from the security deposit?',
  },
  {
    id: 'arbitration',
    tag: 'LEGAL WAIVER',
    severity: 'warn',
    pattern: /\b(?:binding\s+arbitration|waive\s+(?:your\s+)?right\s+to|indemnify\s+and\s+hold\s+harmless)\b/i,
    title: 'Limits your right to dispute in regular court',
    detail: 'Standard in many T&Cs, but means disputes must go through private arbitration.',
    question: 'Does this clause allow small-claims court resolution if there is a billing dispute?',
  },
];

export function analyzeFinePrint(rawText: string, rulepackVersion = '2026.11.1'): AnalysisReport {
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
          severity: rule.severity,
          title: rule.title,
          detail: rule.detail,
          excerpt: sentence.slice(0, 220),
        });
        questions.push(rule.question);
      }
    }
  }

  const deadlineHints = extractDeadlineHints(text);
  const hasHigh = findings.some((f) => f.severity === 'high');
  const riskLevel: RiskLevel = hasHigh ? 'high' : findings.length > 0 ? 'warn' : 'low';

  if (findings.length === 0) {
    findings.push({
      tag: 'NO OBVIOUS TRAPS',
      severity: 'low',
      title: 'No common auto-renewal, lock-in, or deposit traps spotted',
      detail: 'Still verify key numbers (dates, total price, cancellation notice) before signing.',
    });
  }

  return {
    id: newId(),
    kind: 'fine_print',
    riskLevel,
    score: hasHigh ? 75 : findings.length > 0 && riskLevel === 'warn' ? 45 : 5,
    headline:
      riskLevel === 'low'
        ? 'Fine Print Looks Standard'
        : `${findings.length} Fine-Print Clause${findings.length > 1 ? 's' : ''} to Review`,
    summary:
      riskLevel === 'low'
        ? 'None of our common trap clauses matched this excerpt.'
        : 'Review highlighted terms below and send the suggested questions before agreeing.',
    findings,
    suggestedReply: questions.length > 0 ? `Before I sign, could you clarify:\n• ${questions.slice(0, 3).join('\n• ')}` : undefined,
    deadlineHints,
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
