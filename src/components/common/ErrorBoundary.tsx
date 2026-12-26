import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, X } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
  onReset?: () => void;
  resetLabel?: string;
  fullScreen?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep failure observable in developer tools without blanking the UI
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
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

    const {
      title = 'Something went wrong while displaying this view',
      description = 'Your study progress is safe. Try going back or reloading the page.',
      resetLabel = 'Try Again',
      fullScreen = false,
      onReset,
    } = this.props;

    return (
      <div
        role="alert"
        className={
          fullScreen
            ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4'
            : 'min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4'
        }
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 text-slate-900 dark:text-slate-100">
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-bold">{title}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {description}
            </p>
            {this.state.message && (
              <p className="text-xs font-mono text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2 break-words">
                {this.state.message}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-11 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white hover:bg-blue-800 text-xs font-semibold cursor-pointer"
            >
              {onReset ? <X className="w-4 h-4" aria-hidden="true" /> : <RotateCcw className="w-4 h-4" aria-hidden="true" />}
              <span>{resetLabel}</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-11 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
