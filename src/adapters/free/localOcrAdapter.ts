import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ExtractedDoc } from '../../core/domain/types';
import { preprocessReceiptImage } from '../../core/engines/imagePreprocessor';
import type { IOcrEngine, OcrExtractOptions } from '../../core/ports/interfaces';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 35;
const MAX_SCANNED_PDF_OCR_PAGES = 4;

async function hasLocalAsset(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

async function createOfflineTesseractWorker(
  onProgress?: (pct: number, label: string) => void,
  progressOffset = 25,
  progressSpan = 73
) {
  const { createWorker } = await import('tesseract.js');
  const [hasWorker, hasLang] = await Promise.all([
    hasLocalAsset('/ocr/worker.min.js'),
    hasLocalAsset('/ocr/lang/eng.traineddata.gz'),
  ]);

  const workerOpts: Record<string, unknown> = {
    logger: (m: { status?: string; progress?: number }) => {
      if (typeof m.progress === 'number') {
        onProgress?.(
          Math.min(98, Math.round(progressOffset + m.progress * progressSpan)),
          m.status ?? 'Recognizing text...'
        );
      }
    },
  };

  if (hasWorker) {
    workerOpts.workerPath = '/ocr/worker.min.js';
    workerOpts.corePath = '/ocr/tesseract-core-simd-lstm.wasm.js';
    workerOpts.workerBlobURL = false;
  }
  if (hasLang) {
    workerOpts.langPath = '/ocr/lang';
  }

  return createWorker('eng', 1, workerOpts);
}

export class LocalOcrAdapter implements IOcrEngine {
  readonly id = 'local-cv-ocr';

  async extractFromText(text: string): Promise<ExtractedDoc> {
    return {
      text: text.slice(0, 40_000),
      sourceKind: 'text',
      confidence: 1,
    };
  }

  async extractFromFile(file: File, options?: OcrExtractOptions): Promise<ExtractedDoc> {
    const onProgress = options?.onProgress;
    if (file.size > MAX_FILE_BYTES) {
      throw new Error('File exceeds the 20 MB safety limit.');
    }

    if (file.type === 'text/plain' || /\.(txt|eml|csv|md)$/i.test(file.name)) {
      const text = await file.text();
      return {
        text: text.slice(0, 40_000),
        sourceKind: 'text',
        fileName: file.name,
        mimeType: file.type,
        confidence: 1,
      };
    }

    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      onProgress?.(12, 'Reading PDF locally...');
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
      const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES);
      const chunks: string[] = [];

      for (let p = 1; p <= pageCount; p++) {
        onProgress?.(Math.round(12 + (p / pageCount) * 45), `Extracting page ${p}/${pageCount}...`);
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        const line = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) chunks.push(line);
      }

      const combined = chunks.join('\n').trim();
      if (combined.length >= 15) {
        onProgress?.(100, 'PDF read complete');
        return {
          text: combined,
          sourceKind: 'pdf',
          fileName: file.name,
          mimeType: file.type,
          confidence: 0.96,
          pageCount,
        };
      }

      // Scanned / image-only PDF: render pages to canvas and OCR automatically
      if (typeof document !== 'undefined') {
        const ocrPages = Math.min(doc.numPages, MAX_SCANNED_PDF_OCR_PAGES);
        const ocrChunks: string[] = [];
        let previewDataUrl: string | undefined;
        let confidenceSum = 0;

        onProgress?.(60, `Scanned PDF detected — running OCR (${ocrPages} page${ocrPages > 1 ? 's' : ''})...`);
        const worker = await createOfflineTesseractWorker(onProgress, 62, 36);
        try {
          for (let p = 1; p <= ocrPages; p++) {
            const page = await doc.getPage(p);
            const viewport = page.getViewport({ scale: 1.8 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            await page.render({ canvasContext: ctx, viewport }).promise;
            const pageBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (!pageBlob) continue;

            const pageFile = new File([pageBlob], `page-${p}.png`, { type: 'image/png' });
            const pre = await preprocessReceiptImage(pageFile, options?.enhanceContrast ?? true);
            if (!previewDataUrl) previewDataUrl = pre.originalDataUrl;

            onProgress?.(Math.min(97, Math.round(62 + (p / ocrPages) * 35)), `Scanning page ${p}/${ocrPages}...`);
            const res = await worker.recognize(pre.ocrBlob);
            const txt = res.data.text.trim();
            if (txt) ocrChunks.push(txt);
            confidenceSum += res.data.confidence ?? 70;
          }
        } finally {
          await worker.terminate();
        }

        const ocrCombined = ocrChunks.join('\n\n').trim();
        onProgress?.(100, 'Scanned PDF OCR complete');
        return {
          text: ocrCombined || '[Scanned PDF had no readable text — try zooming or cropping the key section.]',
          sourceKind: 'pdf',
          fileName: file.name,
          mimeType: file.type,
          previewDataUrl,
          confidence: ocrCombined ? Math.max(0.25, Math.min(0.95, confidenceSum / (ocrPages * 100))) : 0.2,
          pageCount: ocrPages,
        };
      }

      return {
        text: '[Scanned PDF detected — upload a clear photo/screenshot of the page for OCR.]',
        sourceKind: 'pdf',
        fileName: file.name,
        mimeType: file.type,
        confidence: 0.2,
        pageCount,
      };
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name)) {
      onProgress?.(10, 'Running contrast enhancement...');
      const pre = await preprocessReceiptImage(file, options?.enhanceContrast ?? true);

      onProgress?.(22, 'Starting offline OCR...');
      const worker = await createOfflineTesseractWorker(onProgress, 25, 73);
      try {
        const res = await worker.recognize(pre.ocrBlob);
        onProgress?.(100, 'OCR complete');
        return {
          text: res.data.text.trim(),
          sourceKind: 'image',
          fileName: file.name,
          mimeType: file.type,
          previewDataUrl: pre.originalDataUrl,
          enhancedPreviewDataUrl: pre.enhancedDataUrl,
          confidence: Math.max(0, Math.min(1, (res.data.confidence ?? 75) / 100)),
        };
      } finally {
        await worker.terminate();
      }
    }

    throw new Error('Unsupported file type. Use text, PDF, PNG, JPG, or WEBP.');
  }
}
