import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOFT_MODE = process.argv.includes('--soft');

const ORT_SRC_DIR = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist');
const ORT_DEST_DIR = path.join(ROOT, 'public', 'ort-wasm');
const ORT_FILES = [
  'ort-wasm-simd-threaded.jsep.wasm',
];

const OCR_DEST_DIR = path.join(ROOT, 'public', 'ocr');
const OCR_WORKER_SRC = path.join(ROOT, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
const OCR_CORE_DIR = path.join(ROOT, 'node_modules', 'tesseract.js-core');
const OCR_CORE_FILES = [
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm',
];
const OCR_REDUNDANT_FILES = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-lstm.wasm',
];
const OCR_LANG_URLS = [
  'https://tessdata.projectnaptha.com/4.0.0_fast/eng.traineddata.gz',
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz',
  'https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz',
];
const OCR_LANG_DEST = path.join(OCR_DEST_DIR, 'lang', 'eng.traineddata.gz');

const MODEL_BASE_URL = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main';
const MODEL_DEST_DIR = path.join(ROOT, 'public', 'models', 'Xenova', 'all-MiniLM-L6-v2');
const MODEL_FILES = [
  'config.json',
  'special_tokens_map.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_quantized.onnx',
];

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function isNonEmptyFile(filePath) {
  try {
    return fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

function copyIfChanged(src, dest) {
  if (!isNonEmptyFile(src)) return false;
  ensureDir(path.dirname(dest));
  const srcSize = fs.statSync(src).size;
  const destSize = isNonEmptyFile(dest) ? fs.statSync(dest).size : -1;
  if (destSize !== srcSize) {
    fs.copyFileSync(src, dest);
  }
  return true;
}

function copyOrtWasm() {
  ensureDir(ORT_DEST_DIR);
  for (const name of ORT_FILES) {
    const src = path.join(ORT_SRC_DIR, name);
    const dest = path.join(ORT_DEST_DIR, name);
    if (!copyIfChanged(src, dest)) {
      throw new Error(`Missing ONNX Runtime asset in node_modules: ${src}`);
    }
  }
}

function copyLocalOcrRuntime() {
  copyIfChanged(OCR_WORKER_SRC, path.join(OCR_DEST_DIR, 'worker.min.js'));
  for (const name of OCR_CORE_FILES) {
    copyIfChanged(path.join(OCR_CORE_DIR, name), path.join(OCR_DEST_DIR, name));
  }
  for (const redundant of OCR_REDUNDANT_FILES) {
    try {
      fs.unlinkSync(path.join(OCR_DEST_DIR, redundant));
    } catch {
      // ignore if already absent
    }
  }
}

async function ensureLocalOcrLang() {
  if (isNonEmptyFile(OCR_LANG_DEST)) return;
  for (const url of OCR_LANG_URLS) {
    try {
      ensureDir(path.dirname(OCR_LANG_DEST));
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0) continue;
      const tmp = `${OCR_LANG_DEST}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, OCR_LANG_DEST);
      console.log(`[setup-offline-ai] Bundled eng.traineddata.gz (${(buf.byteLength / 1024 / 1024).toFixed(1)} MB) for offline OCR.`);
      return;
    } catch {
      // Try next mirror or allow fallback cleanly
    }
  }
}

async function downloadModelFile(relPath) {
  const dest = path.join(MODEL_DEST_DIR, ...relPath.split('/'));
  if (isNonEmptyFile(dest)) return false;

  ensureDir(path.dirname(dest));
  const url = `${MODEL_BASE_URL}/${relPath}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0) {
    throw new Error(`Empty response downloading ${url}`);
  }
  const tmpDest = `${dest}.tmp`;
  fs.writeFileSync(tmpDest, buf);
  fs.renameSync(tmpDest, dest);
  return true;
}

async function main() {
  copyOrtWasm();
  copyLocalOcrRuntime();
  await ensureLocalOcrLang();

  let downloadedCount = 0;
  for (const relPath of MODEL_FILES) {
    try {
      const downloaded = await downloadModelFile(relPath);
      if (downloaded) downloadedCount++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (SOFT_MODE) {
        console.warn(`[setup-offline-ai] Skipping ${relPath} (${msg}). Run "npm run setup:ai" when online.`);
        return;
      }
      throw err;
    }
  }

  if (downloadedCount > 0) {
    console.log(`[setup-offline-ai] Bundled ${downloadedCount} MiniLM ONNX file(s) + ONNX WASM for 100% offline AI.`);
  }
}

main().catch((err) => {
  console.error('[setup-offline-ai] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
