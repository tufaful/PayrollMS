import {AlertTriangle, RefreshCw, RotateCcw} from 'lucide-react';
import {Component, type ErrorInfo, type ReactNode} from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
  language?: 'en' | 'bn';
  scope?: 'app' | 'module';
  onReset?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {hasError: false, errorMessage: ''};
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({hasError: false, errorMessage: ''});
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn = this.props.language !== 'bn';
    const isModule = this.props.scope === 'module';

    return (
      <div
        className={
          isModule
            ? 'w-full rounded-xl border border-rose-200 bg-rose-50/70 p-8 text-center'
            : 'min-h-screen w-full bg-slate-50 flex items-center justify-center p-6'
        }
        role="alert"
      >
        <div className="mx-auto w-full max-w-md rounded-xl border border-rose-200 bg-white p-6 shadow-sm space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-100 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              {isEn
                ? isModule
                  ? 'This section encountered an error'
                  : 'Something went wrong'
                : isModule
                  ? 'এই অংশটি লোড করতে সমস্যা হয়েছে'
                  : 'অ্যাপ্লিকেশনে একটি ত্রুটি ঘটেছে'}
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Your saved data is safe. You can retry this screen or reload the page.'
                : 'আপনার সংরক্ষিত ডাটা নিরাপদ আছে। পুনরায় চেষ্টা করুন অথবা পেজটি রিলোড করুন।'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {isEn ? 'Try Again' : 'পুনরায় চেষ্টা'}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isEn ? 'Reload Page' : 'রিলোড করুন'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
