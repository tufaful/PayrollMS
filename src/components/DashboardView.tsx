import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Gift,
  Lock,
  Moon,
  Receipt,
  Search,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import {
  ATTENDANCE_STATUS_INFO,
  BENGALI_MONTHS,
  BENGALI_WEEKDAYS,
  ENGLISH_MONTHS,
  ENGLISH_WEEKDAYS,
  formatBDT,
  formatHours,
  formatMonthLabel,
  formatShiftTime12h,
  formatTimeDisplay12h,
} from '../shared/formatters';
import {
  getDaysInMonth,
  getMonthCalendarStats,
  resolveEmployeeDayRoster,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  hasModulePermission,
  type AuthUser,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
  type UserRole,
} from '../shared/payrollEngine';
import {canAccessNavTab, resolveEffectivePermissions} from '../utils/authClient';

export type NavTab =
  | 'dashboard'
  | 'employees'
  | 'attendance'
  | 'roster'
  | 'leaves'
  | 'ot'
  | 'bonus'
  | 'loans'
  | 'adjustments'
  | 'pf-tax'
  | 'disbursement'
  | 'salary-sheet'
  | 'salary-slip'
  | 'increments'
  | 'settlements'
  | 'reports'
  | 'settings'
  | 'backup';

type DashboardMode = 'daily' | 'monthly';
type BreakdownTab = 'department' | 'shift';
type AlertTab = 'absent' | 'late';

interface DashboardViewProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  salaryRows: CalculatedSalaryRow[];
  userRole?: UserRole;
  currentUser?: AuthUser | null;
  onNavigate: (tab: NavTab) => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

interface DailyWorkerSnapshot {
  employee: Employee;
  status: AttendanceStatus;
  hasRecord: boolean;
  isPendingFuture: boolean;
  isWeeklyOff: boolean;
  shiftId: number | null;
  shiftCode: string;
  shiftName: string;
  shiftWindow: string;
  isNightShift: boolean;
  inTime: string;
  outTime: string;
  lateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
}

function getLocalTodayParts() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {year, month, day, ymd};
}

function computeSmartDefaultDay(params: {
  year: number;
  month: number;
  attendance: AttendanceRecord[];
  activeEmployeeIds: Set<string>;
}): number {
  const {year, month, attendance, activeEmployeeIds} = params;
  const totalDays = getDaysInMonth(year, month);
  const today = getLocalTodayParts();

  if (year === today.year && month === today.month) {
    return Math.min(Math.max(1, today.day), totalDays);
  }

  let latestRecordedDay = 0;
  for (const rec of attendance) {
    if (
      rec.day >= 1 &&
      rec.day <= totalDays &&
      (activeEmployeeIds.size === 0 || activeEmployeeIds.has(rec.employeeId))
    ) {
      if (rec.day > latestRecordedDay) {
        latestRecordedDay = rec.day;
      }
    }
  }

  if (latestRecordedDay > 0) {
    return latestRecordedDay;
  }

  if (year < today.year || (year === today.year && month < today.month)) {
    return totalDays;
  }

  return 1;
}

function formatFullDateLabel(year: number, month: number, day: number, isEn: boolean): {
  weekday: string;
  dateText: string;
} {
  const dow = new Date(year, month - 1, day).getDay();
  if (isEn) {
    return {
      weekday: ENGLISH_WEEKDAYS[dow],
      dateText: `${ENGLISH_MONTHS[month - 1]} ${day}, ${year}`,
    };
  }
  return {
    weekday: BENGALI_WEEKDAYS[dow],
    dateText: `${day} ${BENGALI_MONTHS[month - 1]}, ${year}`,
  };
}

