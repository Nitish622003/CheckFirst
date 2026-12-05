import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOFT_MODE = process.argv.includes('--soft');

const ORT_SRC_DIR = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist');
const ORT_DEST_DIR = path.join(ROOT, 'public', 'ort-wasm');
const ORT_FILES = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
];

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

function copyOrtWasm() {
  ensureDir(ORT_DEST_DIR);
  for (const name of ORT_FILES) {
    const src = path.join(ORT_SRC_DIR, name);
    const dest = path.join(ORT_DEST_DIR, name);
    if (!isNonEmptyFile(src)) {
      throw new Error(`Missing ONNX Runtime asset in node_modules: ${src}`);
    }
    const srcSize = fs.statSync(src).size;
    const destSize = isNonEmptyFile(dest) ? fs.statSync(dest).size : -1;
    if (destSize !== srcSize) {
      fs.copyFileSync(src, dest);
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
