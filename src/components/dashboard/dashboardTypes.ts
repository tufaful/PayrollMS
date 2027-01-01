import {
  getMonthCalendarStats,
  type AttendanceStatus,
} from '../../shared/payrollEngine';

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

export type DashboardMode = 'daily' | 'monthly';
export type BreakdownTab = 'department' | 'shift';
export type AlertTab = 'absent' | 'late';

export interface DashboardAlertViewItem {
  employeeId: string;
  name: string;
  department: string;
  status: AttendanceStatus;
  shiftCode: string;
  shiftName: string;
  isWeeklyOff: boolean;
  lateMinutes: number;
  inTime: string;
}

export interface DashboardDeptBreakdownRow {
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

export interface DashboardShiftBreakdownRow {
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

export interface DashboardDailySummaryData {
  totalActive: number;
  recordedCount: number;
  pendingFutureCount: number;
  scheduledWorkCount: number;
  presentCount: number;
  onTimePresentCount: number;
  halfDayCount: number;
  absentCount: number;
  leaveCount: number;
  weeklyOffCount: number;
  publicHolidayCount: number;
  attendanceRate: number;
  lateCount: number;
  onTimeRate: number;
  avgLateMinutes: number;
  maxLateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
  otWorkerCount: number;
  nightDutyCount: number;
  absentTotal: number;
  lateTotal: number;
  absentAndLeaveList: DashboardAlertViewItem[];
  lateList: DashboardAlertViewItem[];
  deptBreakdown: DashboardDeptBreakdownRow[];
  shiftBreakdown: DashboardShiftBreakdownRow[];
}

export interface DashboardMonthlyDeptRow {
  department: string;
  count: number;
  gross: number;
  otHours: number;
  otAmount: number;
  bonus: number;
  deduction: number;
  net: number;
}

export interface DashboardMonthlySummaryData {
  totalGrossSalary: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  workersWithPresence: number;
  workersWithAbsences: number;
  monthlyOtHours: number;
  monthlyRegularOtHours: number;
  monthlyHolidayOtHours: number;
  totalOtAmount: number;
  totalBonus: number;
  totalDeduction: number;
  totalNetPayable: number;
  monthlyDeptRows: DashboardMonthlyDeptRow[];
}

export interface DashboardSummaryResponse {
  monthKey: string;
  year: number;
  month: number;
  smartDefaultDay: number;
  selectedDay: number;
  totalCalendarDays: number;
  activeEmployeeCount: number;
  inactiveEmployeeCount: number;
  totalEmployeeCount: number;
  calStats: ReturnType<typeof getMonthCalendarStats>;
  dailySummary: DashboardDailySummaryData | null;
  monthlySummary: DashboardMonthlySummaryData;
}

export interface DashboardDistributionSegment {
  key: string;
  label: string;
  count: number;
  barClass: string;
  swatchClass: string;
  pct: number;
}
