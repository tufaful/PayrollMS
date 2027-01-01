import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Moon,
  Search,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_INFO,
  formatHours,
  formatTimeDisplay12h,
} from '../../shared/formatters';
import {
  round2,
  type AppSettings,
  type AuthUser,
  type UserRole,
} from '../../shared/payrollEngine';
import {canAccessNavTab} from '../../utils/authClient';
import ClickableWorkerTrigger from '../ClickableWorkerTrigger';
import {
  type AlertTab,
  type BreakdownTab,
  type DashboardAlertViewItem,
  type DashboardDailySummaryData,
  type DashboardDistributionSegment,
  type NavTab,
} from './dashboardTypes';

interface DashboardDailySectionProps {
  settings: AppSettings;
  isEn: boolean;
  effectiveUser: AuthUser | UserRole;
  dateLabel: {weekday: string; dateText: string};
  dayTypeLabel: string;
  isTodayInSelectedMonth: boolean;
  clampedDay: number;
  todayDay: number;
  isFutureDate: boolean;
  dailySummary: DashboardDailySummaryData;
  distributionSegments: DashboardDistributionSegment[];
  breakdownTab: BreakdownTab;
  onChangeBreakdownTab: (tab: BreakdownTab) => void;
  alertTab: AlertTab;
  onChangeAlertTab: (tab: AlertTab) => void;
  alertSearch: string;
  onChangeAlertSearch: (val: string) => void;
  filteredAlerts: DashboardAlertViewItem[];
  onNavigate: (tab: NavTab) => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function DashboardDailySection({
  settings,
  isEn,
  effectiveUser,
  dateLabel,
  dayTypeLabel,
  isTodayInSelectedMonth,
  clampedDay,
  todayDay,
  isFutureDate,
  dailySummary,
  distributionSegments,
  breakdownTab,
  onChangeBreakdownTab,
  alertTab,
  onChangeAlertTab,
  alertSearch,
  onChangeAlertSearch,
  filteredAlerts,
  onNavigate,
  onOpenEmployeeProfile,
}: DashboardDailySectionProps) {
  return (
    <>
      {/* Daily Focal Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span>{settings.factoryName}</span>
              <span aria-hidden="true">·</span>
              <span>{dateLabel.weekday}</span>
              <span aria-hidden="true">·</span>
              <span>{dayTypeLabel}</span>
              {isTodayInSelectedMonth && clampedDay === todayDay && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-teal-700">{isEn ? 'Today' : 'আজ'}</span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {dateLabel.dateText} — {isEn ? 'Daily Attendance Overview' : 'দৈনিক হাজিরা সারসংক্ষেপ'}
            </h2>
            <p className="text-sm text-slate-600">
              {isEn ? 'Active Workforce: ' : 'সক্রিয় কর্মী: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {dailySummary.totalActive}
              </span>
              <span className="mx-2 text-slate-300">|</span>
              {isEn ? 'Scheduled Duty: ' : 'নির্ধারিত ডিউটি: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {dailySummary.scheduledWorkCount}
              </span>
              <span className="mx-2 text-slate-300">|</span>
              {isEn ? 'Night Shift: ' : 'নাইট শিফট: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {dailySummary.nightDutyCount}
              </span>
              <span className="mx-2 text-slate-300">|</span>
              {isEn ? 'Daily OT: ' : 'দৈনিক OT: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {formatHours(dailySummary.totalOtHours)} {isEn ? 'hrs' : 'ঘণ্টা'}
              </span>
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end">
            <div className="text-left lg:text-right">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Daily Attendance Rate' : 'দৈনিক উপস্থিতির হার'}
              </div>
              <div className="font-mono-num mt-0.5 text-3xl font-bold tracking-tight text-teal-700">
                {dailySummary.scheduledWorkCount > 0
                  ? `${dailySummary.attendanceRate.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {canAccessNavTab(effectiveUser, 'attendance') && (
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CalendarDays className="h-4 w-4" />
                  {isEn ? 'Open Daily In/Out Sheet' : 'দৈনিক ইন-আউট শিট'}
                </button>
              )}
              {canAccessNavTab(effectiveUser, 'employees') && (
                <button
                  type="button"
                  onClick={() => onNavigate('employees')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="h-4 w-4" />
                  {isEn ? 'Employees' : 'কর্মী তালিকা'}
                </button>
              )}
              {canAccessNavTab(effectiveUser, 'reports') && (
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  {isEn ? 'Attendance Reports' : 'বিস্তারিত রিপোর্ট'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Daily 4-Card KPI Strip with Inline Progress Bars */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Present KPI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Present Today' : 'আজকের উপস্থিত'}</span>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-bold text-slate-900">
              {dailySummary.presentCount + dailySummary.halfDayCount}
            </span>
            <span className="font-mono-num text-xs text-slate-500">
              / {dailySummary.scheduledWorkCount} {isEn ? 'scheduled' : 'নির্ধারিত'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{width: `${Math.min(100, dailySummary.attendanceRate)}%`}}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span>
              {isEn
                ? `Full: ${dailySummary.presentCount} · Half-Day: ${dailySummary.halfDayCount}`
                : `পূর্ণ: ${dailySummary.presentCount} · অর্ধদিবস: ${dailySummary.halfDayCount}`}
            </span>
            <span className="font-mono-num font-semibold text-emerald-700">
              {dailySummary.scheduledWorkCount > 0
                ? `${dailySummary.attendanceRate.toFixed(1)}%`
                : '—'}
            </span>
          </div>
        </div>

        {/* Absent & Leave KPI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Absent & On Leave' : 'অনুপস্থিত ও ছুটি'}</span>
            <UserX className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-bold text-rose-700">
              {dailySummary.absentCount + dailySummary.leaveCount}
            </span>
            <span className="text-xs text-slate-500">
              {isEn ? 'workers away' : 'জন কর্মবিরতিতে'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-rose-600 transition-all duration-300"
              style={{
                width: `${
                  dailySummary.scheduledWorkCount > 0
                    ? Math.min(
                        100,
                        ((dailySummary.absentCount + dailySummary.leaveCount) /
                          dailySummary.scheduledWorkCount) *
                          100
                      )
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span>
              {isEn
                ? `Absent: ${dailySummary.absentCount} · Leave: ${dailySummary.leaveCount}`
                : `অনুপস্থিত: ${dailySummary.absentCount} · ছুটি: ${dailySummary.leaveCount}`}
            </span>
            <span className="font-mono-num font-medium text-slate-600">
              {isEn
                ? `Off: ${dailySummary.weeklyOffCount + dailySummary.publicHolidayCount}`
                : `বন্ধ: ${dailySummary.weeklyOffCount + dailySummary.publicHolidayCount}`}
            </span>
          </div>
        </div>

        {/* Late Arrivals KPI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Late Arrivals' : 'বিলম্বে উপস্থিতি'}</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-bold text-amber-700">
              {dailySummary.lateCount}
            </span>
            <span className="text-xs text-slate-500">
              {isEn
                ? dailySummary.lateCount === 1
                  ? 'late punch'
                  : 'late punches'
                : 'জন দেরিতে এসেছেন'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-amber-500 transition-all duration-300"
              style={{
                width: `${
                  dailySummary.presentCount + dailySummary.halfDayCount > 0
                    ? Math.min(
                        100,
                        (dailySummary.lateCount /
                          (dailySummary.presentCount + dailySummary.halfDayCount)) *
                          100
                      )
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span>
              {dailySummary.lateCount > 0
                ? isEn
                  ? `Avg: ${dailySummary.avgLateMinutes}m · Max: ${dailySummary.maxLateMinutes}m`
                  : `গড়: ${dailySummary.avgLateMinutes} মি. · সর্বোচ্চ: ${dailySummary.maxLateMinutes} মি.`
                : isEn
                  ? 'No late arrivals'
                  : 'কোনো বিলম্ব নেই'}
            </span>
            <span className="font-mono-num font-medium text-slate-700">
              {dailySummary.onTimeRate.toFixed(0)}% {isEn ? 'on time' : 'সময়ে'}
            </span>
          </div>
        </div>

        {/* Daily OT & Night Duty KPI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Daily Overtime & Night' : 'দৈনিক OT ও নাইট শিফট'}</span>
            <Clock className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-bold text-slate-900">
              {formatHours(dailySummary.totalOtHours)} {isEn ? 'hrs' : 'ঘণ্টা'}
            </span>
            <span className="text-xs text-slate-500">
              {isEn ? `(${dailySummary.otWorkerCount} workers)` : `(${dailySummary.otWorkerCount} জন)`}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-sky-600 transition-all duration-300"
              style={{
                width: `${
                  dailySummary.totalActive > 0
                    ? Math.min(100, (dailySummary.otWorkerCount / dailySummary.totalActive) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
            <span>
              {isEn
                ? `Reg: ${formatHours(dailySummary.regularOtHours)}h · Hol: ${formatHours(dailySummary.holidayOtHours)}h`
                : `নিয়মিত: ${formatHours(dailySummary.regularOtHours)}ঘ · ছুটি: ${formatHours(dailySummary.holidayOtHours)}ঘ`}
            </span>
            <span className="inline-flex items-center gap-1 font-mono-num font-medium text-slate-700">
              <Moon className="h-3 w-3 text-indigo-600" />
              {dailySummary.nightDutyCount}
            </span>
          </div>
        </div>
      </div>

      {/* Workforce Attendance Distribution Progress Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {isEn ? 'Workforce Status Distribution' : 'কর্মীদের দৈনিক অবস্থার বিন্যাস'}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? `Proportion across all ${dailySummary.totalActive} active workers on ${dateLabel.dateText}`
                : `${dateLabel.dateText} তারিখে মোট ${dailySummary.totalActive} জন সক্রিয় কর্মীর অবস্থান`}
            </p>
          </div>
          <span className="font-mono-num text-xs font-medium text-slate-600">
            {dailySummary.totalActive} {isEn ? 'total active' : 'মোট সক্রিয়'}
          </span>
        </div>

        {dailySummary.totalActive === 0 ? (
          <p className="mt-4 text-xs text-slate-500">
            {isEn ? 'No active workers registered yet.' : 'কোনো সক্রিয় কর্মী পাওয়া যায়নি।'}
          </p>
        ) : (
          <>
            <div
              className="mt-4 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100"
              role="img"
              aria-label={isEn ? 'Daily attendance distribution bar' : 'দৈনিক উপস্থিতির হার বার'}
            >
              {distributionSegments.map((seg) => (
                <div
                  key={seg.key}
                  style={{width: `${seg.pct}%`}}
                  title={`${seg.label}: ${seg.count} (${seg.pct}%)`}
                  className={`${seg.barClass} h-full border-r border-white/60 last:border-r-0 transition-all duration-300`}
                />
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              {distributionSegments.map((seg) => (
                <div key={seg.key} className="flex items-center gap-2 text-xs">
                  <span className={`h-2.5 w-2.5 rounded-xs ${seg.swatchClass}`} />
                  <span className="text-slate-600">{seg.label}</span>
                  <span className="font-mono-num font-semibold text-slate-900">{seg.count}</span>
                  <span className="font-mono-num text-slate-400">({seg.pct.toFixed(0)}%)</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Department/Shift Breakdown & Late/Absent Exception Alerts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Breakdown Panel */}
        <div className="xl:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {breakdownTab === 'department'
                  ? isEn
                    ? 'Department Attendance Breakdown'
                    : 'ডিপার্টমেন্ট ভিত্তিক হাজিরা বিশ্লেষণ'
                  : isEn
                    ? 'Shift Coverage & Attendance'
                    : 'শিফট ভিত্তিক হাজিরা ও উপস্থিতি'}
              </h3>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Visual attendance rate, absences, late count & OT by group'
                  : 'প্রতিটি গ্রুপের উপস্থিতির হার, অনুপস্থিতি, বিলম্ব ও OT'}
              </p>
            </div>
            <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => onChangeBreakdownTab('department')}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  breakdownTab === 'department'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Departments' : 'ডিপার্টমেন্ট'}
              </button>
              <button
                type="button"
                onClick={() => onChangeBreakdownTab('shift')}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  breakdownTab === 'shift'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Shifts' : 'শিফট'}
              </button>
            </div>
          </div>

