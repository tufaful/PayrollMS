import {AlertTriangle, CheckCircle2, Info, X, XCircle} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title?: string;
  message: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem {
  id: string;
  title?: string;
  message: string;
  variant: ToastVariant;
  durationMs: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  dismissToast: (id: string) => void;
}

const MAX_VISIBLE_TOASTS = 3;
const DEFAULT_DURATION_BY_VARIANT: Record<ToastVariant, number> = {
  success: 4000,
  info: 4500,
  warning: 5500,
  error: 0, // Stay open until dismissed or replaced
};

const ToastContext = createContext<ToastContextValue | null>(null);

const NOOP = () => {};
const FALLBACK_CONTEXT: ToastContextValue = {
  showToast: NOOP,
  success: NOOP,
  error: NOOP,
  warning: NOOP,
  info: NOOP,
  dismissToast: NOOP,
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? FALLBACK_CONTEXT;
}

export function ToastProvider({children}: {children: ReactNode}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const counterRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    ({title, message, variant = 'info', durationMs}: ToastOptions) => {
      const trimmed = message.trim();
      if (!trimmed) return;
      const effectiveDuration =
        durationMs !== undefined ? durationMs : DEFAULT_DURATION_BY_VARIANT[variant];

      setToasts((prev) => {
        const duplicate = prev.find(
          (item) => item.variant === variant && item.message === trimmed
        );
        if (duplicate) {
          return prev;
        }
        counterRef.current += 1;
        const id = `toast-${Date.now()}-${counterRef.current}`;
        const nextItem: ToastItem = {
          id,
          title,
          message: trimmed,
          variant,
          durationMs: effectiveDuration,
        };
        if (effectiveDuration > 0) {
          const timer = window.setTimeout(() => {
            dismissToast(id);
          }, effectiveDuration);
          timersRef.current.set(id, timer);
        }
        const combined = [...prev, nextItem];
        if (combined.length > MAX_VISIBLE_TOASTS) {
          const removed = combined.slice(0, combined.length - MAX_VISIBLE_TOASTS);
          removed.forEach((r) => {
            const t = timersRef.current.get(r.id);
            if (t !== undefined) {
              window.clearTimeout(t);
              timersRef.current.delete(r.id);
            }
          });
          return combined.slice(combined.length - MAX_VISIBLE_TOASTS);
        }
        return combined;
      });
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (message, title) => showToast({message, title, variant: 'success'}),
      error: (message, title) => showToast({message, title, variant: 'error'}),
      warning: (message, title) => showToast({message, title, variant: 'warning'}),
      info: (message, title) => showToast({message, title, variant: 'info'}),
      dismissToast,
    }),
    [showToast, dismissToast]
  );

  const isBn =
    typeof document !== 'undefined' && document.documentElement.lang === 'bn';

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-relevant="additions text"
          className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-[90] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 no-print"
        >
          {toasts.map((toast) => {
            const isError = toast.variant === 'error';
            const style =
              toast.variant === 'success'
                ? 'border-emerald-200 bg-white text-slate-900'
                : toast.variant === 'error'
                  ? 'border-rose-200 bg-white text-slate-900'
                  : toast.variant === 'warning'
                    ? 'border-amber-200 bg-white text-slate-900'
                    : 'border-slate-200 bg-white text-slate-900';

            const icon =
              toast.variant === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : toast.variant === 'error' ? (
                <XCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              ) : toast.variant === 'warning' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-teal-600" aria-hidden="true" />
              );

            return (
              <div
                key={toast.id}
                role={isError ? 'alert' : 'status'}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg transition-all duration-150 ${style}`}
              >
                <div className="mt-0.5">{icon}</div>
                <div className="min-w-0 flex-1">
                  {toast.title && (
                    <div className="text-xs font-semibold text-slate-900">{toast.title}</div>
                  )}
                  <p className="text-xs leading-relaxed text-slate-700 break-words">
                    {toast.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label={isBn ? 'বার্তা বন্ধ করুন' : 'Dismiss notification'}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}
