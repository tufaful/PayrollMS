import {X} from 'lucide-react';
import type {AnnualLeaveCarryForwardPreviewItem} from '../../shared/payrollEngine';

export interface CarryForwardPreviewData {
  sourceYear: number;
  targetYear: number;
  maxCarryDays: number;
  eligibleCount: number;
  alreadyAppliedCount: number;
  totalCarryDays: number;
  items: AnnualLeaveCarryForwardPreviewItem[];
}

interface LeaveCarryForwardModalProps {
  open: boolean;
  isEn: boolean;
  selectedYear: number;
  busy: boolean;
  carrySourceYear: number;
  setCarrySourceYear: (year: number) => void;
  carryCap: string;
  setCarryCap: (val: string) => void;
  carryLoading: boolean;
  carryError: string;
  carryPreview: CarryForwardPreviewData | null;
  onLoadPreview: (srcYear: number, capStr: string) => void;
  onExecute: () => void;
  onClose: () => void;
}

export default function LeaveCarryForwardModal({
  open,
  isEn,
  selectedYear,
  busy,
  carrySourceYear,
  setCarrySourceYear,
  carryCap,
  setCarryCap,
  carryLoading,
  carryError,
  carryPreview,
  onLoadPreview: loadCarryForwardPreview,
  onExecute: handleExecuteCarryForward,
  onClose,
}: LeaveCarryForwardModalProps) {
  if (!open) return null;
  const setCarryOpen = (next: boolean) => { if (!next) onClose(); };
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? `Annual Leave Carry-Forward (${carrySourceYear} → ${selectedYear})`
                    : `বার্ষিক ছুটি ক্যারি-ফরওয়ার্ড (${carrySourceYear} → ${selectedYear})`}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? `Carry unused Annual Leave balance from ${carrySourceYear} into ${selectedYear} as Annual Leave credit.`
                    : `${carrySourceYear} সালের অব্যবহৃত বার্ষিক ছুটি ${selectedYear} সালের বার্ষিক ছুটির সাথে যোগ করুন।`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !busy && setCarryOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'From Source Year' : 'পূর্ববর্তী বছর'}
                </label>
                <input
                  type="number"
                  value={carrySourceYear}
                  min={2000}
                  max={selectedYear - 1}
                  onChange={(e) => setCarrySourceYear(Number(e.target.value) || selectedYear - 1)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono-num text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Max Carry Cap (0 = All)' : 'সর্বোচ্চ সীমা (0 = সম্পূর্ণ)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={carryCap}
                  onChange={(e) => setCarryCap(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono-num text-sm"
                />
              </div>
              <div>
                <button
                  type="button"
                  disabled={carryLoading}
                  onClick={() => loadCarryForwardPreview(carrySourceYear, carryCap)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {carryLoading
                    ? isEn ? 'Calculating...' : 'হিসাব হচ্ছে...'
                    : isEn ? 'Refresh Preview' : 'হিসাব রিফ্রেশ করুন'}
                </button>
              </div>
            </div>

            {carryError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {carryError}
              </div>
            )}

            {carryPreview && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div>
                    <span className="text-slate-500">{isEn ? 'Eligible Staff:' : 'যোগ্য কর্মী:'}</span>{' '}
                    <strong className="font-mono-num text-slate-900">{carryPreview.eligibleCount}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">{isEn ? 'Days to Credit:' : 'মোট যোগ হবে:'}</span>{' '}
                    <strong className="font-mono-num text-teal-800">{carryPreview.totalCarryDays} d</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">{isEn ? 'Already Credited:' : 'পূর্বে যুক্ত:'}</span>{' '}
                    <strong className="font-mono-num text-slate-700">{carryPreview.alreadyAppliedCount}</strong>
                  </div>
                </div>

                <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="border-b border-slate-200 px-3 py-2">{isEn ? 'Employee' : 'কর্মী'}</th>
                        <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? `Unused (${carrySourceYear})` : `অবশিষ্ট (${carrySourceYear})`}</th>
                        <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Carry Days' : 'যোগ হবে'}</th>
                        <th className="border-b border-slate-200 px-3 py-2 text-center">{isEn ? 'Status' : 'অবস্থা'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {carryPreview.items.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                            {isEn ? 'No unused annual leave found for eligible active staff.' : 'অব্যবহৃত বার্ষিক ছুটি আছে এমন সক্রিয় কর্মী পাওয়া যায়নি।'}
                          </td>
                        </tr>
                      ) : (
                        carryPreview.items.map((item) => (
                          <tr key={item.employeeId} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <span className="font-medium text-slate-900">{item.employeeName}</span>
                              <span className="ml-1.5 font-mono-num text-slate-500">({item.employeeId})</span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-slate-700">{item.sourceUnusedDays}</td>
                            <td className="px-3 py-2 text-right font-mono-num font-semibold text-teal-800">+{item.carryDays}</td>
                            <td className="px-3 py-2 text-center">
                              {item.alreadyCarriedForward ? (
                                <span className="text-[11px] font-medium text-slate-500">
                                  {isEn ? 'Already Credited' : 'যুক্ত আছে'}
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700">
                                  {isEn ? 'Ready' : 'প্রস্তুত'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCarryOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Cancel' : 'বাতিল'}
              </button>
              <button
                type="button"
                disabled={busy || carryLoading || !carryPreview || carryPreview.eligibleCount === 0}
                onClick={handleExecuteCarryForward}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busy
                  ? isEn ? 'Applying...' : 'সংরক্ষণ হচ্ছে...'
                  : isEn
                    ? `Credit ${carryPreview?.totalCarryDays || 0} Days to ${selectedYear}`
                    : `${selectedYear} সালে ${carryPreview?.totalCarryDays || 0} দিন যোগ করুন`}
              </button>
            </div>
          </div>
        </div>
  );
}
