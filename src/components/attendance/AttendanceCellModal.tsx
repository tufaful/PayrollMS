import type {Dispatch, FormEvent, SetStateAction} from 'react';
import {AlertCircle, CheckCircle2, Clock, Moon, RotateCcw, X} from 'lucide-react';
import {
  ATTENDANCE_STATUS_INFO,
  formatLateMinutes,
  formatShiftTime12h,
  formatWorkedMinutes,
  SHIFT_COLOR_STYLES,
} from '../../shared/formatters';
import type {
  AttendanceStatus,
  calculateAttendanceTimeMetrics,
  Employee,
  resolveEmployeeDayRoster,
} from '../../shared/payrollEngine';

export interface AttendanceCellModalState {
  open: boolean;
  employee: Employee | null;
  day: number;
  targetDate: string;
  targetMonthKey: string;
  targetDateLabel: string;
  status: AttendanceStatus;
  inTime: string;
  outTime: string;
  regularOtHours: string;
  holidayOtHours: string;
  compOffDays: number;
  manualOt: boolean;
}

interface AttendanceCellModalProps {
  cellModal: AttendanceCellModalState;
  setCellModal: Dispatch<SetStateAction<AttendanceCellModalState>>;
  cellModalError: string;
  cellModalRoster: ReturnType<typeof resolveEmployeeDayRoster> | null;
  cellModalMetrics: ReturnType<typeof calculateAttendanceTimeMetrics> | null;
  isEn: boolean;
  language: 'bn' | 'en';
  saving: boolean;
  onSubmit: (e: FormEvent) => void;
  onStatusClick: (st: AttendanceStatus) => void;
  onTimeChange: (field: 'inTime' | 'outTime', value: string) => void;
  onFillShiftDefaults: () => void;
}

