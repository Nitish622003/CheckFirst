import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: string;
  onReset?: () => void;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Catches rendering and lazy-chunk failures in React subtrees so one broken screen
 * never whites-out the entire app shell.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : 'Unexpected interface error.';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error(`[ErrorBoundary${this.props.scope ? `:${this.props.scope}` : ''}]`, error, info.componentStack);
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    return (
      <div
        role="alert"
        className="card-atelier mx-auto my-6 max-w-lg p-6 text-center"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--danger-border)',
          color: 'var(--text-main)',
        }}
      >
        <div
          className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
          }}
        >
          <AlertTriangle size={22} />
        </div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--text-main)' }}>
          {this.props.scope ? `${this.props.scope} couldn\u2019t load` : 'Something went wrong'}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Your saved vault data is intact. Retry rendering this view or reload the app shell.
        </p>
        {this.state.message && (
          <pre
            className="mt-3 max-h-24 overflow-auto rounded-lg px-3 py-2 text-left font-mono text-[11px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-muted)',
              border: '1px solid var(--border-line)',
            }}
          >
            {this.state.message}
          </pre>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={this.handleRetry}
            className="tactile inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <RotateCcw size={14} /> Retry View
          </button>
          <button
            type="button"
            onClick={this.handleReload}
            className="tactile surface-subtle inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            style={{ color: 'var(--text-main)' }}
          >
            <RefreshCw size={14} /> Reload App
          </button>
        </div>
      </div>
    );
  }
}
