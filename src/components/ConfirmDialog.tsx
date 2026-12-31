import {AlertTriangle, X} from 'lucide-react';
import type {ReactNode} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {AppLanguage} from '../shared/payrollEngine';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  language?: AppLanguage;
  danger?: boolean;
  loading?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  language = 'en',
  danger = true,
  loading = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEscapeKey(open && !loading, onCancel);
  if (!open) return null;
  const isEn = language === 'en';
  const resolvedConfirm = confirmLabel ?? (isEn ? 'Confirm' : 'নিশ্চিত করুন');
  const resolvedCancel = cancelLabel ?? (isEn ? 'Cancel' : 'বাতিল');

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className={`max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full ${
          children ? 'max-w-lg' : 'max-w-md'
        } overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                danger ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 id="confirm-dialog-title" className="text-base font-semibold text-slate-900">
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-end sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 whitespace-nowrap ${
              danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {loading ? (isEn ? 'Processing...' : 'প্রক্রিয়াধীন...') : resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}