export default function AttendanceCellModal({
  cellModal,
  setCellModal,
  cellModalError,
  cellModalRoster,
  cellModalMetrics,
  isEn,
  language,
  saving,
  onSubmit: handleSaveCellModal,
  onStatusClick: handleCellModalStatusClick,
  onTimeChange: updateCellModalTime,
  onFillShiftDefaults: fillCellModalShiftDefaultTimes,
}: AttendanceCellModalProps) {
  if (!cellModal.open || !cellModal.employee) return null;
  const settings = {language};
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {cellModal.targetDateLabel || (isEn ? `Day ${cellModal.day}` : `তারিখ ${cellModal.day}`)} —{' '}
                  {isEn ? 'Edit Attendance, IN/OUT Time & OT' : 'হাজিরা, ইন/আউট টাইম ও OT সম্পাদনা'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {cellModal.employee.employeeId} · {cellModal.employee.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCellModal((prev) => ({...prev, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCellModal} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {cellModalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {cellModalError}
                  </div>
                )}
                {cellModalRoster && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-600">
                      {isEn ? 'Assigned Roster:' : 'নির্ধারিত রোস্টার:'}
                    </span>
                    {cellModalRoster.isWeeklyOff ? (
                      <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                        {isEn ? 'OFF — Weekly Off' : 'OFF — সাপ্তাহিক ছুটি'}
                      </span>
                    ) : cellModalRoster.shift ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                          SHIFT_COLOR_STYLES[cellModalRoster.shift.colorKey].cellClass
                        }`}
                      >
                        {cellModalRoster.shift.isNightShift && <Moon className="h-3 w-3" />}
                        {cellModalRoster.shift.code} · {cellModalRoster.shift.name} (
                        {formatShiftTime12h(cellModalRoster.shift.startTime)}–
                        {formatShiftTime12h(cellModalRoster.shift.endTime)} · {isEn ? 'Grace' : 'গ্রেস'}{' '}
                        {cellModalRoster.shift.graceMinutes ?? 0}
                        {isEn ? 'm' : 'মি.'})
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {isEn ? 'Default 08:00–17:00 (Grace 15m)' : 'ডিফল্ট ০৮:০০–১৭:০০ (গ্রেস ১৫মি.)'}
                      </span>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {isEn ? 'Select Attendance Status' : 'হাজিরার অবস্থা নির্বাচন করুন'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['P', 'A', 'H', 'W', 'L', 'G'] as AttendanceStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleCellModalStatusClick(st)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          cellModal.status === st
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {isEn ? ATTENDANCE_STATUS_INFO[st].en : ATTENDANCE_STATUS_INFO[st].bn}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Comp-Off vs OT Selector for Weekly Off / Roster Off / Public Holiday */}
                {(cellModal.status === 'W' || cellModal.status === 'G') && (
                  <div className="rounded-lg border border-cyan-200 bg-cyan-50/70 p-3 space-y-2.5">
                    <div>
                      <div className="text-xs font-semibold text-cyan-950">
                        {isEn
                          ? 'Duty Compensation: OT or Compensatory Off?'
                          : 'ছুটির দিনের ডিউটির বিনিময়: OT নাকি বদলি ছুটি (Comp-Off)?'}
                      </div>
                      <p className="mt-0.5 text-[11px] text-cyan-900/80">
                        {cellModal.status === 'G'
                          ? isEn
                            ? 'Public Holiday duty — credit directly to Comp-Off instead of paying OT.'
                            : 'সরকারি ছুটির দিনের ডিউটি — OT-এর বদলে সরাসরি বদলি ছুটি হিসেবে জমা রাখুন।'
                          : cellModalRoster?.isOverride && cellModalRoster.isWeeklyOff
                            ? isEn
                              ? 'Roster-assigned weekly off duty — works for any designated off day, not just Friday.'
                              : 'রোস্টার নির্ধারিত সাপ্তাহিক ছুটির ডিউটি — শুধু শুক্রবার নয়, কর্মীর যেকোনো নির্ধারিত ছুটির দিনের জন্য প্রযোজ্য।'
                            : isEn
                              ? 'Weekly off duty — credit to Comp-Off balance (automatically adjusts any advance due leave).'
                              : 'সাপ্তাহিক ছুটির দিনের ডিউটি — বদলি ছুটি হিসেবে জমা হবে (আগে নেওয়া পাওনা ছুটির সাথেও অটো সমন্বয় হবে)।'}
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        {val: 0, en: 'Keep as OT', bn: 'OT হিসেবে'},
                        {val: 0.5, en: 'Comp-Off +0.5d', bn: 'বদলি +০.৫ দিন'},
                        {val: 1, en: 'Comp-Off +1d', bn: 'বদলি +১ দিন'},
                      ].map((opt) => {
                        const active = cellModal.compOffDays === opt.val;
                        return (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() =>
                              setCellModal((prev) => ({
                                ...prev,
                                compOffDays: opt.val,
                                ...(opt.val > 0
                                  ? {regularOtHours: '0', holidayOtHours: '0', manualOt: false}
                                  : {}),
                              }))
                            }
                            className={`rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                              active
                                ? opt.val > 0
                                  ? 'border-cyan-700 bg-cyan-700 text-white'
                                  : 'border-slate-700 bg-slate-800 text-white'
                                : 'border-cyan-200 bg-white text-cyan-950 hover:bg-cyan-100/60'
                            }`}
                          >
                            {isEn ? opt.en : opt.bn}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* IN & OUT Time Inputs */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-teal-700" />
                      {isEn
                        ? 'IN & OUT Time (Auto Late & OT)'
                        : 'ইন ও আউট টাইম (স্বয়ংক্রিয় লেট ও OT)'}
                    </span>
                    <div className="flex items-center gap-3">
                      {cellModal.status !== 'A' && (!cellModal.inTime || !cellModal.outTime) && (
                        <button
                          type="button"
                          onClick={fillCellModalShiftDefaultTimes}
                          className="text-[11px] font-medium text-teal-700 hover:underline"
                        >
                          {isEn ? 'Fill Shift Time' : 'শিফট টাইম বসান'}
                        </button>
                      )}
                      {cellModal.status !== 'A' && (cellModal.inTime || cellModal.outTime) && (
                        <button
                          type="button"
                          onClick={() =>
                            setCellModal((prev) => ({
                              ...prev,
                              inTime: '',
                              outTime: '',
                              regularOtHours: '0',
                              holidayOtHours: '0',
                              manualOt: false,
                            }))
                          }
                          className="text-[11px] font-medium text-rose-600 hover:underline"
                        >
                          {isEn ? 'Clear Times' : 'সময় পরিষ্কার'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {isEn ? 'IN Time' : 'ইন টাইম (IN Time)'}
                      </label>
                      <input
                        type="time"
                        disabled={cellModal.status === 'A'}
                        value={cellModal.status === 'A' ? '' : cellModal.inTime}
                        onChange={(e) => updateCellModalTime('inTime', e.target.value)}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {isEn ? 'OUT Time' : 'আউট টাইম (OUT Time)'}
                      </label>
                      <input
                        type="time"
                        disabled={cellModal.status === 'A'}
                        value={cellModal.status === 'A' ? '' : cellModal.outTime}
                        onChange={(e) => updateCellModalTime('outTime', e.target.value)}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </div>
                  </div>

                  {cellModalMetrics && cellModal.status !== 'A' && (cellModal.inTime || cellModal.outTime) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        {cellModalMetrics.lateMinutes > 0 ? (
                          <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-amber-800">
                            <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                            {isEn ? 'Late: ' : 'বিলম্ব: '}
                            {formatLateMinutes(cellModalMetrics.lateMinutes, settings.language)}
                          </span>
                        ) : cellModal.inTime && (cellModal.status === 'P' || cellModal.status === 'H') ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isEn ? 'Present On Time' : 'সময়মতো উপস্থিত'}
                          </span>
                        ) : null}
                      </div>
                      {cellModal.inTime && cellModal.outTime && (
                        <div className="font-mono-num text-slate-700">
                          {isEn ? 'Net Worked: ' : 'নিট কর্মঘণ্টা: '}
                          <strong>
                            {formatWorkedMinutes(cellModalMetrics.workedMinutes, settings.language)}
                          </strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Regular OT (hrs)' : 'Regular OT (ঘণ্টা)'}
                      </label>
                      {cellModal.manualOt && cellModal.inTime && cellModal.outTime && cellModalMetrics && (
                        <button
                          type="button"
                          onClick={() =>
                            setCellModal((prev) => ({
                              ...prev,
                              regularOtHours: String(cellModalMetrics.regularOtHours),
                              holidayOtHours: String(cellModalMetrics.holidayOtHours),
                              manualOt: false,
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {isEn ? 'Auto Calculate' : 'অটো হিসাব'}
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.25"
                      disabled={cellModal.status === 'A'}
                      value={cellModal.status === 'A' ? '0' : cellModal.regularOtHours}
                      onChange={(e) => {
                        const v = e.target.value;
                        const num = Number(v) || 0;
                        setCellModal((prev) => ({
                          ...prev,
                          regularOtHours: v,
                          manualOt: true,
                          ...(num > 0 ? {compOffDays: 0} : {}),
                        }));
                      }}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Holiday OT (hrs)' : 'Holiday OT (ঘণ্টা)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.25"
                      disabled={cellModal.status === 'A'}
                      value={cellModal.status === 'A' ? '0' : cellModal.holidayOtHours}
                      onChange={(e) => {
                        const v = e.target.value;
                        const num = Number(v) || 0;
                        setCellModal((prev) => ({
                          ...prev,
                          holidayOtHours: v,
                          manualOt: true,
                          ...(num > 0 ? {compOffDays: 0} : {}),
                        }));
                      }}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Note: Entering IN/OUT times auto-calculates OT based on shift rules; you can manually adjust and save if needed.'
                    : 'দ্রষ্টব্য: ইন-আউট সময় দিলে শিফট অনুযায়ী OT স্বয়ংক্রিয়ভাবে বসে; প্রয়োজনে সরাসরি পরিবর্তন করে সেভ করতে পারবেন।'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setCellModal((prev) => ({...prev, open: false}))}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {saving ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
  );
}
