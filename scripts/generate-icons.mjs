import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'icons');

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#059669" />
      <stop offset="100%" stop-color="#0284C7" />
    </linearGradient>
    <linearGradient id="shield" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.98" />
      <stop offset="100%" stop-color="#E2F5EE" stop-opacity="0.92" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#bg)" />
  <path d="M256 76 L396 132 V246 C396 342 332 414 256 444 C180 414 116 342 116 246 V132 Z" fill="url(#shield)" />
  <path d="M204 256 L240 292 L316 210" fill="none" stroke="#047857" stroke-width="32" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const svgBuf = Buffer.from(ICON_SVG, 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'icon.svg'), svgBuf);

  await sharp(svgBuf).resize(192, 192).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, 'icon-192.png'));
  await sharp(svgBuf).resize(512, 512).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, 'icon-512.png'));
  await sharp(svgBuf).resize(180, 180).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, 'apple-touch-icon.png'));
  console.log('[generate-icons] Generated icon.svg, icon-192.png, icon-512.png, and apple-touch-icon.png');
}

main().catch((err) => {
  console.error('[generate-icons] Failed:', err);
  process.exit(1);
});
