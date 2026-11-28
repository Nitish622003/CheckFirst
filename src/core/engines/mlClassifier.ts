/**
 * Classical Machine Learning Text Classifier (Multinomial Naive Bayes over Word Unigrams + Bigrams).
 * Deterministic, zero-latency (<2ms), runs offline on-device with zero LLM cost.
 */

export type MlCategory = 'scam' | 'trap' | 'bill' | 'legit';

export interface MlClassification {
  predicted: MlCategory;
  probs: Record<MlCategory, number>;
  scamRiskScore: number; // 0..100
  trapRiskScore: number; // 0..100
  topFeatures: string[];
}

const TRAINING_CORPUS: Record<MlCategory, string[]> = {
  scam: [
    'urgent your bank account will be blocked in 2 hours update kyc pan immediately',
    'verify otp pin cvv now or your debit card gets suspended today',
    'congratulations you won lottery prize claim reward link click here',
    'customs parcel held pay nominal verification fee to release delivery',
    'final warning legal action arrest warrant pending verify identity link',
    'hdfc sbi icici axis kyc expired click link to avoid account freeze',
    'income tax refund approved submit bank card details to receive money',
    'part time work from home earn daily task telegram whatsapp salary',
    'netflix billing failed update card info within 24 hours account suspended',
    'your electricity connection disconnected tonight call urgent helpline number',
  ],
  trap: [
    'membership automatically renews for 12 months unless cancelled 30 days prior',
    'all fees and security deposit are non refundable under any circumstances',
    'early termination fee and lock in period applies if cancelled before term',
    'company may modify fees terms at its sole discretion without prior notice',
    'binding arbitration waive right to court jury class action indemnify harmless',
    'landlord may deduct painting charges from security deposit and enter without notice',
    'free trial converts automatically into paid annual subscription on day 7',
    'late payment penalty compounded interest per day charged automatically',
  ],
  bill: [
    'subtotal gst cgst sgst service charge grand total payable invoice',
    'butter naan paneer tikka masala cold coffee tax invoice total paid',
    'electricity bill consumer number due date amount payable upi receipt',
    'hospital consultation pharmacy lab test total amount paid receipt',
    'amazon order invoice item price quantity discount shipping total',
  ],
  legit: [
    'rs 450 debited from account via upi on 28 nov available balance',
    'your amazon order has been delivered thank you for shopping with us',
    'appointment confirmed for tomorrow at 10 am with dr sharma clinic',
    'hi are we still meeting at 6 pm for dinner near metro station',
    'your one time password is valid for 10 minutes do not share with anyone',
    'flight boarding pass seat 14a gate 5 departure 07 30 am confirmed',
  ],
};

function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9₹$]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const bigrams: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    bigrams.push(`${words[i]}_${words[i + 1]}`);
  }
  return [...words, ...bigrams];
}

// Pre-compute smoothed log probabilities once at module load
const CLASSES: MlCategory[] = ['scam', 'trap', 'bill', 'legit'];
const vocab = new Set<string>();
const classTokenCounts: Record<MlCategory, Map<string, number>> = {
  scam: new Map(),
  trap: new Map(),
  bill: new Map(),
  legit: new Map(),
};
const totalTokensPerClass: Record<MlCategory, number> = { scam: 0, trap: 0, bill: 0, legit: 0 };

for (const cls of CLASSES) {
  for (const sample of TRAINING_CORPUS[cls]) {
    for (const tok of tokenize(sample)) {
      vocab.add(tok);
      classTokenCounts[cls].set(tok, (classTokenCounts[cls].get(tok) ?? 0) + 1);
      totalTokensPerClass[cls]++;
    }
  }
}

const VOCAB_SIZE = vocab.size;

function logLikelihood(tok: string, cls: MlCategory): number {
  const count = classTokenCounts[cls].get(tok) ?? 0;
  return Math.log((count + 1) / (totalTokensPerClass[cls] + VOCAB_SIZE));
}

export function classifyTextWithMl(text: string): MlClassification {
  const tokens = tokenize(text.slice(0, 12_000));
  if (tokens.length === 0) {
    return {
      predicted: 'legit',
      probs: { scam: 0.1, trap: 0.1, bill: 0.1, legit: 0.7 },
      scamRiskScore: 10,
      trapRiskScore: 10,
      topFeatures: [],
    };
  }

  const logScores: Record<MlCategory, number> = {
    scam: Math.log(0.25),
    trap: Math.log(0.25),
    bill: Math.log(0.25),
    legit: Math.log(0.25),
  };

  const featureLift: Array<{ tok: string; lift: number }> = [];

  for (const tok of tokens) {
    for (const cls of CLASSES) {
      logScores[cls] += logLikelihood(tok, cls);
    }
    if (!tok.includes('_') && vocab.has(tok)) {
      const scamVsLegit = logLikelihood(tok, 'scam') - logLikelihood(tok, 'legit');
      const trapVsLegit = logLikelihood(tok, 'trap') - logLikelihood(tok, 'legit');
      const bestLift = Math.max(scamVsLegit, trapVsLegit);
      if (bestLift > 0.6) featureLift.push({ tok, lift: bestLift });
    }
  }

  // Softmax normalization
  const maxLog = Math.max(...CLASSES.map((c) => logScores[c]));
  const exps: Record<MlCategory, number> = {
    scam: Math.exp(logScores.scam - maxLog),
    trap: Math.exp(logScores.trap - maxLog),
    bill: Math.exp(logScores.bill - maxLog),
    legit: Math.exp(logScores.legit - maxLog),
  };
  const sumExp = exps.scam + exps.trap + exps.bill + exps.legit;

  const probs: Record<MlCategory, number> = {
    scam: exps.scam / sumExp,
    trap: exps.trap / sumExp,
    bill: exps.bill / sumExp,
    legit: exps.legit / sumExp,
  };

  let predicted: MlCategory = 'legit';
  for (const cls of CLASSES) {
    if (probs[cls] > probs[predicted]) predicted = cls;
  }

  const uniqueFeatures = Array.from(
    new Set(featureLift.sort((a, b) => b.lift - a.lift).map((f) => f.tok))
  ).slice(0, 5);

  return {
    predicted,
    probs,
    scamRiskScore: Math.round(probs.scam * 100),
    trapRiskScore: Math.round(probs.trap * 100),
    topFeatures: uniqueFeatures,
  };
}
