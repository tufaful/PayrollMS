import type {Dispatch, FormEvent, SetStateAction} from 'react';
import {Info, Save} from 'lucide-react';
import {BENGALI_WEEKDAYS, ENGLISH_WEEKDAYS} from '../../shared/formatters';
import type {
  AppSettings,
  DeductionBasis,
  HolidayOtMode,
  OtFormulaMode,
  PayableDaysMode,
} from '../../shared/payrollEngine';

interface SettingsPayrollDefaultsTabProps {
  isEn: boolean;
  canAccessMonthlyTab: boolean;
  onOpenMonthlyTab: () => void;
  form: AppSettings;
  setForm: Dispatch<SetStateAction<AppSettings>>;
  formCurrSym: string;
  defaultsSaving: boolean;
  defaultsMsg: string;
  defaultsError: string;
  applyDefaultsToActiveMonth: boolean;
  setApplyDefaultsToActiveMonth: (next: boolean) => void;
  activeMonthLabel: string;
  isMonthLocked: boolean;
  onToggleHoliday: (day: number) => void;
  onSubmit: (e: FormEvent) => void;
}

export default function SettingsPayrollDefaultsTab({
  isEn,
  canAccessMonthlyTab,
  onOpenMonthlyTab,
  form,
  setForm,
  formCurrSym,
  defaultsSaving,
  defaultsMsg,
  defaultsError,
  applyDefaultsToActiveMonth,
  setApplyDefaultsToActiveMonth,
  activeMonthLabel,
  isMonthLocked,
  onToggleHoliday: toggleHoliday,
  onSubmit: handleSavePayrollDefaults,
}: SettingsPayrollDefaultsTabProps) {
  const handleSelectSettingsTab = (_tab: string) => onOpenMonthlyTab();
  const effectiveUser = {canMonthly: canAccessMonthlyTab};
  return (
        <form onSubmit={handleSavePayrollDefaults} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-col gap-3 rounded-lg border border-teal-200 bg-teal-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Info className="h-4 w-4 shrink-0 text-teal-700 mt-0.5" />
              <div className="text-xs text-teal-900">
                <div className="font-semibold">
                  {isEn ? 'Global Template Rules for Future Months' : 'নতুন মাসের জন্য ডিফল্ট পেরোল নিয়মাবলি'}
                </div>
                <p className="mt-0.5 text-teal-800">
                  {isEn
                    ? `These rules initialize automatically whenever a new month is opened. To customize ${activeMonthLabel} specifically, open Monthly Payroll & Holidays.`
                    : `নতুন কোনো মাস তৈরি হলে এই নিয়মগুলো স্বয়ংক্রিয়ভাবে সেট হয়। শুধুমাত্র ${activeMonthLabel} মাসের নিয়ম বদলাতে 'মাসিক বেতন ও সাপ্তাহিক ছুটি' ট্যাব ব্যবহার করুন।`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectSettingsTab('monthly')}
              className="shrink-0 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap"
            >
              {isEn ? `Configure ${activeMonthLabel}` : `${activeMonthLabel} সেটিংস দেখুন`}
            </button>
          </div>

          {defaultsMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {defaultsMsg}
            </div>
          )}
          {defaultsError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {defaultsError}
            </div>
          )}

          {/* Default Weekly Holiday */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              {isEn
                ? 'Default Weekly Holidays (applied to new months)'
                : 'ডিফল্ট সাপ্তাহিক ছুটি (নতুন মাসের জন্য)'}
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {(isEn ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS).map((name, idx) => {
                const active = form.defaultWeeklyHolidays.includes(idx);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleHoliday(idx)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payroll Defaults Grid */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default OT Calculation Method' : 'ডিফল্ট OT হিসাব পদ্ধতি'}
              </label>
              <select
                value={form.otFormulaMode}
                onChange={(e) => setForm({...form, otFormulaMode: e.target.value as OtFormulaMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="fixed_rate">{isEn ? 'Fixed OT Rate' : 'নির্দিষ্ট OT Rate'}</option>
                <option value="basic_based">
                  {isEn ? 'Basic-Based: (Basic ÷ 208) × 2' : 'মূল বেতন ভিত্তিক: (Basic ÷ 208) × 2'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? `Default Regular OT Rate (${formCurrSym} / hr)` : `ডিফল্ট Regular OT Rate (${formCurrSym} / ঘণ্টা)`}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.regularOtRate}
                onChange={(e) => setForm({...form, regularOtRate: Number(e.target.value) || 0})}
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Holiday OT Method' : 'ডিফল্ট Holiday OT পদ্ধতি'}
              </label>
              <select
                value={form.holidayOtMode}
                onChange={(e) => setForm({...form, holidayOtMode: e.target.value as HolidayOtMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="multiplier">{isEn ? 'Multiplier' : 'গুণিতক (Multiplier)'}</option>
                <option value="fixed">{isEn ? 'Fixed Rate' : 'নির্দিষ্ট হার (Fixed Rate)'}</option>
              </select>
            </div>

            {form.holidayOtMode === 'multiplier' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Default Holiday OT Multiplier' : 'ডিফল্ট Holiday OT গুণিতক'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.holidayOtMultiplier}
                  onChange={(e) =>
                    setForm({...form, holidayOtMultiplier: Number(e.target.value) || 0})
                  }
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? `Default Holiday OT Rate (${formCurrSym} / hr)` : `ডিফল্ট Holiday OT Rate (${formCurrSym} / ঘণ্টা)`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.holidayOtRate}
                  onChange={(e) => setForm({...form, holidayOtRate: Number(e.target.value) || 0})}
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Payable Days Rule' : 'ডিফল্ট Payable Days (কর্তনের দিন)'}
              </label>
              <select
                value={form.payableDaysMode}
                onChange={(e) => setForm({...form, payableDaysMode: e.target.value as PayableDaysMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="fixed_30">{isEn ? 'Fixed 30 Days' : '৩০ দিন নির্দিষ্ট'}</option>
                <option value="calendar_days">{isEn ? 'Month Calendar Days' : 'মাসের মোট দিন'}</option>
                <option value="working_days">{isEn ? 'Total Working Days' : 'মোট কর্মদিবস'}</option>
                <option value="custom">{isEn ? 'Custom Days' : 'কাস্টম দিন'}</option>
              </select>
            </div>

            {form.payableDaysMode === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Default Custom Payable Days' : 'ডিফল্ট কাস্টম Payable Days'}
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={form.customPayableDays}
                  onChange={(e) =>
                    setForm({...form, customPayableDays: Number(e.target.value) || 30})
                  }
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Absence Deduction Basis' : 'ডিফল্ট অনুপস্থিতি কর্তন ভিত্তি'}
              </label>
              <select
                value={form.deductionBasis}
                onChange={(e) => setForm({...form, deductionBasis: e.target.value as DeductionBasis})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="basic">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic Salary)'}</option>
                <option value="gross">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross Salary)'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn
                  ? `Default Attendance Bonus (${formCurrSym} / month)`
                  : `ডিফল্ট হাজিরা বোনাস (${formCurrSym} / মাস)`}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.defaultAttendanceBonus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultAttendanceBonus: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {isEn
                  ? 'Automatically applied if the employee has no custom amount and zero absences.'
                  : 'কর্মীর নিজস্ব পরিমাণ না থাকলে ও অনুপস্থিতি না থাকলে স্বয়ংক্রিয়ভাবে প্রযোজ্য।'}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.attendanceDeductionEnabled}
                onChange={(e) => setForm({...form, attendanceDeductionEnabled: e.target.checked})}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              {isEn
                ? 'Enable attendance deduction by default for absences & half-days'
                : 'ডিফল্টভাবে অনুপস্থিতি অনুযায়ী বেতন কর্তন (Attendance Deduction) চালু রাখুন'}
            </label>

            {!isMonthLocked ? (
              <label className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm font-medium text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyDefaultsToActiveMonth}
                  onChange={(e) => setApplyDefaultsToActiveMonth(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-300 text-teal-700"
                />
                {isEn
                  ? `Also apply these rules immediately to the active month (${activeMonthLabel})`
                  : `এই নিয়মগুলো বর্তমান সক্রিয় মাসেও (${activeMonthLabel}) এখনই প্রয়োগ করুন`}
              </label>
            ) : (
              <p className="text-xs text-slate-500 px-1">
                {isEn
                  ? `${activeMonthLabel} is locked, so saved defaults will apply to future unlocked months.`
                  : `${activeMonthLabel} মাস লক করা আছে; তাই এই ডিফল্ট নিয়মগুলো ভবিষ্যতের আনলক করা মাসে প্রযোজ্য হবে।`}
              </p>
            )}
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={defaultsSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {defaultsSaving
                ? isEn
                  ? 'Saving...'
                  : 'সংরক্ষণ হচ্ছে...'
                : isEn
                  ? 'Save Payroll Defaults'
                  : 'ডিফল্ট পেরোল নিয়ম সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
  );
}
