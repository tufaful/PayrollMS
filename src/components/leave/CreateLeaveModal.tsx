import type {FormEvent} from 'react';
import {X} from 'lucide-react';
import type {
  Employee,
  EmployeeLeaveBalance,
  LeaveDaysPreview,
  LeaveType,
  LeaveTypeDefinition,
} from '../../shared/payrollEngine';
import SearchableWorkerSelect from '../SearchableWorkerSelect';

interface CreateLeaveModalProps {
  open: boolean;
  isEn: boolean;
  language: 'bn' | 'en';
  busy: boolean;
  activeEmployees: Employee[];
  effectiveLeaveTypes: LeaveTypeDefinition[];
  formEmpId: string;
  setFormEmpId: (val: string) => void;
  formType: LeaveType;
  setFormType: (val: LeaveType) => void;
  formStartDate: string;
  setFormStartDate: (val: string) => void;
  formEndDate: string;
  setFormEndDate: (val: string) => void;
  formHalfDay: boolean;
  setFormHalfDay: (val: boolean) => void;
  formExcludeHolidays: boolean;
  setFormExcludeHolidays: (val: boolean) => void;
  daysPreview: LeaveDaysPreview | null;
  previewLoading: boolean;
  selectedFormIsPaid: boolean;
  selectedBalance: EmployeeLeaveBalance | undefined;
  formDaysCount: number;
  formReason: string;
  setFormReason: (val: string) => void;
  formAutoApprove: boolean;
  setFormAutoApprove: (val: boolean) => void;
  formSyncAttendance: boolean;
  setFormSyncAttendance: (val: boolean) => void;
  formError: string;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export default function CreateLeaveModal({
  open,
  isEn,
  language,
  busy,
  activeEmployees,
  effectiveLeaveTypes,
  formEmpId,
  setFormEmpId,
  formType,
  setFormType,
  formStartDate,
  setFormStartDate,
  formEndDate,
  setFormEndDate,
  formHalfDay,
  setFormHalfDay,
  formExcludeHolidays,
  setFormExcludeHolidays,
  daysPreview,
  previewLoading,
  selectedFormIsPaid,
  selectedBalance,
  formDaysCount,
  formReason,
  setFormReason,
  formAutoApprove,
  setFormAutoApprove,
  formSyncAttendance,
  setFormSyncAttendance,
  formError,
  onSubmit: handleCreateLeave,
  onClose,
}: CreateLeaveModalProps) {
  if (!open) return null;
  const setCreateOpen = (next: boolean) => { if (!next) onClose(); };
  const settings = {language};
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {isEn ? 'New Leave Request / Entry' : 'নতুন ছুটির আবেদন / এন্ট্রি'}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateLeave} className="mt-4 space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Employee' : 'কর্মী'}
                </label>
                <SearchableWorkerSelect
                  employees={activeEmployees}
                  value={formEmpId}
                  onChange={setFormEmpId}
                  language={isEn ? 'en' : 'bn'}
                  placeholder={isEn ? 'Select Employee' : 'কর্মী নির্বাচন করুন'}
                  ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                />
                {selectedBalance && (
                  <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-slate-600">
                    <span>
                      {isEn ? 'Annual left:' : 'বার্ষিক বাকি:'}{' '}
                      <strong className="font-mono-num text-teal-800">{selectedBalance.annualRemaining}</strong>
                    </span>
                    <span>
                      {isEn ? 'Casual left:' : 'নৈমিত্তিক বাকি:'}{' '}
                      <strong className="font-mono-num text-teal-800">{selectedBalance.casualRemaining}</strong>
                    </span>
                    <span>
                      {isEn ? 'Sick left:' : 'অসুস্থতা বাকি:'}{' '}
                      <strong className="font-mono-num text-teal-800">{selectedBalance.sickRemaining}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Leave Type' : 'ছুটির ধরন'}
                </label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as LeaveType)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {effectiveLeaveTypes
                    .filter((lt) => lt.isActive)
                    .map((lt) => (
                      <option key={lt.code} value={lt.code}>
                        {isEn ? lt.nameEn : lt.nameBn || lt.nameEn}{' '}
                        ({lt.isPaid ? (isEn ? 'Paid' : 'সবেতন') : isEn ? 'Unpaid' : 'বিনা বেতন'})
                        {lt.genderRule !== 'all' ? ` · ${lt.genderRule}` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Start Date' : 'শুরুর তারিখ'}
                  </label>
                  <input
                    type="date"
                    required
                    value={formStartDate}
                    onChange={(e) => {
                      setFormStartDate(e.target.value);
                      if (formHalfDay || e.target.value > formEndDate) setFormEndDate(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'End Date' : 'শেষ তারিখ'}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={formHalfDay}
                    min={formStartDate}
                    value={formHalfDay ? formStartDate : formEndDate}
                    onChange={(e) => setFormEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formHalfDay}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setFormHalfDay(next);
                      if (next) setFormEndDate(formStartDate);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span className="font-medium">
                    {isEn ? 'Half-Day Leave (0.5 day)' : 'অর্ধ-দিবস ছুটি (০.৫ দিন)'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formExcludeHolidays}
                    onChange={(e) => setFormExcludeHolidays(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>
                    {isEn ? 'Exclude weekly/public holidays (W/G)' : 'সাপ্তাহিক ও সরকারি ছুটি (W/G) বাদ দিন'}
                  </span>
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {isEn ? 'Counted Leave Duration:' : 'গণনাকৃত ছুটি:'}{' '}
                    <strong className="font-mono-num text-teal-800">
                      {previewLoading
                        ? '...'
                        : daysPreview
                          ? daysPreview.effectiveDays
                          : formHalfDay
                            ? 0.5
                            : formDaysCount}
                    </strong>{' '}
                    {isEn ? 'day(s)' : 'দিন'}
                  </span>
                  {daysPreview && daysPreview.excludedHolidayDays > 0 && (
                    <span className="font-mono-num text-slate-500">
                      {isEn
                        ? `${daysPreview.calendarDays} calendar · ${daysPreview.excludedHolidayDays} holiday(s) excluded`
                        : `মোট ${daysPreview.calendarDays} দিন · ${daysPreview.excludedHolidayDays} দিন ছুটি বাদ`}
                    </span>
                  )}
                </div>
                {daysPreview && daysPreview.spansMultipleYears && (
                  <div className="text-[11px] text-teal-800">
                    {isEn ? 'Year split: ' : 'বছর অনুযায়ী বিভাজন: '}
                    {daysPreview.yearlyBreakdown.map((y) => `${y.year}: ${y.days}d`).join(' · ')}
                  </div>
                )}
                {daysPreview && daysPreview.exceedsQuota && (
                  <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                    {formType === 'comp_off'
                      ? isEn
                        ? `Advance Comp-Off: balance will become ${daysPreview.remainingQuotaAfter} day(s) due (before: ${daysPreview.remainingQuotaBefore}d). Adjust automatically when working a weekly off, roster off, or public holiday.`
                        : `অগ্রিম বদলি ছুটি: নতুন স্থিতি হবে ${daysPreview.remainingQuotaAfter} দিন পাওনা (বর্তমান: ${daysPreview.remainingQuotaBefore} দিন)। পরে সাপ্তাহিক, রোস্টার বা সরকারি ছুটিতে ডিউটি করলে স্বয়ংক্রিয়ভাবে সমন্বয় হবে।`
                      : isEn
                        ? `Quota exceeded by ${daysPreview.excessDays} day(s) (Remaining before: ${daysPreview.remainingQuotaBefore}d).`
                        : `বার্ষিক কোটার চেয়ে ${daysPreview.excessDays} দিন বেশি হচ্ছে (বর্তমান বাকি: ${daysPreview.remainingQuotaBefore} দিন)।`}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Reason (Optional)' : 'কারণ (ঐচ্ছিক)'}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="space-y-2 pt-1 text-xs text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAutoApprove}
                    onChange={(e) => setFormAutoApprove(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>{isEn ? 'Approve immediately' : 'সরাসরি অনুমোদন করুন'}</span>
                </label>
                {formAutoApprove && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formSyncAttendance}
                      onChange={(e) => setFormSyncAttendance(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      {formHalfDay
                        ? !selectedFormIsPaid
                          ? isEn
                            ? 'Auto-mark attendance as Half Day (H) for unpaid 0.5 day'
                            : 'বিনা বেতনে ০.৫ দিনের জন্য হাজিরায় অর্ধ-দিবস (H) চিহ্নিত করুন'
                          : isEn
                            ? 'Keep Paid Half-Day balance only (attendance stays Present)'
                            : 'সবেতন অর্ধ-দিবস হিসেবে ব্যালেন্স আপডেট হবে (হাজিরা P থাকবে)'
                        : isEn
                          ? `Auto-mark attendance as ${!selectedFormIsPaid ? 'Absent (A)' : 'Paid Leave (L)'} for unlocked months`
                          : `হাজিরায় স্বয়ংক্রিয়ভাবে ${!selectedFormIsPaid ? 'অনুপস্থিত (A)' : 'সবেতন ছুটি (L)'} চিহ্নিত করুন`}
                    </span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy || (daysPreview !== null && daysPreview.effectiveDays <= 0)}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save Leave' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
  );
}
