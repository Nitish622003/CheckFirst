import type { CheckKind, NeuralSemanticScore } from '../domain/types';
import type { IAnalyzerEngine } from '../ports/interfaces';
import { analyzeBillMath } from './billMathEngine';
import { analyzeCareDocument } from './careEngine';
import { analyzeFinePrint } from './finePrintEngine';
import { analyzeScamMessage } from './scamEngine';

export function detectCheckKind(text: string): CheckKind {
  const hasUrlOrScamSignal =
    /(?:https?|upi|intent):\/\/|www\.|\b(?:otp|kyc|cvv|suspended|blocked|claim\s+prize|customs\s+fee|anydesk|teamviewer|quicksupport|rustdesk|trai|digital\s+arrest|customer\s*care)\b/i.test(
      text
    );
  const priceLines = text
    .split(/\r?\n/)
    .filter((l) => /(-?\s*[₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)\s*$/.test(l.trim())).length;
  const hasFinePrintSignals =
    /\b(?:auto[- ]?renew|non[- ]?refundable|lock[- ]?in|sole\s+discretion|arbitration|security\s+deposit|terms\s+and\s+conditions|unless\s+cancelled)\b/i.test(
      text
    );
  const careCueMatches = (
    text.match(
      /\b(?:rx|tablet|capsule|syrup|dosage|mg|mcg|hba1c|tsh|creatinine|hemoglobin|ldl|cholesterol|vitamin\s*d|refill|bd|tds|bid|tid)\b|\b(?:OD|HS|AC|PC)\b/gi
    ) ?? []
  ).length;

  if (priceLines >= 3 || /\b(?:subtotal|grand\s*total|cgst|sgst|service\s*charge)\b/i.test(text)) {
    return 'bill_math';
  }
  if (careCueMatches >= 2 && !hasUrlOrScamSignal) {
    return 'care';
  }
  if (hasFinePrintSignals && text.length > 90) {
    return 'fine_print';
  }
  if (hasUrlOrScamSignal) {
    return 'scam';
  }
  return text.length > 260 ? 'fine_print' : 'scam';
}

export class DeterministicAnalyzer implements IAnalyzerEngine {
  readonly rulepackVersion = '2026.11.2';

  analyze(text: string, preferredKind?: CheckKind, neuralScore?: NeuralSemanticScore | null) {
    const kind = preferredKind ?? detectCheckKind(text);
    switch (kind) {
      case 'bill_math':
        return analyzeBillMath(text, this.rulepackVersion);
      case 'care':
        return analyzeCareDocument(text, this.rulepackVersion);
      case 'fine_print':
        return analyzeFinePrint(text, this.rulepackVersion, neuralScore);
      case 'scam':
      default:
        return analyzeScamMessage(text, this.rulepackVersion, neuralScore);
    }
  }
}