export default function DashboardView({
  settings,
  employees,
  monthConfig,
  attendance,
  shifts,
  rosterEntries,
  salaryRows,
  userRole = 'admin',
  currentUser = null,
  onNavigate,
  onOpenEmployeeProfile,
}: DashboardViewProps) {
  const isEn = settings.language === 'en';
  const effectiveUser = currentUser || userRole;
  const effectivePerms = resolveEffectivePermissions(effectiveUser);
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>(() =>
    !hasModulePermission(effectivePerms, 'attendance', 'view') &&
    hasModulePermission(effectivePerms, 'payroll', 'view')
      ? 'monthly'
      : 'daily'
  );
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('department');
  const [alertTab, setAlertTab] = useState<AlertTab>('absent');
  const [alertSearch, setAlertSearch] = useState('');

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active'),
    [employees]
  );
  const inactiveCount = employees.length - activeEmployees.length;

  const activeEmployeeIds = useMemo(
    () => new Set(activeEmployees.map((e) => e.employeeId)),
    [activeEmployees]
  );

  const calStats = useMemo(
    () =>
      getMonthCalendarStats(
        monthConfig.year,
        monthConfig.month,
        monthConfig.weeklyHolidays,
        monthConfig.payableDaysMode,
        monthConfig.customPayableDays
      ),
    [
      monthConfig.year,
      monthConfig.month,
      monthConfig.weeklyHolidays,
      monthConfig.payableDaysMode,
      monthConfig.customPayableDays,
    ]
  );

  const smartDefaultDay = useMemo(
    () =>
      computeSmartDefaultDay({
        year: monthConfig.year,
        month: monthConfig.month,
        attendance,
        activeEmployeeIds,
      }),
    [monthConfig.year, monthConfig.month, attendance, activeEmployeeIds]
  );

  const [selectedDay, setSelectedDay] = useState<number>(smartDefaultDay);
  const userPickedMonthRef = useRef<{monthKey: string; manual: boolean}>({
    monthKey: monthConfig.monthKey,
    manual: false,
  });

  useEffect(() => {
    if (userPickedMonthRef.current.monthKey !== monthConfig.monthKey) {
      userPickedMonthRef.current = {monthKey: monthConfig.monthKey, manual: false};
      setSelectedDay(smartDefaultDay);
      setAlertSearch('');
    } else if (!userPickedMonthRef.current.manual) {
      setSelectedDay(smartDefaultDay);
    } else if (selectedDay > calStats.totalCalendarDays) {
      setSelectedDay(calStats.totalCalendarDays);
    }
  }, [monthConfig.monthKey, smartDefaultDay, calStats.totalCalendarDays, selectedDay]);

  const today = getLocalTodayParts();
  const isTodayInSelectedMonth =
    monthConfig.year === today.year && monthConfig.month === today.month;

  const clampedDay = Math.min(Math.max(1, selectedDay), calStats.totalCalendarDays);
  const selectedYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    clampedDay
  ).padStart(2, '0')}`;
  const monthStartYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-01`;
  const monthEndYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    calStats.totalCalendarDays
  ).padStart(2, '0')}`;

  const handleSelectDay = (day: number) => {
    const next = Math.min(Math.max(1, day), calStats.totalCalendarDays);
    userPickedMonthRef.current = {monthKey: monthConfig.monthKey, manual: true};
    setSelectedDay(next);
  };

  const handleDateInputChange = (ymd: string) => {
    if (!ymd) return;
    const parts = ymd.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return;
    const [y, m, d] = parts;
    if (y === monthConfig.year && m === monthConfig.month) {
      handleSelectDay(d);
    }
  };

  // Lookup maps for daily calculations
  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    for (const s of shifts) map.set(s.id, s);
    return map;
  }, [shifts]);

  const dayAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of attendance) {
      if (rec.day === clampedDay) {
        map.set(rec.employeeId, rec);
      }
    }
    return map;
  }, [attendance, clampedDay]);

  const dayRosterMap = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const entry of rosterEntries) {
      if (entry.day === clampedDay) {
        map.set(entry.employeeId, entry);
      }
    }
    return map;
  }, [rosterEntries, clampedDay]);

  const isFutureDate = selectedYmd > today.ymd;
  const selectedDow = new Date(monthConfig.year, monthConfig.month - 1, clampedDay).getDay();
  const isMonthWeeklyHoliday = monthConfig.weeklyHolidays.includes(selectedDow);

  const dailySnapshots = useMemo<DailyWorkerSnapshot[]>(() => {
    return activeEmployees.map((emp) => {
      const existing = dayAttendanceMap.get(emp.employeeId);
      const resolved = resolveEmployeeDayRoster({
        year: monthConfig.year,
        month: monthConfig.month,
        day: clampedDay,
        employee: emp,
        monthWeeklyHolidays: monthConfig.weeklyHolidays,
        rosterEntry: dayRosterMap.get(emp.employeeId),
        shiftById,
      });

      const hasRecord = Boolean(existing);
      const isPendingFuture = isFutureDate && !hasRecord && !resolved.isWeeklyOff;
      const status: AttendanceStatus = existing
        ? existing.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';

      const lateMinutes =
        existing && (status === 'P' || status === 'H')
          ? Math.max(0, Math.round(Number(existing.lateMinutes) || 0))
          : 0;
      const regularOtHours = existing ? round2(Number(existing.regularOtHours) || 0) : 0;
      const holidayOtHours = existing ? round2(Number(existing.holidayOtHours) || 0) : 0;
      const totalOtHours = round2(regularOtHours + holidayOtHours);

      const shiftWindow = resolved.shift
        ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
        : '';

      return {
        employee: emp,
        status,
        hasRecord,
        isPendingFuture,
        isWeeklyOff: resolved.isWeeklyOff,
        shiftId: resolved.shift?.id ?? null,
        shiftCode: resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '',
        shiftName: resolved.isWeeklyOff
          ? isEn
            ? 'Weekly Off'
            : 'সাপ্তাহিক ছুটি'
          : resolved.shift?.name || (isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'),
        shiftWindow,
        isNightShift: !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift),
        inTime: status === 'A' ? '' : existing?.inTime || '',
        outTime: status === 'A' ? '' : existing?.outTime || '',
        lateMinutes,
        regularOtHours,
        holidayOtHours,
        totalOtHours,
      };
    });
  }, [
    activeEmployees,
    dayAttendanceMap,
    dayRosterMap,
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    clampedDay,
    shiftById,
    isFutureDate,
    isEn,
  ]);

  const dailySummary = useMemo(() => {
    let recordedCount = 0;
    let pendingFutureCount = 0;
    let presentCount = 0;
    let onTimePresentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let leaveCount = 0;
    let weeklyOffCount = 0;
    let publicHolidayCount = 0;
    let lateCount = 0;
    let maxLateMinutes = 0;
    let totalLateMinutes = 0;
    let regularOtHours = 0;
    let holidayOtHours = 0;
    let totalOtHours = 0;
    let otWorkerCount = 0;
    let nightDutyCount = 0;

    const lateList: DailyWorkerSnapshot[] = [];
    const absentAndLeaveList: DailyWorkerSnapshot[] = [];

    const deptAgg = new Map<
      string,
      {
        department: string;
        total: number;
        scheduled: number;
        present: number;
        halfDay: number;
        absent: number;
        leave: number;
        late: number;
        otHours: number;
        pendingFuture: number;
      }
    >();

    const shiftAgg = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        window: string;
        isNightShift: boolean;
        isWeeklyOff: boolean;
        scheduled: number;
        present: number;
        halfDay: number;
        absent: number;
        leave: number;
        late: number;
        otHours: number;
        pendingFuture: number;
      }
    >();

    for (const snap of dailySnapshots) {
      if (snap.hasRecord) recordedCount += 1;

      const deptName = snap.employee.department.trim() || (isEn ? 'General' : 'সাধারণ');
      const dEntry = deptAgg.get(deptName) ?? {
        department: deptName,
        total: 0,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      dEntry.total += 1;

      const shiftKey = snap.isWeeklyOff
        ? 'OFF'
        : snap.shiftId != null
          ? `SHIFT_${snap.shiftId}`
          : 'UNASSIGNED';
      const sEntry = shiftAgg.get(shiftKey) ?? {
        key: shiftKey,
        code: snap.shiftCode,
        name: snap.shiftName,
        window: snap.shiftWindow,
        isNightShift: snap.isNightShift,
        isWeeklyOff: snap.isWeeklyOff,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      sEntry.scheduled += 1;

      if (snap.isPendingFuture) {
        pendingFutureCount += 1;
        dEntry.pendingFuture += 1;
        sEntry.pendingFuture += 1;
      } else {
        const isScheduledWork = snap.status !== 'W' && snap.status !== 'G';
        if (isScheduledWork) {
          dEntry.scheduled += 1;
        }

        if (snap.status === 'P') {
          presentCount += 1;
          dEntry.present += 1;
          sEntry.present += 1;
          if (snap.lateMinutes === 0) onTimePresentCount += 1;
        } else if (snap.status === 'H') {
          halfDayCount += 1;
          dEntry.halfDay += 1;
          sEntry.halfDay += 1;
        } else if (snap.status === 'A') {
          absentCount += 1;
          dEntry.absent += 1;
          sEntry.absent += 1;
          absentAndLeaveList.push(snap);
        } else if (snap.status === 'L') {
          leaveCount += 1;
          dEntry.leave += 1;
          sEntry.leave += 1;
          absentAndLeaveList.push(snap);
        } else if (snap.status === 'W') {
          weeklyOffCount += 1;
        } else if (snap.status === 'G') {
          publicHolidayCount += 1;
        }

        if (snap.lateMinutes > 0) {
          lateCount += 1;
          totalLateMinutes += snap.lateMinutes;
          if (snap.lateMinutes > maxLateMinutes) maxLateMinutes = snap.lateMinutes;
          dEntry.late += 1;
          sEntry.late += 1;
          lateList.push(snap);
        }

        if (snap.totalOtHours > 0) {
          otWorkerCount += 1;
          regularOtHours = round2(regularOtHours + snap.regularOtHours);
          holidayOtHours = round2(holidayOtHours + snap.holidayOtHours);
          totalOtHours = round2(totalOtHours + snap.totalOtHours);
          dEntry.otHours = round2(dEntry.otHours + snap.totalOtHours);
          sEntry.otHours = round2(sEntry.otHours + snap.totalOtHours);
        }

        if (snap.isNightShift && (snap.status === 'P' || snap.status === 'H')) {
          nightDutyCount += 1;
        }
      }

      deptAgg.set(deptName, dEntry);
      shiftAgg.set(shiftKey, sEntry);
    }

    lateList.sort((a, b) => b.lateMinutes - a.lateMinutes || a.employee.employeeId.localeCompare(b.employee.employeeId));
    absentAndLeaveList.sort((a, b) => {
      const rank = (st: AttendanceStatus) => (st === 'A' ? 0 : st === 'L' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      return rDiff !== 0 ? rDiff : a.employee.employeeId.localeCompare(b.employee.employeeId);
    });

    const scheduledWorkCount =
      presentCount + halfDayCount + absentCount + leaveCount;
    const effectivePresent = presentCount + halfDayCount * 0.5;
    const attendanceRate =
      scheduledWorkCount > 0 ? round2((effectivePresent / scheduledWorkCount) * 100) : 0;
    const attendedCount = presentCount + halfDayCount;
    const onTimeRate =
      attendedCount > 0
        ? round2(((attendedCount - lateCount) / attendedCount) * 100)
        : 100;
    const avgLateMinutes = lateCount > 0 ? Math.round(totalLateMinutes / lateCount) : 0;

    const deptBreakdown = Array.from(deptAgg.values()).sort(
      (a, b) => b.scheduled - a.scheduled || b.total - a.total
    );

    const shiftBreakdown = Array.from(shiftAgg.values()).sort((a, b) => {
      if (a.isWeeklyOff !== b.isWeeklyOff) return a.isWeeklyOff ? 1 : -1;
      if (a.key === 'UNASSIGNED' && b.key !== 'UNASSIGNED') return 1;
      if (b.key === 'UNASSIGNED' && a.key !== 'UNASSIGNED') return -1;
      return b.scheduled - a.scheduled;
    });

    return {
      totalActive: dailySnapshots.length,
      recordedCount,
      pendingFutureCount,
      scheduledWorkCount,
      presentCount,
      onTimePresentCount,
      halfDayCount,
      absentCount,
      leaveCount,
      weeklyOffCount,
      publicHolidayCount,
      attendanceRate,
      lateCount,
      onTimeRate,
      avgLateMinutes,
      maxLateMinutes,
      regularOtHours,
      holidayOtHours,
      totalOtHours,
      otWorkerCount,
      nightDutyCount,
      lateList,
      absentAndLeaveList,
      deptBreakdown,
      shiftBreakdown,
    };
  }, [dailySnapshots, isEn]);

  const filteredAlerts = useMemo(() => {
    const source = alertTab === 'absent' ? dailySummary.absentAndLeaveList : dailySummary.lateList;
    const q = alertSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (item) =>
        item.employee.name.toLowerCase().includes(q) ||
        item.employee.employeeId.toLowerCase().includes(q) ||
        item.employee.department.toLowerCase().includes(q) ||
        item.shiftName.toLowerCase().includes(q)
    );
  }, [alertTab, alertSearch, dailySummary.absentAndLeaveList, dailySummary.lateList]);

  // Monthly Payroll Calculations (for Monthly mode)
  const totalGrossSalary = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.grossSalary, 0)),
    [salaryRows]
  );
  const totalPresentDays = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.effectivePresentDays, 0)),
    [salaryRows]
  );
  const totalAbsentDays = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.effectiveAbsentDays, 0)),
    [salaryRows]
  );
  const workersWithPresence = useMemo(
    () => salaryRows.filter((r) => r.presentDays > 0 || r.halfDays > 0).length,
    [salaryRows]
  );
  const workersWithAbsences = useMemo(
    () => salaryRows.filter((r) => r.absentDays > 0 || r.halfDays > 0).length,
    [salaryRows]
  );
  const monthlyOtHours = useMemo(
    () =>
      round2(
        salaryRows.reduce((s, r) => s + r.totalRegularOtHours + r.totalHolidayOtHours, 0)
      ),
    [salaryRows]
  );
  const monthlyRegularOtHours = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.totalRegularOtHours, 0)),
    [salaryRows]
  );
  const monthlyHolidayOtHours = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.totalHolidayOtHours, 0)),
    [salaryRows]
  );
  const totalOtAmount = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.totalOtAmount, 0)),
    [salaryRows]
  );
  const totalBonus = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.totalBonus, 0)),
    [salaryRows]
  );
  const totalDeduction = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.totalDeduction, 0)),
    [salaryRows]
  );
  const totalNetPayable = useMemo(
    () => round2(salaryRows.reduce((s, r) => s + r.netSalary, 0)),
    [salaryRows]
  );

  const monthlyDeptRows = useMemo(() => {
    const deptMap = new Map<
      string,
      {
        department: string;
        count: number;
        gross: number;
        otHours: number;
        otAmount: number;
        bonus: number;
        deduction: number;
        net: number;
      }
    >();

    for (const row of salaryRows) {
      const dept = row.employee.department;
      const prev = deptMap.get(dept) ?? {
        department: dept,
        count: 0,
        gross: 0,
        otHours: 0,
        otAmount: 0,
        bonus: 0,
        deduction: 0,
        net: 0,
      };
      prev.count += 1;
      prev.gross = round2(prev.gross + row.grossSalary);
      prev.otHours = round2(prev.otHours + row.totalRegularOtHours + row.totalHolidayOtHours);
      prev.otAmount = round2(prev.otAmount + row.totalOtAmount);
      prev.bonus = round2(prev.bonus + row.totalBonus);
      prev.deduction = round2(prev.deduction + row.totalDeduction);
      prev.net = round2(prev.net + row.netSalary);
      deptMap.set(dept, prev);
    }

    return Array.from(deptMap.values()).sort((a, b) => b.net - a.net);
  }, [salaryRows]);

  const dateLabel = formatFullDateLabel(monthConfig.year, monthConfig.month, clampedDay, isEn);

  const dayTypeLabel = useMemo(() => {
    if (isFutureDate && dailySummary.recordedCount === 0) {
      return isEn ? 'Upcoming Schedule' : 'আসন্ন দিন (এখনো রেকর্ড হয়নি)';
    }
    if (dailySummary.publicHolidayCount > 0 && dailySummary.scheduledWorkCount === 0) {
      return isEn ? 'Public Holiday' : 'সরকারি ছুটি';
    }
    if (isMonthWeeklyHoliday && dailySummary.scheduledWorkCount === 0) {
      return isEn ? 'Weekly Holiday' : 'সাপ্তাহিক ছুটি';
    }
    if (dailySummary.recordedCount > 0) {
      return isEn
        ? `${dailySummary.recordedCount}/${dailySummary.totalActive} Recorded`
        : `${dailySummary.recordedCount}/${dailySummary.totalActive} রেকর্ডকৃত`;
    }
    return isEn ? 'Default Schedule (No Punch Override)' : 'ডিফল্ট শিফট সময়সূচি';
  }, [
    isFutureDate,
    dailySummary.recordedCount,
    dailySummary.publicHolidayCount,
    dailySummary.scheduledWorkCount,
    dailySummary.totalActive,
    isMonthWeeklyHoliday,
    isEn,
  ]);

  const distributionSegments = useMemo(() => {
    const total = dailySummary.totalActive;
    if (total === 0) return [];
    const items = [
      {
        key: 'ontime',
        label: isEn ? 'On-Time Present' : 'সময়ে উপস্থিত',
        count: dailySummary.onTimePresentCount,
        barClass: 'bg-emerald-600',
        swatchClass: 'bg-emerald-600',
      },
      {
        key: 'late',
        label: isEn ? 'Late Arrival' : 'বিলম্বে উপস্থিত',
        count: dailySummary.lateCount,
        barClass: 'bg-amber-500',
        swatchClass: 'bg-amber-500',
      },
      {
        key: 'half',
        label: isEn ? 'Half Day' : 'অর্ধদিবস',
        count: dailySummary.halfDayCount,
        barClass: 'bg-amber-300',
        swatchClass: 'bg-amber-300',
      },
      {
        key: 'absent',
        label: isEn ? 'Absent' : 'অনুপস্থিত',
        count: dailySummary.absentCount,
        barClass: 'bg-rose-600',
        swatchClass: 'bg-rose-600',
      },
      {
        key: 'leave',
        label: isEn ? 'Paid Leave' : 'সবেতন ছুটি',
        count: dailySummary.leaveCount,
        barClass: 'bg-sky-600',
        swatchClass: 'bg-sky-600',
      },
      {
        key: 'off',
        label: isEn ? 'Weekly / Public Off' : 'সাপ্তাহিক / সরকারি ছুটি',
        count: dailySummary.weeklyOffCount + dailySummary.publicHolidayCount,
        barClass: 'bg-slate-300',
        swatchClass: 'bg-slate-400',
      },
      {
        key: 'pending',
        label: isEn ? 'Pending (Future)' : 'অপেক্ষমান (আসন্ন)',
        count: dailySummary.pendingFutureCount,
        barClass: 'bg-slate-200',
        swatchClass: 'bg-slate-200',
      },
    ];
    return items
      .filter((item) => item.count > 0)
      .map((item) => ({
        ...item,
        pct: round2((item.count / total) * 100),
      }));
  }, [dailySummary, isEn]);

  return (
    <div className="space-y-6">
      {/* Mode Switcher & Date Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={isEn ? 'Dashboard view mode' : 'ড্যাশবোর্ড মোড'}
          className="grid w-full grid-cols-2 sm:inline-flex sm:w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dashboardMode === 'daily'}
            onClick={() => setDashboardMode('daily')}
            className={`inline-flex min-w-0 min-h-[36px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              dashboardMode === 'daily'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className={`h-3.5 w-3.5 shrink-0 ${dashboardMode === 'daily' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
            <span className="truncate">{isEn ? 'Daily Overview' : 'দৈনিক ড্যাশবোর্ড'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dashboardMode === 'monthly'}
            onClick={() => setDashboardMode('monthly')}
            className={`inline-flex min-w-0 min-h-[36px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              dashboardMode === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wallet className={`h-3.5 w-3.5 shrink-0 ${dashboardMode === 'monthly' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
            <span className="truncate">{isEn ? 'Monthly Payroll' : 'মাসিক সারসংক্ষেপ'}</span>
          </button>
        </div>

        {dashboardMode === 'daily' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => handleSelectDay(clampedDay - 1)}
                disabled={clampedDay <= 1}
                aria-label={isEn ? 'Previous day' : 'আগের দিন'}
                className="inline-flex h-9 w-9 items-center justify-center border-r border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer rounded-l-lg"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                aria-label={isEn ? 'Select day' : 'তারিখ নির্বাচন করুন'}
                min={monthStartYmd}
                max={monthEndYmd}
                value={selectedYmd}
                onChange={(e) => handleDateInputChange(e.target.value)}
                className="font-mono-num h-9 bg-transparent px-3 text-xs font-semibold text-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleSelectDay(clampedDay + 1)}
                disabled={clampedDay >= calStats.totalCalendarDays}
                aria-label={isEn ? 'Next day' : 'পরের দিন'}
                className="inline-flex h-9 w-9 items-center justify-center border-l border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer rounded-r-lg"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {isTodayInSelectedMonth && clampedDay !== today.day && (
              <button
                type="button"
                onClick={() => handleSelectDay(today.day)}
                className="inline-flex h-9 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isEn ? 'Jump to Today' : 'আজকের দিন'}
              </button>
            )}
          </div>
        )}
      </div>

      {dashboardMode === 'daily' ? (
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
                  {isTodayInSelectedMonth && clampedDay === today.day && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-teal-700">
                        {isEn ? 'Today' : 'আজ'}
                      </span>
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
                  {isEn
                    ? `(${dailySummary.otWorkerCount} workers)`
                    : `(${dailySummary.otWorkerCount} জন)`}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all duration-300"
                  style={{
                    width: `${
                      dailySummary.totalActive > 0
                        ? Math.min(
                            100,
                            (dailySummary.otWorkerCount / dailySummary.totalActive) * 100
                          )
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
                      <span className="font-mono-num font-semibold text-slate-900">
                        {seg.count}
                      </span>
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
                    onClick={() => setBreakdownTab('department')}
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
                    onClick={() => setBreakdownTab('shift')}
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
                    onClick={() => setAlertTab('absent')}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      alertTab === 'absent'
                        ? 'bg-white text-rose-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isEn
                      ? `Absent / Leave (${dailySummary.absentAndLeaveList.length})`
                      : `অনুপস্থিত / ছুটি (${dailySummary.absentAndLeaveList.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlertTab('late')}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      alertTab === 'late'
                        ? 'bg-white text-amber-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isEn
                      ? `Late (${dailySummary.lateList.length})`
                      : `বিলম্ব (${dailySummary.lateList.length})`}
                  </button>
                </div>

                {(dailySummary.absentAndLeaveList.length > 5 || dailySummary.lateList.length > 5) && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={alertSearch}
                      onChange={(e) => setAlertSearch(e.target.value)}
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
                        key={item.employee.employeeId}
                        className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <ClickableWorkerTrigger
                              employeeId={item.employee.employeeId}
                              label={item.employee.name}
                              onOpenProfile={onOpenEmployeeProfile}
                              language={settings.language}
                              className="truncate text-sm"
                            />
                            <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                              #{item.employee.employeeId}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            {item.employee.department}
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
                  {isEn
                    ? `Showing ${filteredAlerts.length} workers`
                    : `মোট ${filteredAlerts.length} জন`}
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
      ) : (
        <>
          {/* Monthly Focal Banner */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                  <span>{settings.factoryName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {monthConfig.isLocked
                      ? isEn
                        ? 'Payroll Finalized & Locked'
                        : 'হিসাব চূড়ান্ত ও লক করা (Locked)'
                      : isEn
                        ? 'Active Payroll Month (Editable)'
                        : 'চলমান বেতন মাস (Editable)'}
                  </span>
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)} —{' '}
                  {isEn ? 'Monthly Salary Summary' : 'মাসিক বেতন সারসংক্ষেপ'}
                </h2>
                <p className="text-sm text-slate-600">
                  {isEn ? 'Total Calendar Days: ' : 'মোট ক্যালেন্ডার দিন: '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {calStats.totalCalendarDays}
                  </span>{' '}
                  {isEn ? 'days' : 'দিন'}
                  <span className="mx-2 text-slate-300">|</span>
                  {isEn ? 'Weekly Holidays (Paid): ' : 'সাপ্তাহিক ছুটি (সবেতন): '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {calStats.weeklyHolidayCount}
                  </span>{' '}
                  {isEn ? 'days' : 'দিন'}
                  <span className="mx-2 text-slate-300">|</span>
                  {isEn ? 'Working Days: ' : 'কর্মদিবস: '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {calStats.workingDays}
                  </span>{' '}
                  {isEn ? 'days' : 'দিন'}
                </p>
              </div>

              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end">
                <div className="text-left lg:text-right">
                  <div className="text-xs font-medium text-slate-500">
                    {isEn ? 'Total Net Payable Salary' : 'মোট বেতন প্রদানযোগ্য টাকা (Net Payable)'}
                  </div>
                  <div className="font-mono-num mt-0.5 text-3xl font-bold tracking-tight text-teal-700">
                    {formatBDT(totalNetPayable, settings.currency)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {canAccessNavTab(effectiveUser, 'salary-sheet') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('salary-sheet')}
                      className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      {isEn ? 'View Salary Sheet' : 'বেতন শিট দেখুন'}
                    </button>
                  )}
                  {canAccessNavTab(effectiveUser, 'salary-slip') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('salary-slip')}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Receipt className="h-4 w-4" />
                      {isEn ? 'Salary Slip' : 'স্যালারি স্লিপ'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Monthly KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Total Workers' : 'মোট শ্রমিক সংখ্যা'}</span>
                <Users className="h-4 w-4 text-teal-700" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                {activeEmployees.length} {isEn ? 'workers' : 'জন'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn
                  ? `Active: ${activeEmployees.length} · Inactive: ${inactiveCount} (Total ${employees.length})`
                  : `সক্রিয়: ${activeEmployees.length} · নিষ্ক্রিয়: ${inactiveCount} (মোট ${employees.length})`}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Total Gross Salary' : 'মোট মাসিক বেতন (Gross)'}</span>
                <Wallet className="h-4 w-4 text-slate-600" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                {formatBDT(totalGrossSalary, settings.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn ? 'Includes Basic & All Allowances' : 'মূল বেতন ও সব নির্ধারিত ভাতাসহ'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Present Workers' : 'মোট উপস্থিত শ্রমিক'}</span>
                <UserCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-emerald-700">
                {workersWithPresence} {isEn ? 'workers' : 'জন'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn ? 'Total Present Mandays: ' : 'মোট উপস্থিত শ্রমদিবস: '}
                <span className="font-mono-num font-medium text-slate-700">
                  {formatHours(totalPresentDays)}
                </span>{' '}
                {isEn ? 'days' : 'দিন'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Absent Workers' : 'মোট অনুপস্থিত শ্রমিক'}</span>
                <UserX className="h-4 w-4 text-rose-600" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-rose-700">
                {workersWithAbsences} {isEn ? 'workers' : 'জন'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn ? 'Total Absent Days (incl. half-day): ' : 'মোট অনুপস্থিত দিন (অর্ধদিবসসহ): '}
                <span className="font-mono-num font-medium text-slate-700">
                  {formatHours(totalAbsentDays)}
                </span>{' '}
                {isEn ? 'days' : 'দিন'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Total Overtime Hours' : 'মোট ওভারটাইম ঘণ্টা'}</span>
                <Clock className="h-4 w-4 text-sky-700" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                {formatHours(monthlyOtHours)} {isEn ? 'hrs' : 'ঘণ্টা'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn
                  ? `Regular: ${formatHours(monthlyRegularOtHours)} hrs · Holiday: ${formatHours(monthlyHolidayOtHours)} hrs`
                  : `সাধারণ: ${formatHours(monthlyRegularOtHours)} ঘ. · ছুটির দিন: ${formatHours(monthlyHolidayOtHours)} ঘ.`}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Total Overtime Amount' : 'মোট ওভারটাইম টাকা'}</span>
                <Clock className="h-4 w-4 text-teal-700" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                {formatBDT(totalOtAmount, settings.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn ? 'Combined Regular + Holiday OT' : 'Regular + Holiday OT সম্মিলিত'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Total Bonus & Allowance' : 'মোট বোনাস ও ভাতা'}</span>
                <Gift className="h-4 w-4 text-amber-600" />
              </div>
              <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
                {formatBDT(totalBonus, settings.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {isEn
                  ? 'Attendance, Festival, Production & Night Allowance'
                  : 'হাজিরা, উৎসব, প্রোডাকশন ও নাইট ভাতা'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{isEn ? 'Selected Month & Year' : 'নির্বাচিত মাস ও বছর'}</span>
                <Calendar className="h-4 w-4 text-slate-600" />
              </div>
              <div className="mt-2 text-xl font-bold text-slate-900">
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                {monthConfig.isLocked ? (
                  <>
                    <Lock className="h-3.5 w-3.5 text-amber-600" />
                    <span>
                      {isEn
                        ? `Locked · Deduction: ${formatBDT(totalDeduction, settings.currency)}`
                        : `লক করা · কর্তন: ${formatBDT(totalDeduction, settings.currency)}`}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>
                      {isEn
                        ? `Active · Total Deduction: ${formatBDT(totalDeduction, settings.currency)}`
                        : `সক্রিয় · মোট কর্তন: ${formatBDT(totalDeduction, settings.currency)}`}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Department-wise Summary & Quick Workflow */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <div className="xl:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {isEn ? 'Department-wise Salary Summary' : 'ডিপার্টমেন্ট ভিত্তিক বেতন সারাংশ'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isEn
                      ? 'Monthly expense breakdown by section and department'
                      : 'প্রতিটি সেকশন ও ডিপার্টমেন্টের মাসিক ব্যয়ের হিসাব'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap cursor-pointer"
                >
                  {isEn ? 'Detailed Reports' : 'বিস্তারিত রিপোর্ট'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {monthlyDeptRows.length === 0 ? (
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
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'Workers' : 'শ্রমিক'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'Gross Salary' : 'মোট বেতন'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'OT Hours' : 'OT ঘণ্টা'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'OT Amount' : 'OT টাকা'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'Bonus' : 'বোনাস'}</th>
                        <th className="px-4 py-3 text-right">{isEn ? 'Net Payable' : 'নিট প্রদেয়'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlyDeptRows.map((d) => {
                        const sharePct =
                          totalNetPayable > 0 ? round2((d.net / totalNetPayable) * 100) : 0;
                        return (
                          <tr key={d.department} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-medium text-slate-900">
                              <div>{d.department}</div>
                              <div className="mt-1.5 flex items-center gap-2">
                                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full rounded-full bg-teal-600"
                                    style={{width: `${Math.min(100, sharePct)}%`}}
                                  />
                                </div>
                                <span className="font-mono-num text-[11px] text-slate-400">
                                  {sharePct.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                              {d.count}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                              {formatBDT(d.gross, settings.currency)}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                              {formatHours(d.otHours)}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                              {formatBDT(d.otAmount, settings.currency)}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                              {formatBDT(d.bonus, settings.currency)}
                            </td>
                            <td className="font-mono-num px-4 py-3 text-right font-semibold text-teal-700">
                              {formatBDT(d.net, settings.currency)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Quick Workflow Panel */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {isEn ? 'Quick Payroll Workflow' : 'দ্রুত বেতন প্রক্রিয়াকরণ'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn ? 'Complete monthly payroll step by step' : 'ধাপে ধাপে মাসিক পেরোল সম্পন্ন করুন'}
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {[
                  {
                    title: isEn ? 'Worker Management' : 'শ্রমিক তথ্য হালনাগাদ',
                    desc: isEn
                      ? 'Add new workers or update basic salaries'
                      : 'নতুন শ্রমিক যোগ বা মূল বেতন পরিবর্তন করুন',
                    tab: 'employees' as NavTab,
                  },
                  {
                    title: isEn ? 'Holidays & Policy Settings' : 'মাসিক ছুটি ও নিয়ম সেটিংস',
                    desc: isEn
                      ? 'Configure weekly holidays, OT rates & deduction rules'
                      : 'সেটিংস থেকে সাপ্তাহিক ছুটি, OT হার ও কর্তন নিয়ম ঠিক করুন',
                    tab: 'settings' as NavTab,
                  },
                  {
                    title: isEn ? 'Shifts & Duty Roster' : 'শিফট ও ডিউটি রোস্টার',
                    desc: isEn
                      ? 'Assign monthly duty rosters, night shifts & shift rules'
                      : 'মাসিক ডিউটি রোস্টার, নাইট শিফট ও শিফটের সময়সূচি সাজান',
                    tab: 'roster' as NavTab,
                  },
                  {
                    title: isEn ? 'Daily Attendance Calendar' : 'দৈনিক হাজিরা ক্যালেন্ডার',
                    desc: isEn
                      ? 'Record present, absent, half-day & daily OT'
                      : 'উপস্থিতি, অনুপস্থিতি, হাফ-ডে ও দৈনিক OT দিন',
                    tab: 'attendance' as NavTab,
                  },
                  {
                    title: isEn ? 'Leave Requests & Balances' : 'ছুটি ব্যবস্থাপনা ও ব্যালেন্স',
                    desc: isEn
                      ? 'Approve annual, casual, sick & half-day leave requests'
                      : 'বার্ষিক, নৈমিত্তিক, অসুস্থতা ও হাফ-ডে ছুটি অনুমোদন করুন',
                    tab: 'leaves' as NavTab,
                  },
                  {
                    title: isEn ? 'Advances & Loan EMI Recovery' : 'অগ্রিম বেতন ও লোন কিস্তি',
                    desc: isEn
                      ? 'Disburse advances/loans and post monthly EMI deductions'
                      : 'অগ্রিম বা লোন প্রদান এবং মাসিক কিস্তি সমন্বয় করুন',
                    tab: 'loans' as NavTab,
                  },
                  {
                    title: isEn ? 'Overtime & Bonus Adjustments' : 'ওভারটাইম ও বোনাস সমন্বয়',
                    desc: isEn
                      ? 'Add Regular/Holiday OT and 5 types of bonuses'
                      : 'Regular/Holiday OT ও ৫ ধরনের বোনাস যুক্ত করুন',
                    tab: 'bonus' as NavTab,
                  },
                  {
                    title: isEn ? 'Salary Increments & Promotions' : 'বেতন বৃদ্ধি ও পদোন্নতি',
                    desc: isEn
                      ? 'Schedule or apply salary increments, grades & transfers'
                      : 'ইনক্রিমেন্ট, পদোন্নতি ও গ্রেড পরিবর্তন রেকর্ড করুন',
                    tab: 'increments' as NavTab,
                  },
                  {
                    title: isEn ? 'Recurring Allowances & Arrears' : 'স্থায়ী ভাতা ও বকেয়া বেতন',
                    desc: isEn
                      ? 'Manage ongoing allowances/deductions and backdated arrears'
                      : 'মাসিক স্থায়ী ভাতা/কর্তন এবং বকেয়া বেতন সমন্বয় করুন',
                    tab: 'adjustments' as NavTab,
                  },
                  {
                    title: isEn ? 'Salary Sheet & Payslips' : 'স্যালারি শিট ও পে-স্লিপ',
                    desc: isEn
                      ? 'Print and export in Excel, CSV or PDF'
                      : 'Excel, CSV বা PDF আকারে প্রিন্ট ও এক্সপোর্ট করুন',
                    tab: 'salary-sheet' as NavTab,
                  },
                  {
                    title: isEn ? 'Salary Disbursement (Bank & MFS)' : 'বেতন পরিশোধ ও ব্যাংক তালিকা',
                    desc: isEn
                      ? 'Confirm payouts, generate bank advice & track due balances'
                      : 'বেতন পরিশোধ নিশ্চিত করুন, ব্যাংক অ্যাডভাইস তৈরি ও বকেয়া ট্র্যাক করুন',
                    tab: 'disbursement' as NavTab,
                  },
                  {
                    title: isEn ? 'Provident Fund & Income Tax (TDS)' : 'প্রভিডেন্ট ফান্ড ও আয়কর (TDS)',
                    desc: isEn
                      ? 'Post PF ledger, profit share, TDS challans & tax certificates'
                      : 'PF লেজার, মুনাফা বণ্টন, TDS চালান ও বাৎসরিক কর সনদ দেখুন',
                    tab: 'pf-tax' as NavTab,
                  },
                  {
                    title: isEn ? 'Full & Final Settlement' : 'চূড়ান্ত হিসাব (F&F)',
                    desc: isEn
                      ? 'Calculate exit dues, leave encashment & loan recovery'
                      : 'চাকরি ছাড়ার পর বকেয়া, ছুটি ও লোন সমন্বয় করে চূড়ান্ত বিল তৈরি করুন',
                    tab: 'settlements' as NavTab,
                  },
                ]
                  .filter((item) => canAccessNavTab(effectiveUser, item.tab))
                  .map((item, idx) => {
                    const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
                    const stepNum = isEn
                      ? String(idx + 1)
                      : String(idx + 1).replace(/\d/g, (d) => bnDigits[Number(d)]);
                    return (
                      <button
                        key={item.tab}
                        type="button"
                        onClick={() => onNavigate(item.tab)}
                        className="flex w-full items-center justify-between py-3 text-left hover:bg-slate-50 rounded-lg px-2 transition-colors cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">
                            {stepNum}. {item.title}
                          </div>
                          <div className="text-xs text-slate-500">{item.desc}</div>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
