import { env, pipeline } from '@huggingface/transformers';

type FeatureExtractor = (
  texts: string | string[],
  options?: { pooling: 'mean'; normalize: boolean }
) => Promise<{ tolist: () => number[][] }>;

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';

// Force 100% offline local execution from bundled public/models & public/ort-wasm assets.
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = '/models/';
env.useBrowserCache = false;
if (env.backends?.onnx?.wasm) {
  const wasmUrl =
    typeof self !== 'undefined' && self.location?.origin
      ? new URL('/ort-wasm/ort-wasm-simd-threaded.jsep.wasm', self.location.origin).href
      : '/ort-wasm/ort-wasm-simd-threaded.jsep.wasm';
  // Use inlined JS glue from ort.bundle while loading local .wasm binary cleanly in both vite dev & Capacitor APK.
  env.backends.onnx.wasm.wasmPaths = { wasm: wasmUrl };
  // Capacitor WebView lacks COOP/COEP SharedArrayBuffer, so keep single-threaded SIMD WASM.
  if (typeof self !== 'undefined' && !self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

const PROTOTYPES = {
  scam: [
    'Urgent warning that bank account or KYC will be blocked unless clicking verification link',
    'Asking for one time password OTP PIN CVV or small verification payment to release parcel or prize',
    'Threatening immediate legal arrest disconnection or suspension unless acting within hours',
  ],
  trap: [
    'Subscription automatically renews for a full term unless cancelled weeks prior in writing',
    'Security deposit or advance fee is strictly non refundable with early termination lock in penalty',
    'Provider reserves sole discretion to change prices terms or enter premises without prior notice',
  ],
  legit: [
    'Standard purchase receipt invoice order delivered summary or confirmed appointment message',
    'Informational bank alert confirming payment completed with no suspicious link or demand',
  ],
};

let extractorPromise: Promise<FeatureExtractor> | null = null;
let prototypeVecs: { scam: number[][]; trap: number[][]; legit: number[][] } | null = null;

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

async function getExtractor(): Promise<FeatureExtractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      self.postMessage({
        type: 'status',
        state: 'downloading',
        progressPct: 18,
        detail: 'Loading bundled MiniLM ONNX model (100% offline)...',
      });
      const pipe = await pipeline('feature-extraction', MODEL_ID, {
        dtype: 'q8',
        local_files_only: true,
        progress_callback: (p: { status?: string; progress?: number; file?: string }) => {
          if (typeof p.progress === 'number') {
            self.postMessage({
              type: 'status',
              state: 'downloading',
              progressPct: Math.max(18, Math.round(p.progress)),
              detail: p.file ? `Loading ${p.file} locally...` : 'Warming bundled ONNX neural weights...',
            });
          }
        },
      });
      return pipe as unknown as FeatureExtractor;
    })().catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

async function ensureReady() {
  const extractor = await getExtractor();
  if (!prototypeVecs) {
    const [scamRes, trapRes, legitRes] = await Promise.all([
      extractor(PROTOTYPES.scam, { pooling: 'mean', normalize: true }),
      extractor(PROTOTYPES.trap, { pooling: 'mean', normalize: true }),
      extractor(PROTOTYPES.legit, { pooling: 'mean', normalize: true }),
    ]);
    prototypeVecs = {
      scam: scamRes.tolist(),
      trap: trapRes.tolist(),
      legit: legitRes.tolist(),
    };
  }
  self.postMessage({
    type: 'status',
    state: 'ready',
    progressPct: 100,
    detail: 'Offline Neural AI Active (Bundled MiniLM-L6-v2)',
  });
  return extractor;
}

self.addEventListener('message', async (event: MessageEvent<{ id: string; action: 'warmup' | 'embed' | 'score'; text?: string }>) => {
  const { id, action, text = '' } = event.data;
  try {
    const extractor = await ensureReady();
    if (action === 'warmup') {
      self.postMessage({ id, ok: true, result: true });
      return;
    }

    const clipped = text.slice(0, 2000);
    const out = await extractor(clipped, { pooling: 'mean', normalize: true });
    const vec = out.tolist()[0];

    if (action === 'embed') {
      self.postMessage({ id, ok: true, result: vec });
      return;
    }

    // Semantic prototype similarity
    const protos = prototypeVecs!;
    const maxCos = (vecs: number[][]) => Math.max(...vecs.map((v) => cosine(vec, v)));
    const scamSim = maxCos(protos.scam);
    const trapSim = maxCos(protos.trap);
    const legitSim = maxCos(protos.legit);

    let topConcept = 'General neutral text';
    if (scamSim >= trapSim && scamSim >= legitSim && scamSim > 0.34) {
      topConcept = 'Matches social-engineering / credential-lure semantics';
    } else if (trapSim >= scamSim && trapSim >= legitSim && trapSim > 0.34) {
      topConcept = 'Matches restrictive auto-renewal / penalty clause semantics';
    } else if (legitSim > 0.35) {
      topConcept = 'Matches routine informational / receipt semantics';
    }

    self.postMessage({
      id,
      ok: true,
      result: { scamSim, trapSim, legitSim, topConcept },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Neural worker failed';
    self.postMessage({
      type: 'status',
      state: 'error',
      progressPct: 0,
      detail: msg,
    });
    self.postMessage({ id, ok: false, error: msg });
  }
});
