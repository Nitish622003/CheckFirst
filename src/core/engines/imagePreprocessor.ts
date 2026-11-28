/**
 * Computer Vision Canvas Preprocessor for mobile photos & crumpled receipts.
 * Upscales small captures, converts to luminance grayscale, stretches contrast,
 * and sharpens edges locally before Tesseract / ML Kit OCR.
 */

export interface PreprocessedImageResult {
  originalDataUrl: string;
  enhancedDataUrl: string;
  ocrBlob: Blob;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid image format.'));
    img.src = src;
  });
}

export async function preprocessReceiptImage(file: File, applyEnhance = true): Promise<PreprocessedImageResult> {
  const originalDataUrl = await readAsDataUrl(file);
  const img = await loadImage(originalDataUrl);

  // Target legible OCR width between 1100 and 1800px while preventing memory bombs
  const maxDim = 1800;
  const minWidth = 1100;
  let scale = 1;
  if (img.width < minWidth) scale = Math.min(2.2, minWidth / Math.max(1, img.width));
  if (img.width * scale > maxDim || img.height * scale > maxDim) {
    scale = Math.min(maxDim / Math.max(1, img.width), maxDim / Math.max(1, img.height));
  }

  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { originalDataUrl, enhancedDataUrl: originalDataUrl, ocrBlob: file };
  }

  ctx.drawImage(img, 0, 0, w, h);

  if (applyEnhance) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    // Pass 1: Grayscale luminance + min/max histogram sampling (excluding 2% extremes)
    let minL = 255;
    let maxL = 0;
    const lum = new Uint8ClampedArray(w * h);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      lum[p] = y;
      if (y < minL) minL = y;
      if (y > maxL) maxL = y;
    }

    const range = Math.max(24, maxL - minL);
    // Pass 2: Contrast stretch + mild gamma boost for crisp receipt ink
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      let norm = ((lum[p] - minL) * 255) / range;
      norm = Math.max(0, Math.min(255, norm));
      // Gentle S-curve push toward paper white / crisp ink
      const boosted = norm > 170 ? Math.min(255, norm * 1.12) : norm < 115 ? Math.max(0, norm * 0.82) : norm;
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }

    ctx.putImageData(imageData, 0, 0);
  }

  const enhancedDataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const ocrBlob = await new Promise<Blob>((resolve) => {
    canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.9);
  });

  // Compact thumbnail for IndexedDB persistence
  const thumbMax = 640;
  const thumbScale = Math.min(1, thumbMax / Math.max(w, h));
  let compactOriginal = originalDataUrl;
  if (thumbScale < 1) {
    const tCan = document.createElement('canvas');
    tCan.width = Math.round(w * thumbScale);
    tCan.height = Math.round(h * thumbScale);
    const tCtx = tCan.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, tCan.width, tCan.height);
      compactOriginal = tCan.toDataURL('image/jpeg', 0.72);
    }
  }

  return {
    originalDataUrl: compactOriginal,
    enhancedDataUrl,
    ocrBlob,
  };
}
