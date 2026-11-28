import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ExtractedDoc } from '../../core/domain/types';
import { preprocessReceiptImage } from '../../core/engines/imagePreprocessor';
import type { IOcrEngine, OcrExtractOptions } from '../../core/ports/interfaces';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 35;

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
      onProgress?.(15, 'Reading PDF locally...');
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
      const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES);
      const chunks: string[] = [];

      for (let p = 1; p <= pageCount; p++) {
        onProgress?.(Math.round((p / pageCount) * 85), `Extracting page ${p}/${pageCount}...`);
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
      onProgress?.(100, 'PDF read complete');
      return {
        text: combined || '[Scanned PDF detected — upload a clear photo/screenshot of the page for CV OCR.]',
        sourceKind: 'pdf',
        fileName: file.name,
        mimeType: file.type,
        confidence: combined ? 0.96 : 0.25,
        pageCount,
      };
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name)) {
      onProgress?.(10, 'Running CV contrast enhancement...');
      const pre = await preprocessReceiptImage(file, options?.enhanceContrast ?? true);

      onProgress?.(22, 'Loading local OCR engine...');
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng', undefined, {
        logger: (m: { status?: string; progress?: number }) => {
          if (typeof m.progress === 'number') {
            onProgress?.(Math.min(98, Math.round(25 + m.progress * 73)), m.status ?? 'Recognizing text...');
          }
        },
      });
      try {
        const res = await worker.recognize(pre.ocrBlob);
        onProgress?.(100, 'CV + OCR complete');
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
