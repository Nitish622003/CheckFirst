import type { NeuralSemanticScore, NeuralStatus } from '../../core/domain/types';
import type { INeuralEngine } from '../../core/ports/interfaces';

export class NeuralClientAdapter implements INeuralEngine {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(s: NeuralStatus) => void>();
  private status: NeuralStatus = {
    state: 'idle',
    progressPct: 0,
    detail: 'Neural ONNX Engine (23 MB quantized MiniLM) ready to initialize',
    modelName: 'Xenova/all-MiniLM-L6-v2 (q8)',
  };

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      this.worker = new Worker(new URL('../../workers/neural.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent) => {
        const data = event.data;
        if (data?.type === 'status') {
          this.status = {
            ...this.status,
            state: data.state,
            progressPct: data.progressPct,
            detail: data.detail,
          };
          this.emit();
          return;
        }
        if (data?.id && this.pending.has(data.id)) {
          const entry = this.pending.get(data.id)!;
          this.pending.delete(data.id);
          if (data.ok) entry.resolve(data.result);
          else entry.reject(new Error(data.error ?? 'Neural inference error'));
        }
      };
    }
    return this.worker;
  }

  private emit() {
    for (const cb of this.listeners) cb(this.status);
  }

  getStatus(): NeuralStatus {
    return this.status;
  }

  subscribe(listener: (status: NeuralStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private callWorker<T>(action: 'warmup' | 'embed' | 'score', text?: string): Promise<T | null> {
    const w = this.ensureWorker();
    if (!w) return Promise.resolve(null);
    const id = Math.random().toString(36).slice(2);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, 45_000);
      this.pending.set(id, {
        resolve: (v) => {
          window.clearTimeout(timer);
          resolve(v as T);
        },
        reject: () => {
          window.clearTimeout(timer);
          resolve(null);
        },
      });
      w.postMessage({ id, action, text });
    });
  }

  async warmUp(): Promise<boolean> {
    if (this.status.state === 'ready') return true;
    this.status = { ...this.status, state: 'downloading', progressPct: 5, detail: 'Initializing ONNX runtime...' };
    this.emit();
    const ok = await this.callWorker<boolean>('warmup');
    return Boolean(ok);
  }

  async embed(text: string): Promise<number[] | null> {
    if (!text.trim()) return null;
    return this.callWorker<number[]>('embed', text);
  }

  async scoreSemantics(text: string): Promise<NeuralSemanticScore | null> {
    if (!text.trim()) return null;
    return this.callWorker<NeuralSemanticScore>('score', text);
  }
}
