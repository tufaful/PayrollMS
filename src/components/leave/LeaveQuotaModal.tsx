import type {FormEvent} from 'react';
import {X} from 'lucide-react';

interface LeaveQuotaModalProps {
  open: boolean;
  isEn: boolean;
  selectedYear: number;
  busy: boolean;
  qAnnual: string;
  setQAnnual: (val: string) => void;
  qCasual: string;
  setQCasual: (val: string) => void;
  qSick: string;
  setQSick: (val: string) => void;
  quotaError: string;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export default function LeaveQuotaModal({
  open,
  isEn,
  selectedYear,
  busy,
  qAnnual,
  setQAnnual,
  qCasual,
  setQCasual,
  qSick,
  setQSick,
  quotaError,
  onSubmit: handleSaveQuota,
  onClose,
}: LeaveQuotaModalProps) {
  if (!open) return null;
  const setQuotaOpen = (next: boolean) => { if (!next) onClose(); };
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {isEn ? `Leave Quotas (${selectedYear})` : `${selectedYear} সালের ছুটির কোটা`}
              </h3>
              <button
                type="button"
                onClick={() => setQuotaOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveQuota} className="mt-4 space-y-4">
              {quotaError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {quotaError}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Annual / Earned Leave Quota (days)' : 'বার্ষিক / অর্জিত ছুটি (দিন)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={qAnnual}
                  onChange={(e) => setQAnnual(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Casual Leave Quota (days)' : 'নৈমিত্তিক ছুটি (দিন)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={qCasual}
                  onChange={(e) => setQCasual(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Sick Leave Quota (days)' : 'অসুস্থতা ছুটি (দিন)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={qSick}
                  onChange={(e) => setQSick(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuotaOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save Quotas' : 'কোটা সংরক্ষণ'}
                </button>
              </div>
            </form>
          </div>
        </div>
  );
}
