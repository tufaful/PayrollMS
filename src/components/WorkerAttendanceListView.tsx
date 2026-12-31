import {
  AlertCircle,
  Calendar,
  CalendarRange,
  FileSpreadsheet,
  Moon,
  Printer,
  RefreshCw,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {
  ATTENDANCE_STATUS_INFO,
  BENGALI_MONTHS,
  ENGLISH_MONTHS,
  formatHours,
  formatLateMinutes,
  formatMonthLabel,
  formatTimeDisplay12h,
  SHIFT_COLOR_STYLES,
} from '../shared/formatters';
import {
  getDaysInMonth,
  round2,
  type AppSettings,
  type Employee,
  type EmployeeAttendanceLogResponse,
  type EmployeeAttendanceLogRow,
} from '../shared/payrollEngine';
import {exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import SearchableWorkerSelect from './SearchableWorkerSelect';

interface WorkerAttendanceListViewProps {
  settings: AppSettings;
  employees: Employee[];
  defaultYear: number;
  defaultMonth: number;
  initialEmployeeId?: string;
  allowEmployeeSwitch?: boolean;
  isModal?: boolean;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

type DateMode = 'month' | 'custom';
type StatusFilter = 'ALL' | 'P' | 'A' | 'H' | 'LEAVE' | 'OT' | 'LATE';

function toYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getSalaryCycleRange(year: number, month: number): {startDate: string; endDate: string} {
  let prevYear = year;
  let prevMonth = month - 1;
  if (prevMonth < 1) {
    prevMonth = 12;
    prevYear -= 1;
  }
  return {
    startDate: toYmd(prevYear, prevMonth, 26),
    endDate: toYmd(year, month, 25),
  };
}

function getLast15DaysRange(): {startDate: string; endDate: string} {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - 14);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return {startDate: fmt(start), endDate: fmt(end)};
}

function formatReadableDate(ymd: string, lang: 'bn' | 'en'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = m[3];
  const monthShortEn = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const monthLabel =
    lang === 'en'
      ? monthShortEn[monthIdx] || m[2]
      : BENGALI_MONTHS[monthIdx] || m[2];
  return `${day} ${monthLabel} ${year}`;
}

export default function WorkerAttendanceListView({
  settings,
  employees,
  defaultYear,
  defaultMonth,
  initialEmployeeId,
  allowEmployeeSwitch = true,
  isModal = false,
  onOpenEmployeeProfile,
}: WorkerAttendanceListViewProps) {
  const isEn = settings.language === 'en';
  const sortedEmployees = useMemo(() => {
    return [...employees].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
      return a.employeeId.localeCompare(b.employeeId);
    });
  }, [employees]);

  const [selectedEmpId, setSelectedEmpId] = useState<string>(() => {
    if (initialEmployeeId) return initialEmployeeId;
    return sortedEmployees[0]?.employeeId || '';
  });

  const [mode, setMode] = useState<DateMode>('month');
  const [year, setYear] = useState<number>(defaultYear);
  const [month, setMonth] = useState<number>(defaultMonth);
  const [startDate, setStartDate] = useState<string>(() => toYmd(defaultYear, defaultMonth, 1));
  const [endDate, setEndDate] = useState<string>(() =>
    toYmd(defaultYear, defaultMonth, getDaysInMonth(defaultYear, defaultMonth))
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const [logData, setLogData] = useState<EmployeeAttendanceLogResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Sync when initialEmployeeId changes externally (e.g. clicking a worker row)
  useEffect(() => {
    if (initialEmployeeId) {
      setSelectedEmpId(initialEmployeeId);
    } else if (!selectedEmpId && sortedEmployees[0]) {
      setSelectedEmpId(sortedEmployees[0].employeeId);
    }
  }, [initialEmployeeId, sortedEmployees, selectedEmpId]);

  // Sync default month/year when global header selector changes in month mode
  useEffect(() => {
    setYear(defaultYear);
    setMonth(defaultMonth);
  }, [defaultYear, defaultMonth]);

  const fetchAttendanceLog = useCallback(async () => {
    if (!selectedEmpId) {
      setLogData(null);
      return;
    }

    if (mode === 'custom') {
      if (!startDate || !endDate) {
        setErrorMsg(
          isEn ? 'Please select both start and end dates.' : 'শুরুর এবং শেষের তারিখ নির্বাচন করুন।'
        );
        return;
      }
      if (startDate > endDate) {
        setErrorMsg(
          isEn
            ? 'Start date cannot be later than end date.'
            : 'শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।'
        );
        return;
      }
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        employeeId: selectedEmpId,
        mode,
      });
      if (mode === 'month') {
        params.set('year', String(year));
        params.set('month', String(month));
      } else {
        params.set('startDate', startDate);
        params.set('endDate', endDate);
      }

      const res = await apiFetch(`/api/employee-attendance-log?${params.toString()}`);
      const json = (await res.json()) as EmployeeAttendanceLogResponse & {error?: string};
      if (!res.ok) {
        setErrorMsg(
          json.error || (isEn ? 'Failed to load attendance log.' : 'অ্যাটেন্ডেন্স লিস্ট লোড করা যায়নি।')
        );
        return;
      }
      setLogData(json);
    } catch {
      setErrorMsg(isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [selectedEmpId, mode, year, month, startDate, endDate, isEn]);

  useEffect(() => {
    fetchAttendanceLog();
  }, [fetchAttendanceLog]);

  const statusCounts = useMemo(() => {
    const rows = logData?.rows || [];
    return {
      ALL: rows.length,
      P: rows.filter((r) => r.status === 'P').length,
      A: rows.filter((r) => r.status === 'A').length,
      H: rows.filter((r) => r.status === 'H').length,
      LEAVE: rows.filter((r) => r.status === 'W' || r.status === 'L' || r.status === 'G').length,
      OT: rows.filter((r) => r.totalOtHours > 0).length,
      LATE: rows.filter((r) => r.lateMinutes > 0).length,
    };
  }, [logData]);

  const filteredRows = useMemo<EmployeeAttendanceLogRow[]>(() => {
    const rows = logData?.rows || [];
    if (statusFilter === 'ALL') return rows;
    if (statusFilter === 'LEAVE') {
      return rows.filter((r) => r.status === 'W' || r.status === 'L' || r.status === 'G');
    }
    if (statusFilter === 'OT') {
      return rows.filter((r) => r.totalOtHours > 0);
    }
    if (statusFilter === 'LATE') {
      return rows.filter((r) => r.lateMinutes > 0);
    }
    return rows.filter((r) => r.status === statusFilter);
  }, [logData, statusFilter]);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const listResetKey = `${selectedEmpId}|${mode}|${year}|${month}|${startDate}|${endDate}|${statusFilter}`;
  const listPagination = usePagination(filteredRows, {
    resetKey: listResetKey,
    scrollContainerRef: tableScrollRef,
  });

  const filteredTotals = useMemo(() => {
    let regularOt = 0;
    let holidayOt = 0;
    let totalOt = 0;
    let lateDays = 0;
    let totalLateMinutes = 0;
    for (const r of filteredRows) {
      regularOt += r.regularOtHours;
      holidayOt += r.holidayOtHours;
      totalOt += r.totalOtHours;
      if (r.lateMinutes > 0) {
        lateDays += 1;
        totalLateMinutes += r.lateMinutes;
      }
    }
    return {
      regularOt: round2(regularOt),
      holidayOt: round2(holidayOt),
      totalOt: round2(totalOt),
      lateDays,
      totalLateMinutes,
    };
  }, [filteredRows]);

  const applyPreset = (preset: 'current_month' | 'last_15' | 'salary_cycle') => {
    setMode('custom');
    if (preset === 'current_month') {
      setStartDate(toYmd(year, month, 1));
      setEndDate(toYmd(year, month, getDaysInMonth(year, month)));
    } else if (preset === 'last_15') {
      const r = getLast15DaysRange();
      setStartDate(r.startDate);
      setEndDate(r.endDate);
    } else {
      const r = getSalaryCycleRange(year, month);
      setStartDate(r.startDate);
      setEndDate(r.endDate);
    }
  };

  const handleExportExcel = () => {
    if (!logData || filteredRows.length === 0) return;
    const emp = logData.employee;
    const filename = `attendance_job_card_${emp.employeeId}_${logData.startDate}_to_${logData.endDate}.xlsx`;

    const headers = isEn
      ? [
          'Employee ID',
          'Employee Name',
          'Date',
          'Weekday',
          'Status Code',
          'Status Label',
          'Assigned Shift',
          'Shift Time',
          'IN Time',
          'OUT Time',
          'Late (min)',
          'Regular OT (hrs)',
          'Holiday OT (hrs)',
          'Total OT (hrs)',
          'Night Duty',
          'Note',
        ]
      : [
          'শ্রমিক আইডি',
          'শ্রমিকের নাম',
          'তারিখ',
          'বার',
          'স্ট্যাটাস কোড',
          'স্ট্যাটাস বিবরণ',
          'নির্ধারিত শিফট',
          'শিফট সময়',
          'ইন টাইম',
          'আউট টাইম',
          'বিলম্ব (মি.)',
          'সাধারণ OT (ঘণ্টা)',
          'ছুটির OT (ঘণ্টা)',
          'মোট OT (ঘণ্টা)',
          'নাইট ডিউটি',
          'নোট',
        ];

    const dataRows: (string | number)[][] = filteredRows.map((row) => {
      const stInfo = ATTENDANCE_STATUS_INFO[row.status];
      const shiftLabel = row.isWeeklyOff
        ? isEn
          ? 'OFF · Weekly Holiday'
          : 'OFF · সাপ্তাহিক ছুটি'
        : row.shiftCode
          ? `[${row.shiftCode}] ${row.shiftName}`
          : row.shiftName;
      return [
        emp.employeeId,
        emp.name,
        row.date,
        isEn ? row.weekdayEn : row.weekdayBn,
        row.status,
        isEn ? stInfo.shortEn : stInfo.shortBn,
        shiftLabel,
        row.shiftTimeLabel || '—',
        formatTimeDisplay12h(row.inTime),
        formatTimeDisplay12h(row.outTime),
        row.lateMinutes > 0 ? row.lateMinutes : 0,
        row.regularOtHours,
        row.holidayOtHours,
        row.totalOtHours,
        row.isNightWorked
          ? isEn
            ? 'Yes (Night)'
            : 'হ্যাঁ (Night)'
          : row.isNightShift
            ? isEn
              ? 'Night Shift'
              : 'নাইট শিফট'
            : '—',
        row.rosterNote || (row.isRosterOverride ? (isEn ? 'Roster Override' : 'রোস্টার পরিবর্তন') : ''),
      ];
    });

    dataRows.push([
      emp.employeeId,
      emp.name,
      isEn ? `Total ${filteredRows.length} days` : `মোট ${filteredRows.length} দিন`,
      isEn ? `${logData.startDate} to ${logData.endDate}` : `${logData.startDate} থেকে ${logData.endDate}`,
      `P:${logData.summary.presentDays} A:${logData.summary.absentDays} H:${logData.summary.halfDays}`,
      `W:${logData.summary.weeklyHolidayDays} L:${logData.summary.paidLeaveDays} G:${logData.summary.publicHolidayDays}`,
      isEn ? 'Total (Filtered)' : 'সর্বমোট (Filtered)',
      isEn
        ? `Night: ${formatHours(logData.summary.nightShiftDays)} days`
        : `নাইট: ${formatHours(logData.summary.nightShiftDays)} দিন`,
      isEn ? `Late: ${filteredTotals.lateDays} days` : `বিলম্ব: ${filteredTotals.lateDays} দিন`,
      isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)',
      filteredTotals.totalLateMinutes,
      filteredTotals.regularOt,
      filteredTotals.holidayOt,
      filteredTotals.totalOt,
      '',
      '',
    ]);

    exportToExcel(filename, `${emp.employeeId} Job Card`, headers, dataRows);
  };

  const activeEmployee =
    logData?.employee || sortedEmployees.find((e) => e.employeeId === selectedEmpId) || null;

  const periodLabel =
    mode === 'month'
      ? formatMonthLabel(year, month, settings.language)
      : `${formatReadableDate(logData?.startDate || startDate, settings.language)} – ${formatReadableDate(logData?.endDate || endDate, settings.language)}`;

  if (sortedEmployees.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {isEn
          ? 'No employees registered yet. Add employees from Employee Management first.'
          : 'কোনো শ্রমিক নিবন্ধিত নেই। প্রথমে শ্রমিক ব্যবস্থাপনা থেকে শ্রমিক যোগ করুন।'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Control Toolbar (Hidden on Print) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5 no-print">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          {/* Left: Worker Picker + Date Mode Controls */}
          <div className="flex flex-wrap items-end gap-3">
            {allowEmployeeSwitch && (
              <div className="min-w-[260px] max-w-xs">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {isEn ? 'Select Employee' : 'শ্রমিক নির্বাচন করুন'}
                </label>
                <SearchableWorkerSelect
                  employees={sortedEmployees}
                  value={selectedEmpId}
                  onChange={setSelectedEmpId}
                  ariaLabel={isEn ? 'Select Employee' : 'শ্রমিক নির্বাচন করুন'}
                  language={settings.language}
                />
              </div>
            )}

            {/* Segmented Mode Switch */}
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                {isEn ? 'Date Range Mode' : 'তারিখ নির্ধারণ মোড'}
              </span>
              <div
                role="tablist"
                aria-label={isEn ? 'Date Range Mode' : 'তারিখ নির্ধারণ মোড'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'month'}
                  onClick={() => setMode('month')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                    mode === 'month'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar className={`h-3.5 w-3.5 shrink-0 ${mode === 'month' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
                  {isEn ? 'Monthly' : 'মাসিক'}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'custom'}
                  onClick={() => setMode('custom')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                    mode === 'custom'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CalendarRange className={`h-3.5 w-3.5 shrink-0 ${mode === 'custom' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
                  {isEn ? 'Custom Dates' : 'কাস্টম তারিখ'}
                </button>
              </div>
            </div>

            {/* Month Picker OR Custom Start/End Pickers */}
            {mode === 'month' ? (
              <div className="flex items-end gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isEn ? 'Month' : 'মাস'}
                  </label>
                  <select
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    {(settings.language === 'en' ? ENGLISH_MONTHS : BENGALI_MONTHS).map(
                      (mName, idx) => (
                        <option key={mName} value={idx + 1}>
                          {mName}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isEn ? 'Year' : 'বছর'}
                  </label>
                  <select
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="font-mono-num min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        ...Array.from({length: 101}, (_, i) => 2000 + i),
                        year,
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
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isEn ? 'Start Date' : 'শুরুর তারিখ'}
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isEn ? 'End Date' : 'শেষের তারিখ'}
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right: Export & Print Actions */}
          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center shrink-0">
            <button
              type="button"
              onClick={fetchAttendanceLog}
              disabled={loading}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'রিফ্রেশ'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!logData || filteredRows.length === 0 || loading}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 shrink-0" />
              <span>{isEn ? 'Download Excel' : 'Excel ডাউনলোড'}</span>
            </button>
            <button
              type="button"
              onClick={triggerPrintPdf}
              disabled={!logData || loading}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
            </button>
          </div>
        </div>

        {/* Custom Presets + Status Filter Bar */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-1.5 w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <span className="col-span-2 sm:col-span-1 sm:mr-1 text-[11px] font-semibold text-slate-500">
              {isEn ? 'Filter:' : 'ফিল্টার:'}
            </span>
            {(
              [
                {key: 'ALL', label: isEn ? 'All Days' : 'সব দিন'},
                {key: 'P', label: isEn ? 'Present (P)' : 'উপস্থিত (P)'},
                {key: 'A', label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)'},
                {key: 'H', label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)'},
                {key: 'LEAVE', label: isEn ? 'Leave/Off (W/L/G)' : 'ছুটি (W/L/G)'},
                {key: 'LATE', label: isEn ? 'Late' : 'বিলম্বিত (Late)'},
                {key: 'OT', label: isEn ? 'With Overtime' : 'ওভারটাইম যুক্ত'},
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key)}
                className={`${
                  item.key === 'ALL' ? 'col-span-2 sm:col-span-1' : ''
                } min-w-0 rounded-lg border px-2.5 py-1.5 sm:py-1 text-xs font-medium transition-colors truncate ${
                  statusFilter === item.key
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}{' '}
                <span className="font-mono-num opacity-80">({statusCounts[item.key]})</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5 w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <span className="col-span-3 sm:col-span-1 text-[11px] font-semibold text-slate-500">
              {isEn ? 'Quick Date Presets:' : 'দ্রুত তারিখ প্রিসেট:'}
            </span>
            <button
              type="button"
              onClick={() => applyPreset('current_month')}
              className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 truncate"
            >
              <span className="sm:hidden">{isEn ? 'Month' : 'মাস'}</span>
              <span className="hidden sm:inline">{isEn ? 'Selected Month' : 'নির্বাচিত মাস'}</span>
            </button>
            <button
              type="button"
              onClick={() => applyPreset('last_15')}
              className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 truncate"
            >
              <span className="sm:hidden">{isEn ? '15 Days' : '১৫ দিন'}</span>
              <span className="hidden sm:inline">{isEn ? 'Last 15 Days' : 'গত ১৫ দিন'}</span>
            </button>
            <button
              type="button"
              onClick={() => applyPreset('salary_cycle')}
              className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 truncate"
            >
              <span className="sm:hidden">{isEn ? '26–25' : '২৬–২৫'}</span>
              <span className="hidden sm:inline">{isEn ? 'Salary Cycle (26–25)' : 'বেতন সাইকেল (২৬–২৫)'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 no-print">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={fetchAttendanceLog}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0"
          >
            {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !logData && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="h-16 rounded-lg bg-slate-100 animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2">
            {Array.from({length: 9}).map((_, idx) => (
              <div key={idx} className="h-14 rounded-lg bg-slate-100 animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-lg bg-slate-100 animate-pulse" />
        </div>
      )}

      {/* Printable Job Card Container */}
      {logData && activeEmployee && (
        <div
          className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4 print-container ${
            isModal ? 'border-slate-200' : ''
          }`}
        >
          {/* Official Print + Job Card Header */}
          <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              {settings.factoryLogo ? (
                <img
                  src={settings.factoryLogo}
                  alt={settings.factoryName}
                  className="h-11 w-11 rounded-lg object-contain border border-slate-200 shrink-0"
                />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 font-bold text-teal-800 text-sm shrink-0">
                  GP
                </div>
              )}
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                  {settings.factoryName}
                </h3>
                <p className="text-xs text-slate-500">{settings.factoryAddress}</p>
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                {isEn ? 'ATTENDANCE JOB CARD' : 'শ্রমিক হাজিরা জব কার্ড · ATTENDANCE JOB CARD'}
              </div>
              <div className="mt-0.5 text-xs font-semibold text-slate-800">
                {isEn ? 'Period:' : 'সময়কাল:'} {periodLabel}
              </div>
              <div className="font-mono-num text-[11px] text-slate-500">
                {isEn
                  ? `${logData.startDate} to ${logData.endDate} · Total ${logData.totalDays} days`
                  : `${logData.startDate} থেকে ${logData.endDate} · মোট ${logData.totalDays} দিন`}
              </div>
            </div>
          </div>

          {/* Worker Identity Strip (Typographic separators, zero pill clutter) */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 min-w-0">
              {activeEmployee.photo ? (
                <img
                  src={activeEmployee.photo}
                  alt={activeEmployee.name}
                  className="h-12 w-12 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 font-bold text-teal-800 text-base shrink-0">
                  {activeEmployee.name.trim().charAt(0) || (isEn ? 'E' : 'শ')}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <ClickableWorkerTrigger
                    employeeId={activeEmployee.employeeId}
                    label={activeEmployee.name}
                    variant="name"
                    onOpenProfile={onOpenEmployeeProfile}
                    language={settings.language}
                    className="text-sm sm:text-base font-bold text-slate-900"
                  />
                  <ClickableWorkerTrigger
                    employeeId={activeEmployee.employeeId}
                    label={activeEmployee.employeeId}
                    variant="id"
                    onOpenProfile={onOpenEmployeeProfile}
                    language={settings.language}
                    className="text-xs font-semibold text-teal-800"
                  />
                  {activeEmployee.punchCardId && (
                    <span className="font-mono-num text-xs text-slate-600">
                      · {isEn ? 'Punch Card:' : 'পাঞ্চ কার্ড:'} {activeEmployee.punchCardId}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-slate-600">
                  {activeEmployee.designation} · {activeEmployee.department}
                  {activeEmployee.section ? ` · ${activeEmployee.section}` : ''}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 sm:text-right shrink-0">
              <div>
                <span className="text-slate-400">{isEn ? 'Joined: ' : 'যোগদান: '}</span>
                <span className="font-mono-num font-medium text-slate-800">
                  {activeEmployee.joiningDate || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">{isEn ? 'Mobile: ' : 'মোবাইল: '}</span>
                <span className="font-mono-num font-medium text-slate-800">
                  {activeEmployee.mobile || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">{isEn ? 'Status: ' : 'অবস্থা: '}</span>
                <span
                  className={`font-semibold ${
                    activeEmployee.status === 'Active' ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {isEn
                    ? activeEmployee.status === 'Active'
                      ? 'Active'
                      : 'Inactive'
                    : activeEmployee.status === 'Active'
                      ? 'সক্রিয়'
                      : 'নিষ্ক্রিয়'}
                </span>
              </div>
            </div>
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Present (P)' : 'উপস্থিত (P)'}
              </div>
              <div className="font-mono-num text-base font-bold text-emerald-700 mt-0.5">
                {logData.summary.presentDays}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'd' : 'দিন'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Absent (A)' : 'অনুপস্থিত (A)'}
              </div>
              <div className="font-mono-num text-base font-bold text-rose-700 mt-0.5">
                {logData.summary.absentDays}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'd' : 'দিন'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)'}
              </div>
              <div className="font-mono-num text-base font-bold text-amber-700 mt-0.5">
                {logData.summary.halfDays}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'd' : 'দিন'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Leave/Off (W/L/G)' : 'সাপ্তাহিক/ছুটি (W/L/G)'}
              </div>
              <div className="font-mono-num text-base font-bold text-sky-700 mt-0.5">
                {logData.summary.weeklyHolidayDays +
                  logData.summary.paidLeaveDays +
                  logData.summary.publicHolidayDays}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  (W:{logData.summary.weeklyHolidayDays} L:{logData.summary.paidLeaveDays} G:{logData.summary.publicHolidayDays})
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
              <div className="text-[11px] font-medium text-amber-800">
                {isEn ? 'Late' : 'বিলম্ব (Late)'}
              </div>
              <div className="font-mono-num text-base font-bold text-amber-800 mt-0.5">
                {logData.summary.lateDays}{' '}
                <span className="text-[11px] font-normal text-amber-700">
                  {isEn ? 'd' : 'দিন'} ({logData.summary.totalLateMinutes} {isEn ? 'm' : 'মি.'})
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Night Duty' : 'নাইট ডিউটি'}
              </div>
              <div className="font-mono-num text-base font-bold text-indigo-800 mt-0.5">
                {formatHours(logData.summary.nightShiftDays)}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'd' : 'দিন'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Regular OT' : 'সাধারণ OT'}
              </div>
              <div className="font-mono-num text-base font-bold text-slate-900 mt-0.5">
                {formatHours(logData.summary.regularOtHours)}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'h' : 'ঘ.'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                {isEn ? 'Holiday OT' : 'ছুটির OT'}
              </div>
              <div className="font-mono-num text-base font-bold text-slate-900 mt-0.5">
                {formatHours(logData.summary.holidayOtHours)}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'h' : 'ঘ.'}</span>
              </div>
            </div>

            <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2">
              <div className="text-[11px] font-semibold text-teal-800">
                {isEn ? 'Total Overtime' : 'মোট ওভারটাইম'}
              </div>
              <div className="font-mono-num text-base font-bold text-teal-900 mt-0.5">
                {formatHours(logData.summary.totalOtHours)}{' '}
                <span className="text-xs font-normal text-teal-700">{isEn ? 'h' : 'ঘ.'}</span>
              </div>
            </div>
          </div>

          {/* Daily Table */}
          {filteredRows.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
              {isEn
                ? 'No attendance records match the selected filters.'
                : 'নির্বাচিত ফিল্টার অনুযায়ী কোনো দিনের তথ্য পাওয়া যায়নি।'}
            </div>
          ) : (
            <>
              <div ref={tableScrollRef} className="hidden md:block print:block overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[360px] print:max-h-none print:overflow-visible rounded-lg border border-slate-200">
                <table className="w-full border-separate border-spacing-0 text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap md:sticky md:left-0 md:border-r md:border-r-slate-200 lg:sticky lg:top-0 z-30">
                      {isEn ? 'Date' : 'তারিখ'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      {isEn ? 'Day' : 'বার'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      {isEn ? 'Status' : 'স্ট্যাটাস'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      {isEn ? 'Assigned Shift & Time' : 'নির্ধারিত শিফট ও সময়'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      {isEn ? 'IN Time' : 'ইন টাইম'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap">
                      {isEn ? 'OUT Time' : 'আউট টাইম'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      {isEn ? 'Late' : 'বিলম্ব (Late)'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      {isEn ? 'Regular OT' : 'সাধারণ OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      {isEn ? 'Holiday OT' : 'ছুটির OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      {isEn ? 'Total OT' : 'মোট OT'}
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_td]:border-b [&_td]:border-b-slate-100 [&_tr:last-child_td]:border-b-0">
                  {listPagination.pagedItems.map((row) => {
                    const stInfo = ATTENDANCE_STATUS_INFO[row.status];
                    const shiftStyle =
                      row.shiftColorKey && SHIFT_COLOR_STYLES[row.shiftColorKey]
                        ? SHIFT_COLOR_STYLES[row.shiftColorKey].cellClass
                        : 'bg-slate-50 border-slate-200 text-slate-600';

                    const isHolidayRow =
                      row.status === 'W' || row.status === 'G' || row.status === 'L';
                    const rowBg =
                      row.status === 'A'
                        ? 'bg-rose-50'
                        : isHolidayRow
                          ? 'bg-slate-50'
                          : 'bg-white';

                    return (
                      <tr
                        key={row.date}
                        className={`group ${rowBg} hover:bg-slate-50`}
                      >
                        <td className={`font-mono-num px-3 py-2 font-medium text-slate-900 whitespace-nowrap md:sticky md:left-0 md:border-r md:border-r-slate-200 z-10 ${rowBg} group-hover:bg-slate-50`}>
                          {formatReadableDate(row.date, settings.language)}
                          <span className="ml-1.5 text-[11px] text-slate-400">({row.date})</span>
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                          {isEn ? row.weekdayEn : row.weekdayBn}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${stInfo.badgeBg}`}
                          >
                            <span className="font-mono-num font-bold">{row.status}</span>
                            <span>·</span>
                            <span>{isEn ? stInfo.shortEn : stInfo.shortBn}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.isWeeklyOff ? (
                              <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                                {isEn ? 'OFF · Weekly Holiday' : 'OFF · সাপ্তাহিক ছুটি'}
                              </span>
                            ) : row.shiftCode ? (
                              <>
                                <span
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${shiftStyle}`}
                                >
                                  {row.isNightShift && <Moon className="h-3 w-3 shrink-0" />}
                                  <span className="font-mono-num">[{row.shiftCode}]</span>
                                  <span>{row.shiftName}</span>
                                </span>
                                {row.shiftTimeLabel && (
                                  <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap">
                                    {row.shiftTimeLabel}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}
                              </span>
                            )}
                            {row.isRosterOverride && (
                              <span className="text-[11px] font-medium text-teal-700">
                                · {isEn ? 'Roster' : 'রোস্টার'}
                                {row.rosterNote ? `: ${row.rosterNote}` : ''}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="font-mono-num px-3 py-2 text-slate-800 whitespace-nowrap">
                          {formatTimeDisplay12h(row.inTime)}
                        </td>
                        <td className="font-mono-num px-3 py-2 text-slate-800 whitespace-nowrap">
                          {formatTimeDisplay12h(row.outTime)}
                        </td>
                        <td className="font-mono-num px-3 py-2 text-right whitespace-nowrap">
                          {row.lateMinutes > 0 ? (
                            <span className="inline-flex items-center justify-end gap-1 font-semibold text-amber-800">
                              <AlertCircle className="h-3 w-3 shrink-0 text-amber-600" />
                              {formatLateMinutes(row.lateMinutes, settings.language)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-2 text-right text-slate-700 whitespace-nowrap">
                          {row.regularOtHours > 0
                            ? `${formatHours(row.regularOtHours)} ${isEn ? 'h' : 'ঘ.'}`
                            : '—'}
                        </td>
                        <td className="font-mono-num px-3 py-2 text-right text-slate-700 whitespace-nowrap">
                          {row.holidayOtHours > 0
                            ? `${formatHours(row.holidayOtHours)} ${isEn ? 'h' : 'ঘ.'}`
                            : '—'}
                        </td>
                        <td className="font-mono-num px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                          {row.totalOtHours > 0
                            ? `${formatHours(row.totalOtHours)} ${isEn ? 'h' : 'ঘ.'}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                    <td colSpan={6} className="px-3 py-2.5">
                      {isEn
                        ? `Total (${filteredRows.length} days shown · Effective Present: `
                        : `সর্বমোট (${filteredRows.length} দিন প্রদর্শিত · কার্যকর উপস্থিতি: `}
                      <span className="font-mono-num text-teal-800">
                        {formatHours(logData.summary.effectivePresentDays)} {isEn ? 'days' : 'দিন'}
                      </span>
                      )
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-amber-800 whitespace-nowrap">
                      {filteredTotals.lateDays > 0
                        ? isEn
                          ? `${filteredTotals.lateDays} d · ${filteredTotals.totalLateMinutes} m`
                          : `${filteredTotals.lateDays} দিন · ${filteredTotals.totalLateMinutes} মি.`
                        : '—'}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                      {formatHours(filteredTotals.regularOt)} {isEn ? 'h' : 'ঘ.'}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                      {formatHours(filteredTotals.holidayOt)} {isEn ? 'h' : 'ঘ.'}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-teal-800 whitespace-nowrap">
                      {formatHours(filteredTotals.totalOt)} {isEn ? 'h' : 'ঘ.'}
                    </td>
                  </tr>
                </tfoot>
                </table>
              </div>

              {/* Mobile daily attendance cards */}
              <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white md:hidden print:hidden">
                {listPagination.pagedItems.map((row) => {
                  const stInfo = ATTENDANCE_STATUS_INFO[row.status];
                  return (
                    <div
                      key={`ma-${row.date}`}
                      className={`p-3 space-y-1.5 ${
                        row.status === 'A'
                          ? 'bg-rose-50/50'
                          : row.status === 'W' || row.status === 'G' || row.status === 'L'
                            ? 'bg-slate-50/70'
                            : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono-num text-xs font-semibold text-slate-900">
                            {formatReadableDate(row.date, settings.language)}
                          </span>
                          <span className="ml-1.5 text-[11px] text-slate-500">
                            {isEn ? row.weekdayEn : row.weekdayBn}
                          </span>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${stInfo.badgeBg}`}
                        >
                          <span className="font-mono-num font-bold">{row.status}</span>
                          <span>·</span>
                          <span>{isEn ? stInfo.shortEn : stInfo.shortBn}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                        <span className="font-mono-num">
                          {isEn ? 'IN:' : 'ইন:'} <strong>{formatTimeDisplay12h(row.inTime)}</strong>
                          {' · '}
                          {isEn ? 'OUT:' : 'আউট:'} <strong>{formatTimeDisplay12h(row.outTime)}</strong>
                        </span>
                        {row.lateMinutes > 0 && (
                          <span className="font-mono-num font-semibold text-amber-800">
                            {formatLateMinutes(row.lateMinutes, settings.language)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span>
                          {row.isWeeklyOff
                            ? isEn ? 'Weekly Holiday' : 'সাপ্তাহিক ছুটি'
                            : row.shiftCode
                              ? `[${row.shiftCode}] ${row.shiftName}`
                              : isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}
                        </span>
                        {row.totalOtHours > 0 && (
                          <span className="font-mono-num font-semibold text-teal-800">
                            OT: {formatHours(row.totalOtHours)} {isEn ? 'h' : 'ঘ.'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {filteredRows.length > 0 && (
            <TablePagination
              page={listPagination.page}
              pageSize={listPagination.pageSize}
              totalItems={listPagination.totalItems}
              totalPages={listPagination.totalPages}
              startIndex={listPagination.startIndex}
              endIndex={listPagination.endIndex}
              onPageChange={listPagination.setPage}
              onPageSizeChange={listPagination.setPageSize}
              isEn={isEn}
            />
          )}

          {/* Print Signature Footer */}
          <div className="hidden print:grid grid-cols-3 gap-8 pt-10 text-xs text-slate-700 print-avoid-break">
            <div className="text-center">
              <div className="mx-auto w-44 border-t border-slate-400 pt-1.5 font-medium">
                {isEn ? 'Employee Signature' : 'শ্রমিকের স্বাক্ষর'}
              </div>
            </div>
            <div className="text-center">
              <div className="mx-auto w-44 border-t border-slate-400 pt-1.5 font-medium">
                {isEn ? 'Timekeeper / Supervisor' : 'টাইম-কিপার / সুপারভাইজার'}
              </div>
            </div>
            <div className="text-center">
              <div className="mx-auto w-48 border-t border-slate-400 pt-1.5 font-medium">
                {isEn ? 'HR & Compliance Manager' : 'এইচআর ও কমপ্লায়েন্স ম্যানেজার'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
