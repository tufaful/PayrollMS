import {AlertTriangle, CheckCircle2, Lock, Save, ShieldCheck, Trash2, Unlock, X} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';
import {
  BENGALI_MONTHS,
  BENGALI_WEEKDAYS,
  ENGLISH_MONTHS,
  ENGLISH_WEEKDAYS,
  formatMonthLabel,
  getCurrencySymbol,
} from '../shared/formatters';
import {
  getMonthCalendarStats,
  type AppSettings,
  type AuditLog,
  type DeductionBasis,
  type HolidayOtMode,
  type MonthConfig,
  type OtFormulaMode,
  type PayableDaysMode,
} from '../shared/payrollEngine';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import HelpTooltip from './HelpTooltip';
import TablePagination from './TablePagination';

interface MonthlySalarySettingsViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  auditLogs: AuditLog[];
  selectedYear: number;
  selectedMonth: number;
  onChangeMonthYear: (year: number, month: number) => void;
  onRefresh: () => Promise<void>;
}

export default function MonthlySalarySettingsView({
  settings,
  monthConfig,
  auditLogs,
  selectedYear,
  selectedMonth,
  onChangeMonthYear,
  onRefresh,
}: MonthlySalarySettingsViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency, settings.currencySymbol);
  const [weeklyHolidays, setWeeklyHolidays] = useState<number[]>(monthConfig.weeklyHolidays);
  const [syncToAttendance, setSyncToAttendance] = useState(true);
  const [regularOtRate, setRegularOtRate] = useState(String(monthConfig.regularOtRate));
  const [holidayOtMode, setHolidayOtMode] = useState<HolidayOtMode>(monthConfig.holidayOtMode);
  const [holidayOtMultiplier, setHolidayOtMultiplier] = useState(
    String(monthConfig.holidayOtMultiplier)
  );
  const [holidayOtRate, setHolidayOtRate] = useState(String(monthConfig.holidayOtRate));
  const [otFormulaMode, setOtFormulaMode] = useState<OtFormulaMode>(monthConfig.otFormulaMode);
  const [payableDaysMode, setPayableDaysMode] = useState<PayableDaysMode>(
    monthConfig.payableDaysMode
  );
  const [customPayableDays, setCustomPayableDays] = useState(
    String(monthConfig.customPayableDays)
  );
  const [attendanceDeductionEnabled, setAttendanceDeductionEnabled] = useState(
    monthConfig.attendanceDeductionEnabled
  );
  const [deductionBasis, setDeductionBasis] = useState<DeductionBasis>(monthConfig.deductionBasis);
  const [defaultAttendanceBonus, setDefaultAttendanceBonus] = useState(
    String(monthConfig.defaultAttendanceBonus ?? settings.defaultAttendanceBonus)
  );

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Selective cleanup modal state
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [removeSummary, setRemoveSummary] = useState(true);
  const [removeAttendance, setRemoveAttendance] = useState(false);
  const [removeAdjustments, setRemoveAdjustments] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [cleanupError, setCleanupError] = useState('');

  useEscapeKey(cleanupModalOpen && !cleaningUp, () => setCleanupModalOpen(false));

  useEffect(() => {
    setWeeklyHolidays(monthConfig.weeklyHolidays);
    setRegularOtRate(String(monthConfig.regularOtRate));
    setHolidayOtMode(monthConfig.holidayOtMode);
    setHolidayOtMultiplier(String(monthConfig.holidayOtMultiplier));
    setHolidayOtRate(String(monthConfig.holidayOtRate));
    setOtFormulaMode(monthConfig.otFormulaMode);
    setPayableDaysMode(monthConfig.payableDaysMode);
    setCustomPayableDays(String(monthConfig.customPayableDays));
    setAttendanceDeductionEnabled(monthConfig.attendanceDeductionEnabled);
    setDeductionBasis(monthConfig.deductionBasis);
    setDefaultAttendanceBonus(
      String(monthConfig.defaultAttendanceBonus ?? settings.defaultAttendanceBonus)
    );
    setMessage('');
    setErrorMsg('');
    setCleanupModalOpen(false);
    setCleanupError('');
  }, [monthConfig, settings.defaultAttendanceBonus]);

  const calStats = getMonthCalendarStats(
    selectedYear,
    selectedMonth,
    weeklyHolidays,
    payableDaysMode,
    Number(customPayableDays) || 30
  );

  const toggleWeekday = (dayIdx: number) => {
    setWeeklyHolidays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort()
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setMessage('');
    setErrorMsg('');

    const regRate = Number(regularOtRate);
    const holRate = Number(holidayOtRate);
    const holMult = Number(holidayOtMultiplier);
    const attBonus = Number(defaultAttendanceBonus);
    if (regRate < 0 || holRate < 0 || holMult < 0) {
      setErrorMsg(
        isEn
          ? 'OT rate or multiplier cannot be negative.'
          : 'OT রেট বা গুণিতক ঋণাত্মক হতে পারবে না।'
      );
      return;
    }
    if (!Number.isFinite(attBonus) || attBonus < 0) {
      setErrorMsg(
        isEn
          ? 'Default attendance bonus cannot be negative.'
          : 'ডিফল্ট হাজিরা বোনাসের পরিমাণ ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/month-config', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: selectedYear,
          month: selectedMonth,
          weeklyHolidays,
          regularOtRate: regRate,
          holidayOtRate: holRate,
          holidayOtMode,
          holidayOtMultiplier: holMult,
          payableDaysMode,
          customPayableDays: Number(customPayableDays) || 30,
          attendanceDeductionEnabled,
          deductionBasis,
          otFormulaMode,
          defaultAttendanceBonus: attBonus,
          syncWeeklyHolidaysToAttendance: syncToAttendance,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Failed to save settings.' : 'সেটিংস সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setMessage(
        isEn
          ? 'Monthly payroll settings and weekly holidays saved successfully!'
          : 'মাসিক বেতন সেটিংস ও সাপ্তাহিক ছুটি সফলভাবে সংরক্ষিত হয়েছে!'
      );
      await onRefresh();
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while saving monthly settings.'
          : 'নেটওয়ার্ক ত্রুটি: মাসিক সেটিংস সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLock = async () => {
    setMessage('');
    setErrorMsg('');
    const verified = await ensureReauthenticated({
      actionLabel: monthConfig.isLocked
        ? isEn
          ? 'Unlock Payroll Month'
          : 'পেরোল মাস আনলক'
        : isEn
          ? 'Lock & Finalize Payroll Month'
          : 'পেরোল মাস লক ও চূড়ান্তকরণ',
    });
    if (!verified) {
      setErrorMsg(
        isEn
          ? 'Could not update month lock status. Identity verification was cancelled.'
          : 'পরিচয় যাচাই বাতিল করায় মাসের লক অবস্থা পরিবর্তন করা যায়নি।'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/month-config/toggle-lock', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: selectedYear,
          month: selectedMonth,
          lock: !monthConfig.isLocked,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        autoPostedEmis?: {postedCount: number; totalAmount: number; skippedCount: number};
        autoPostedPf?: {postedCount: number; totalEmployeeShare: number; totalEmployerShare: number};
        autoPostedArrears?: {postedCount: number; totalAmount: number};
        reversedLedgers?: {
          reversedPfCount: number;
          reversedEmiCount: number;
          reversedArrearCount: number;
        };
      };
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Could not update month lock status. Identity verification may have been cancelled.'
              : 'মাসের লক অবস্থা পরিবর্তন করা যায়নি।')
        );
        return;
      }
      let lockMsg = !monthConfig.isLocked
        ? isEn
          ? 'This month payroll has been finalized and locked.'
          : 'এই মাসের বেতন হিসাব চূড়ান্ত ও লক করা হয়েছে।'
        : isEn
          ? 'This month payroll has been unlocked for editing.'
          : 'এই মাসের বেতন হিসাব সম্পাদনার জন্য আনলক করা হয়েছে।';
      if (!monthConfig.isLocked) {
        if (data.autoPostedEmis && data.autoPostedEmis.postedCount > 0) {
          lockMsg += isEn
            ? ` Auto-adjusted ${data.autoPostedEmis.postedCount} pending loan EMI(s) (${data.autoPostedEmis.totalAmount}).`
            : ` বকেয়া ${data.autoPostedEmis.postedCount}টি লোনের কিস্তি (${data.autoPostedEmis.totalAmount}) স্বয়ংক্রিয়ভাবে সমন্বয় করা হয়েছে।`;
        }
        if (data.autoPostedPf && data.autoPostedPf.postedCount > 0) {
          lockMsg += isEn
            ? ` Posted PF for ${data.autoPostedPf.postedCount} employee(s).`
            : ` ${data.autoPostedPf.postedCount} জন কর্মীর PF লেজারে পোস্ট করা হয়েছে।`;
        }
        if (data.autoPostedArrears && data.autoPostedArrears.postedCount > 0) {
          lockMsg += isEn
            ? ` Posted ${data.autoPostedArrears.postedCount} arrear(s) (${data.autoPostedArrears.totalAmount}).`
            : ` ${data.autoPostedArrears.postedCount}টি এরিয়ার (${data.autoPostedArrears.totalAmount}) পোস্ট করা হয়েছে।`;
        }
      } else if (data.reversedLedgers) {
        const {reversedPfCount, reversedEmiCount, reversedArrearCount} = data.reversedLedgers;
        if (reversedPfCount > 0 || reversedEmiCount > 0 || reversedArrearCount > 0) {
          lockMsg += isEn
            ? ` Reversed auto-posted entries (PF: ${reversedPfCount}, EMI: ${reversedEmiCount}, Arrears: ${reversedArrearCount}).`
            : ` অটো-পোস্টকৃত এন্ট্রি রিভার্স করা হয়েছে (PF: ${reversedPfCount}, কিস্তি: ${reversedEmiCount}, এরিয়ার: ${reversedArrearCount})।`;
        }
      }
      setMessage(lockMsg);
      await onRefresh();
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while updating month lock status.'
          : 'নেটওয়ার্ক ত্রুটি: মাসের লক অবস্থা পরিবর্তন করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const monthLogs = auditLogs
    .filter((l) => l.monthKey === monthConfig.monthKey)
    .slice(0, 50);
  const monthLogPagination = usePagination(monthLogs, {
    initialPageSize: 25,
    resetKey: monthConfig.monthKey,
  });

  return (
    <div className="space-y-6">
      {/* Integrity Warning if hash mismatch */}
      {monthConfig.integrityValid === false && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <div className="font-bold">
              {isEn
                ? 'Warning: Unauthorized modification detected!'
                : 'সতর্কতা: অননুমোদিত পরিবর্তন শনাক্ত হয়েছে!'}
            </div>
            <p className="text-xs mt-0.5">
              {isEn
                ? 'The data hash for this locked month does not match the previously saved hash. Please review the audit log and salary sheet.'
                : 'এই লক করা মাসের ডাটা হ্যাশ (Hash) পূর্বের সংরক্ষিত হ্যাশের সাথে মিলছে না। দয়া করে নিরীক্ষা লগ ও বেতন শিট যাচাই করুন।'}
            </p>
          </div>
        </div>
      )}

      {/* Month / Year Picker & Automatic Calendar Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Monthly Payroll & Holidays' : 'মাসিক বেতন ও সাপ্তাহিক ছুটি'}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn ? 'Selected Month: ' : 'নির্বাচিত মাস: '}
              <span className="font-medium text-slate-700">
                {formatMonthLabel(selectedYear, selectedMonth, settings.language)}
              </span>
              {isEn
                ? ' — Rules saved here apply strictly to this month.'
                : ' — এখানের নিয়মগুলো শুধুমাত্র এই মাসের জন্য প্রযোজ্য।'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 w-full sm:w-auto sm:flex sm:items-center sm:gap-3">
            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonthYear(selectedYear, Number(e.target.value))}
              className="min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              {(isEn ? ENGLISH_MONTHS : BENGALI_MONTHS).map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => onChangeMonthYear(Number(e.target.value), selectedMonth)}
              className="font-mono-num min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              {Array.from(
                new Set([
                  ...Array.from({length: 101}, (_, i) => 2000 + i),
                  selectedYear,
                ])
              )
                .sort((a, b) => a - b)
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Automatic Day Breakdown Cards */}
        <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'Total Calendar Days' : 'মোট ক্যালেন্ডার দিন'}
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold text-slate-900">
              {calStats.totalCalendarDays} {isEn ? 'days' : 'দিন'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-sky-50/70 p-4">
            <div className="text-xs font-medium text-sky-800">
              {isEn ? 'Weekly Holidays (Paid)' : 'সাপ্তাহিক ছুটি (সবেতন)'}
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold text-sky-900">
              {calStats.weeklyHolidayCount} {isEn ? 'days' : 'দিন'}
            </div>
            <div className="mt-1 text-[11px] text-sky-700">
              {isEn ? 'Dates: ' : 'তারিখসমূহ: '}
              {calStats.holidayDates.join(', ') || (isEn ? 'None' : 'নেই')}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-emerald-50/70 p-4">
            <div className="text-xs font-medium text-emerald-800">
              {isEn ? 'Total Working Days' : 'মোট কর্মদিবস'}
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold text-emerald-900">
              {calStats.workingDays} {isEn ? 'days' : 'দিন'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'Payable Days Basis' : 'বেতন কর্তন হিসাবের দিন (Payable Days)'}
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold text-teal-700">
              {calStats.payableDaysUsed} {isEn ? 'days' : 'দিন'}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
          <span>
            {isEn
              ? 'Policy Guarantee: Weekly Off (W), Paid Leave (L), and Public Holidays (G) are counted as paid days. Weekly holidays will never reduce an employee’s fixed monthly salary.'
              : 'নিয়ম নিশ্চিত: সাপ্তাহিক ছুটি (W), সবেতন ছুটি (L) এবং সরকারি ছুটি (G) বেতনসহ গণ্য হয়। সাপ্তাহিক ছুটির কারণে কোনো শ্রমিকের নির্ধারিত মাসিক বেতন কমানো হবে না।'}
          </span>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
        {message && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* Multi-select Weekly Holidays */}
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {isEn
              ? 'Select Weekly Holidays (Multiple days allowed)'
              : 'সাপ্তাহিক ছুটির দিন নির্বাচন করুন (একাধিক দিন নির্বাচনযোগ্য)'}
          </h3>
          <p className="text-xs text-slate-500 mb-3">
            {isEn
              ? 'Select Friday, Saturday, or any weekly off day according to your factory schedule.'
              : 'শুক্রবার, শনিবার বা ফ্যাক্টরির প্রয়োজন অনুযায়ী যেকোনো দিন সাপ্তাহিক ছুটি নির্ধারণ করুন।'}
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {(isEn ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS).map((dayName, idx) => {
              const checked = weeklyHolidays.includes(idx);
              return (
                <button
                  key={dayName}
                  type="button"
                  disabled={monthConfig.isLocked}
                  onClick={() => toggleWeekday(idx)}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                    checked
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  } disabled:opacity-50`}
                >
                  {dayName}
                </button>
              );
            })}
          </div>
          <label className="mt-3 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToAttendance}
              onChange={(e) => setSyncToAttendance(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            {isEn
              ? 'Automatically sync Weekly Holidays (W) in the attendance calendar upon saving'
              : 'সংরক্ষণের সময় হাজিরা ক্যালেন্ডারে সাপ্তাহিক ছুটি (W) স্বয়ংক্রিয়ভাবে সমন্বয় করুন'}
          </label>
        </div>

        {/* OT & Deduction Formulas */}
        <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-6 lg:grid-cols-2">
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {isEn ? 'Overtime (OT) Rates & Formula' : 'ওভারটাইম (OT) হার ও ফর্মুলা'}
            </h3>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>{isEn ? 'OT Calculation Method' : 'OT হিসাবের পদ্ধতি'}</span>
                <HelpTooltip
                  text={
                    isEn
                      ? 'Fixed Hourly Rate pays one flat amount per OT hour. Labor Law Standard computes hourly rate as (Basic ÷ 208) × 2.'
                      : 'নির্দিষ্ট হারে সব কর্মীর OT ঘণ্টায় একই রেট বসে। শ্রম আইন পদ্ধতিতে (মূল বেতন ÷ ২০৮) × ২ হারে OT হিসাব হয়।'
                  }
                  ariaLabel={isEn ? 'OT calculation method info' : 'OT হিসাবের পদ্ধতি তথ্য'}
                />
              </label>
              <select
                disabled={monthConfig.isLocked}
                value={otFormulaMode}
                onChange={(e) => setOtFormulaMode(e.target.value as OtFormulaMode)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                <option value="fixed_rate">
                  {isEn ? 'Fixed Hourly Rate' : 'নির্দিষ্ট ঘণ্টা প্রতি হার (Fixed OT Rate)'}
                </option>
                <option value="basic_based">
                  {isEn
                    ? 'Labor Law Standard: (Basic ÷ 208) × 2'
                    : 'শ্রম আইন অনুযায়ী: (মূল বেতন ÷ ২০৮) × ২'}
                </option>
              </select>
            </div>

            {otFormulaMode === 'fixed_rate' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn
                    ? `Regular OT Rate (per hour ${currSym})`
                    : `Regular OT Rate (প্রতি ঘণ্টা ${currSym})`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={monthConfig.isLocked}
                  value={regularOtRate}
                  onChange={(e) => setRegularOtRate(e.target.value)}
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span>{isEn ? 'Holiday OT Method' : 'Holiday OT পদ্ধতি'}</span>
                  <HelpTooltip
                    text={
                      isEn
                        ? 'Multiplier scales the regular OT rate for work on weekly or public holidays (e.g. 2x). Fixed applies a flat holiday rate.'
                        : 'গুণিতক পদ্ধতিতে সাপ্তাহিক বা সরকারি ছুটিতে কাজ করলে সাধারণ OT হারকে গুণ (যেমন 2x) করা হয়। নির্দিষ্ট হারে ফ্ল্যাট রেট বসে।'
                    }
                    ariaLabel={isEn ? 'Holiday OT method info' : 'Holiday OT পদ্ধতি তথ্য'}
                  />
                </label>
                <select
                  disabled={monthConfig.isLocked}
                  value={holidayOtMode}
                  onChange={(e) => setHolidayOtMode(e.target.value as HolidayOtMode)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
                >
                  <option value="multiplier">
                    {isEn
                      ? 'Multiplier (Regular Rate × Multiplier)'
                      : 'গুণিতক (Regular Rate × Multiplier)'}
                  </option>
                  <option value="fixed">
                    {isEn ? `Fixed Rate (${currSym}/hr)` : `নির্দিষ্ট হার (Fixed ${currSym}/ঘণ্টা)`}
                  </option>
                </select>
              </div>

              {holidayOtMode === 'multiplier' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Holiday OT Multiplier (e.g. 2x)' : 'Holiday OT Multiplier (যেমন: 2x)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    disabled={monthConfig.isLocked}
                    value={holidayOtMultiplier}
                    onChange={(e) => setHolidayOtMultiplier(e.target.value)}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn
                      ? `Holiday OT Rate (per hour ${currSym})`
                      : `Holiday OT Rate (প্রতি ঘণ্টা ${currSym})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={monthConfig.isLocked}
                    value={holidayOtRate}
                    onChange={(e) => setHolidayOtRate(e.target.value)}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {isEn
                ? 'Absence Deduction & Payable Days'
                : 'অনুপস্থিতি কর্তন ও প্রদেয় দিন (Payable Days)'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span>{isEn ? 'Payable Days Rule' : 'Payable Days নিয়ম'}</span>
                  <HelpTooltip
                    text={
                      isEn
                        ? 'Denominator used to calculate daily rate for absence deductions: fixed 30 days, calendar days in month, or working days only.'
                        : 'অনুপস্থিতির দৈনিক কর্তন হার বের করতে কোন দিনসংখ্যা দিয়ে বেতন ভাগ হবে: ৩০ দিন, মাসের মোট দিন, নাকি শুধু কর্মদিবস।'
                    }
                    ariaLabel={isEn ? 'Payable days rule info' : 'Payable Days নিয়ম তথ্য'}
                  />
                </label>
                <select
                  disabled={monthConfig.isLocked}
                  value={payableDaysMode}
                  onChange={(e) => setPayableDaysMode(e.target.value as PayableDaysMode)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
                >
                  <option value="fixed_30">
                    {isEn ? '30 Days (Standard Rule)' : '৩০ দিন (বাংলাদেশ আদর্শ নিয়ম)'}
                  </option>
                  <option value="calendar_days">
                    {isEn ? 'Total Calendar Days in Month' : 'মাসের মোট ক্যালেন্ডার দিন'}
                  </option>
                  <option value="working_days">
                    {isEn ? 'Total Working Days in Month' : 'মাসের মোট কর্মদিবস'}
                  </option>
                  <option value="custom">
                    {isEn ? 'Custom Day Count' : 'কাস্টম দিন সংখ্যা'}
                  </option>
                </select>
              </div>

              {payableDaysMode === 'custom' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Custom Days' : 'কাস্টম দিন'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    disabled={monthConfig.isLocked}
                    value={customPayableDays}
                    onChange={(e) => setCustomPayableDays(e.target.value)}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Deduction Basis' : 'কর্তন ভিত্তি (Deduction Basis)'}
                </label>
                <select
                  disabled={monthConfig.isLocked}
                  value={deductionBasis}
                  onChange={(e) => setDeductionBasis(e.target.value as DeductionBasis)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
                >
                  <option value="basic">
                    {isEn ? 'On Basic Salary (Basic ÷ Payable Days)' : 'মূল বেতনের উপর (Basic ÷ Payable Days)'}
                  </option>
                  <option value="gross">
                    {isEn ? 'On Gross Salary (Gross ÷ Payable Days)' : 'মোট বেতনের উপর (Gross ÷ Payable Days)'}
                  </option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                disabled={monthConfig.isLocked}
                checked={attendanceDeductionEnabled}
                onChange={(e) => setAttendanceDeductionEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              {isEn
                ? 'Enable salary deduction for absences (Absent & Half-day 0.5 day)'
                : 'অনুপস্থিতি (Absent ও অর্ধদিবস ০.৫ দিন) অনুযায়ী বেতন কর্তন চালু রাখুন'}
            </label>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn
                  ? `Default Attendance Bonus for This Month (${currSym})`
                  : `এই মাসের ডিফল্ট হাজিরা বোনাস (${currSym})`}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                disabled={monthConfig.isLocked}
                value={defaultAttendanceBonus}
                onChange={(e) => setDefaultAttendanceBonus(e.target.value)}
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {isEn
                  ? 'For eligible employees with no individual override, this amount is automatically awarded when there are zero absences.'
                  : 'যেসব কর্মীর জন্য হাজিরা বোনাস প্রযোজ্য এবং ব্যক্তিগত পরিমাণ খালি আছে, মাসে অনুপস্থিতি না থাকলে এই পরিমাণ স্বয়ংক্রিয়ভাবে যুক্ত হবে।'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleToggleLock}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap ${
                monthConfig.isLocked
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {monthConfig.isLocked ? (
                <>
                  <Unlock className="h-4 w-4" />
                  {isEn ? 'Unlock Month (For Editing)' : 'মাস আনলক করুন (সম্পাদনার জন্য)'}
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  {isEn ? 'Finalize & Lock Month' : 'মাসের হিসাব চূড়ান্ত ও লক করুন'}
                </>
              )}
            </button>
          </div>

          <button
            type="submit"
            disabled={saving || monthConfig.isLocked}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-4 w-4" />
            {saving
              ? isEn
                ? 'Saving...'
                : 'সংরক্ষণ হচ্ছে...'
              : isEn
                ? 'Save Monthly Settings'
                : 'মাসিক সেটিংস সংরক্ষণ করুন'}
          </button>
        </div>
      </form>

      {/* Selective Cleanup Modal */}
      {cleanupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-950">
                {isEn ? 'Selective Monthly Record Reset' : 'সিলেক্টিভ মাসিক রেকর্ড রিসেট'} (
                {formatMonthLabel(selectedYear, selectedMonth, settings.language)})
              </h3>
              <button
                type="button"
                onClick={() => setCleanupModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              {isEn
                ? 'Select the specific records you want to remove for this month. Unchecked sections remain untouched.'
                : 'আপনি ঠিক কোন অংশটি এই মাস থেকে রিমুভ করতে চান তা নিচে টিক দিন। ব্যাকডেটেড অন্য কোনো অংশের রেকর্ড সুরক্ষিত রাখতে এটি সাহায্য করবে।'}
            </p>

            <div className="space-y-2.5 py-2 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={removeSummary}
                  onChange={(e) => setRemoveSummary(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 h-4 w-4"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    {isEn ? 'Salary History & Summary Record (Month Config)' : 'বেতন হিস্টরি ও সামারি রেকর্ড (Month Config)'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Removes this month from multi-month comparisons and reports.'
                      : 'বহু-মাসের তুলনা ও রিপোর্ট তালিকা থেকে এই মাসটি সরিয়ে ফেলবে।'}
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={removeAttendance}
                  onChange={(e) => setRemoveAttendance(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 h-4 w-4"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    {isEn ? 'Daily Attendance & Roster Entries' : 'দৈনিক হাজিরা ও রোস্টার এন্ট্রি'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Resets daily attendance logs and shift rosters for all workers this month.'
                      : 'এই মাসের সমস্ত শ্রমিকের দৈনিক হাজিরা লগ ও শিফট রোস্টার রিসেট করবে।'}
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={removeAdjustments}
                  onChange={(e) => setRemoveAdjustments(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 h-4 w-4"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    {isEn ? 'Overtime & Bonus Adjustments' : 'ওভারটাইম ও বোনাস অ্যাডজাস্টমেন্ট'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Clears extra OT, attendance/festival bonuses, and deduction notes for this month.'
                      : 'এই মাসের অতিরিক্ত OT, হাজিরা/উৎসব বোনাস এবং কর্তনের নোট মুছে ফেলবে।'}
                  </span>
                </div>
              </label>
            </div>

            {cleanupError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {cleanupError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  setCleanupModalOpen(false);
                  setCleanupError('');
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Cancel' : 'বাতিল'}
              </button>
              <button
                type="button"
                disabled={cleaningUp || monthConfig.isLocked || (!removeSummary && !removeAttendance && !removeAdjustments)}
                onClick={async () => {
                  setCleaningUp(true);
                  setCleanupError('');
                  try {
                    const res = await apiFetch('/api/month-config/selective', {
                      method: 'DELETE',
                      headers: {'Content-Type': 'application/json'},
                      body: JSON.stringify({
                        year: selectedYear,
                        month: selectedMonth,
                        removeSummary,
                        removeAttendance,
                        removeAdjustments,
                      }),
                    });
                    const data = (await res.json().catch(() => ({}))) as {error?: string};
                    if (!res.ok) {
                      setCleanupError(
                        data.error ||
                          (isEn
                            ? 'Failed to delete selected monthly records.'
                            : 'নির্বাচিত মাসিক রেকর্ড মুছে ফেলা যায়নি।')
                      );
                      return;
                    }
                    setCleanupModalOpen(false);
                    setCleanupError('');
                    setMessage(
                      isEn
                        ? 'Selected monthly records deleted successfully.'
                        : 'নির্বাচিত মাসিক রেকর্ড সফলভাবে মুছে ফেলা হয়েছে।'
                    );
                    await onRefresh();
                  } catch {
                    setCleanupError(
                      isEn
                        ? 'Network error while deleting monthly records.'
                        : 'নেটওয়ার্ক ত্রুটি: মাসিক রেকর্ড মুছে ফেলা যায়নি।'
                    );
                  } finally {
                    setCleaningUp(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {cleaningUp
                  ? isEn
                    ? 'Deleting...'
                    : 'মুছে ফেলা হচ্ছে...'
                  : isEn
                    ? 'Confirm Delete'
                    : 'নিশ্চিতভাবে মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Maintenance, Integrity & Audit Log */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">
                {isEn
                  ? 'Monthly Data Maintenance & Audit Log'
                  : 'মাসিক ডাটা রক্ষণাবেক্ষণ ও পরিবর্তন লগ'}
              </h3>
            </div>
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'Integrity Status: ' : 'ডাটা নিরাপত্তা অবস্থা: '}
              <span
                className={
                  monthConfig.integrityValid !== false ? 'text-emerald-700' : 'text-rose-700 font-semibold'
                }
              >
                {monthConfig.integrityValid !== false
                  ? isEn
                    ? 'Verified (Intact)'
                    : 'যাচাইকৃত (অক্ষুণ্ণ)'
                  : isEn
                    ? 'Warning: Modification Detected'
                    : 'সতর্কতা: পরিবর্তন শনাক্ত'}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={monthConfig.isLocked}
            title={
              monthConfig.isLocked
                ? isEn
                  ? 'Unlock this month first before clearing records'
                  : 'রেকর্ড মুছতে হলে আগে মাসটি আনলক করুন'
                : undefined
            }
            onClick={() => setCleanupModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap self-start sm:self-auto"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {isEn ? 'Selective Reset / Clear Month Data' : 'মাসিক রেকর্ড সিলেক্টিভ রিসেট / মুছুন'}
            </span>
          </button>
        </div>

        {monthLogs.length === 0 ? (
          <p className="text-xs text-slate-500">
            {isEn
              ? 'No change logs recorded for this month yet.'
              : 'এই মাসের জন্য এখনো কোনো পরিবর্তন লগ রেকর্ড হয়নি।'}
          </p>
        ) : (
          <>
            <p className="mb-2 text-[11px] text-slate-500">
              {isEn
                ? 'Showing up to latest 50 changes for this month.'
                : 'এই মাসের সর্বশেষ ৫০টি পরিবর্তন প্রদর্শিত হচ্ছে।'}
            </p>
            <div className="divide-y divide-slate-100 text-xs">
              {monthLogPagination.pagedItems.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2 gap-4">
                  <span className="text-slate-800">{log.details}</span>
                  <span className="font-mono-num shrink-0 text-slate-400">
                    {new Date(log.createdAt).toLocaleString(isEn ? 'en-US' : 'bn-BD')}
                  </span>
                </div>
              ))}
            </div>
            <TablePagination
              page={monthLogPagination.page}
              pageSize={monthLogPagination.pageSize}
              totalItems={monthLogPagination.totalItems}
              totalPages={monthLogPagination.totalPages}
              startIndex={monthLogPagination.startIndex}
              endIndex={monthLogPagination.endIndex}
              onPageChange={monthLogPagination.setPage}
              onPageSizeChange={monthLogPagination.setPageSize}
              isEn={isEn}
            />
          </>
        )}
      </div>
    </div>
  );
}