          {dailySummary.totalActive === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500">
                {isEn ? 'No active workers found.' : 'কোনো সক্রিয় শ্রমিক পাওয়া যায়নি।'}
              </p>
              {canAccessNavTab(effectiveUser, 'employees') && (
                <button
                  type="button"
                  onClick={() => onNavigate('employees')}
                  className="mt-3 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  {isEn ? 'Add First Worker' : 'প্রথম শ্রমিক যোগ করুন'}
                </button>
              )}
            </div>
          ) : breakdownTab === 'department' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Duty' : 'ডিউটি'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Present' : 'উপস্থিত'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Late' : 'বিলম্ব'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Absent' : 'অনুপস্থিত'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'OT' : 'OT'}</th>
                    <th className="px-4 py-3 w-44">{isEn ? 'Attendance Rate' : 'উপস্থিতির হার'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailySummary.deptBreakdown.map((d) => {
                    const effective = d.present + d.halfDay * 0.5;
                    const rate = d.scheduled > 0 ? round2((effective / d.scheduled) * 100) : 0;
                    const barColor =
                      rate >= 90
                        ? 'bg-emerald-600'
                        : rate >= 75
                          ? 'bg-teal-600'
                          : rate >= 50
                            ? 'bg-amber-500'
                            : 'bg-rose-600';
                    return (
                      <tr key={d.department} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>{d.department}</div>
                          {d.leave > 0 && (
                            <div className="text-[11px] text-slate-500">
                              {isEn ? `${d.leave} on leave` : `${d.leave} জন ছুটিতে`}
                            </div>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-slate-700">
                          {d.scheduled}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right font-semibold text-emerald-700">
                          {d.present + d.halfDay}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-amber-700">
                          {d.late}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-rose-700">
                          {d.absent}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-slate-700">
                          {d.otHours > 0 ? `${formatHours(d.otHours)}h` : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {d.scheduled > 0 ? (
                            <div className="flex items-center gap-2.5">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${barColor}`}
                                  style={{width: `${Math.min(100, rate)}%`}}
                                />
                              </div>
                              <span className="font-mono-num w-11 text-right text-xs font-semibold text-slate-800">
                                {rate.toFixed(0)}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {d.pendingFuture > 0
                                ? isEn
                                  ? 'Pending'
                                  : 'অপেক্ষমান'
                                : isEn
                                  ? 'Off Day'
                                  : 'ছুটির দিন'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{isEn ? 'Shift' : 'শিফট'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Assigned' : 'মোট'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Present' : 'উপস্থিত'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Late' : 'বিলম্ব'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'Absent' : 'অনুপস্থিত'}</th>
                    <th className="px-3 py-3 text-right">{isEn ? 'OT' : 'OT'}</th>
                    <th className="px-4 py-3 w-44">{isEn ? 'Coverage' : 'উপস্থিতির হার'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailySummary.shiftBreakdown.map((s) => {
                    const dutyTotal = s.present + s.halfDay + s.absent + s.leave;
                    const effective = s.present + s.halfDay * 0.5;
                    const rate = dutyTotal > 0 ? round2((effective / dutyTotal) * 100) : 0;
                    return (
                      <tr key={s.key} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {s.code && !s.isWeeklyOff ? `${s.code} · ${s.name}` : s.name}
                          </div>
                          {s.window && (
                            <div className="font-mono-num text-[11px] text-slate-500">
                              {s.window}
                              {s.isNightShift
                                ? isEn
                                  ? ' · Night Shift'
                                  : ' · নাইট শিফট'
                                : ''}
                            </div>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-slate-700">
                          {s.scheduled}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right font-semibold text-emerald-700">
                          {s.present + s.halfDay}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-amber-700">
                          {s.late}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-rose-700">
                          {s.absent}
                        </td>
                        <td className="font-mono-num px-3 py-3 text-right text-slate-700">
                          {s.otHours > 0 ? `${formatHours(s.otHours)}h` : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {s.isWeeklyOff ? (
                            <span className="text-xs text-slate-500">
                              {isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি'}
                            </span>
                          ) : dutyTotal > 0 ? (
                            <div className="flex items-center gap-2.5">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-teal-600"
                                  style={{width: `${Math.min(100, rate)}%`}}
                                />
                              </div>
                              <span className="font-mono-num w-11 text-right text-xs font-semibold text-slate-800">
                                {rate.toFixed(0)}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {isEn ? 'Pending' : 'অপেক্ষমান'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Late & Absent Exception Alerts Panel */}
        <div className="rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {isEn ? 'Daily Exceptions & Alerts' : 'অনুপস্থিত ও বিলম্ব সতর্কতা'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Click any worker to inspect full profile'
                    : 'বিস্তারিত দেখতে কর্মীর নামে ক্লিক করুন'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => onChangeAlertTab('absent')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  alertTab === 'absent'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn
                  ? `Absent / Leave (${dailySummary.absentTotal})`
                  : `অনুপস্থিত / ছুটি (${dailySummary.absentTotal})`}
              </button>
              <button
                type="button"
                onClick={() => onChangeAlertTab('late')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  alertTab === 'late'
                    ? 'bg-white text-amber-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? `Late (${dailySummary.lateTotal})` : `বিলম্ব (${dailySummary.lateTotal})`}
              </button>
            </div>

            {(dailySummary.absentTotal > 5 || dailySummary.lateTotal > 5 || alertSearch.length > 0) && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={alertSearch}
                  onChange={(e) => onChangeAlertSearch(e.target.value)}
                  placeholder={
                    isEn ? 'Filter by name, ID, or department...' : 'নাম, আইডি বা ডিপার্টমেন্ট খুঁজুন...'
                  }
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-100">
            {filteredAlerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                <p className="mt-2.5 text-sm font-medium text-slate-800">
                  {alertTab === 'absent'
                    ? isEn
                      ? 'No absences or leave alerts'
                      : 'এই দিনে কোনো অনুপস্থিতি বা ছুটি নেই'
                    : isEn
                      ? 'No late arrivals recorded'
                      : 'এই দিনে কোনো বিলম্বের রেকর্ড নেই'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {isFutureDate && dailySummary.recordedCount === 0
                    ? isEn
                      ? 'Attendance has not been recorded for this upcoming date yet.'
                      : 'আসন্ন এই তারিখের হাজিরা এখনো সংরক্ষণ করা হয়নি।'
                    : isEn
                      ? 'All scheduled workers are accounted for cleanly.'
                      : 'নির্ধারিত সকল কর্মী স্বাভাবিক অবস্থায় আছেন।'}
                </p>
              </div>
            ) : (
              filteredAlerts.map((item) => {
                const statusInfo = ATTENDANCE_STATUS_INFO[item.status];
                return (
                  <div
                    key={item.employeeId}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/80 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <ClickableWorkerTrigger
                          employeeId={item.employeeId}
                          label={item.name}
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                          className="truncate text-sm"
                        />
                        <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                          #{item.employeeId}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {item.department}
                        <span className="mx-1.5 text-slate-300">·</span>
                        {item.shiftCode && !item.isWeeklyOff ? item.shiftCode : item.shiftName}
                      </div>
                    </div>

                    {alertTab === 'late' ? (
                      <div className="shrink-0 text-right">
                        <div className="font-mono-num text-xs font-semibold text-amber-700">
                          +{item.lateMinutes} {isEn ? 'min' : 'মি.'}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {isEn ? 'IN' : 'প্রবেশ'} {formatTimeDisplay12h(item.inTime)}
                        </div>
                      </div>
                    ) : (
                      <div className="shrink-0 text-right">
                        <div className={`text-xs font-semibold ${statusInfo.colorClass}`}>
                          {isEn ? statusInfo.shortEn : statusInfo.shortBn}
                        </div>
                        {item.status === 'H' && item.inTime && (
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {formatTimeDisplay12h(item.inTime)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50/60 px-5 py-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              {isEn ? `Showing ${filteredAlerts.length} workers` : `মোট ${filteredAlerts.length} জন`}
            </span>
            {canAccessNavTab(effectiveUser, 'attendance') && (
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800 cursor-pointer whitespace-nowrap"
              >
                {isEn ? 'Manage in Attendance' : 'হাজিরা শিটে দেখুন'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
