import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@huggingface/transformers'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'lucide-react', 'gsap'],
          'vendor-pdf': ['pdfjs-dist'],
          'vendor-ocr': ['tesseract.js'],
          'vendor-nlp': ['chrono-node', 'tldts'],
        },
      },
    },
  },
});
