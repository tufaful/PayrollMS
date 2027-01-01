import {
  type AttendanceRecord,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type EmployeeRosterNightSummary,
  type LoanRepayment,
  type MonthCalendarStats,
  type MonthConfig,
  type MonthlyAdjustment,
  type PayableDaysMode,
  type ResolvedDayRoster,
  type RosterEntry,
  type ShiftDefinition,
  DEFAULT_TAX_CONFIG,
  type LatePolicyConfig,
  type PfConfig,
  type TaxConfig,
} from './payrollEngine.ts';

export function round2(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function getMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getMonthCalendarStats(
  year: number,
  month: number,
  weeklyHolidays: number[],
  payableDaysMode: PayableDaysMode,
  customPayableDays: number
): MonthCalendarStats {
  const totalCalendarDays = getDaysInMonth(year, month);
  const holidaySet = new Set(weeklyHolidays);
  const holidayDates: number[] = [];

  for (let d = 1; d <= totalCalendarDays; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (holidaySet.has(dayOfWeek)) {
      holidayDates.push(d);
    }
  }

  const weeklyHolidayCount = holidayDates.length;
  const workingDays = Math.max(0, totalCalendarDays - weeklyHolidayCount);

  let payableDaysUsed = 30;
  if (payableDaysMode === 'calendar_days') {
    payableDaysUsed = totalCalendarDays;
  } else if (payableDaysMode === 'working_days') {
    payableDaysUsed = Math.max(1, workingDays);
  } else if (payableDaysMode === 'custom') {
    payableDaysUsed = Math.max(1, Number(customPayableDays) || 30);
  }

  return {
    totalCalendarDays,
    weeklyHolidayCount,
    workingDays,
    payableDaysUsed,
    holidayDates,
  };
}

export function getDefaultStatusForDay(
  year: number,
  month: number,
  day: number,
  weeklyHolidays: number[]
): AttendanceStatus {
  const dow = new Date(year, month - 1, day).getDay();
  return weeklyHolidays.includes(dow) ? 'W' : 'P';
}

export function resolveEmployeeDayRoster(params: {
  year: number;
  month: number;
  day: number;
  employee: Pick<Employee, 'employeeId' | 'defaultShiftId' | 'defaultOffDays'>;
  monthWeeklyHolidays: number[];
  rosterEntry?: RosterEntry;
  shiftById: Map<number, ShiftDefinition>;
}): ResolvedDayRoster {
  const {year, month, day, employee, monthWeeklyHolidays, rosterEntry, shiftById} = params;
  if (rosterEntry) {
    if (rosterEntry.isWeeklyOff) {
      return {
        shift: null,
        isWeeklyOff: true,
        isOverride: true,
        note: rosterEntry.note || '',
      };
    }
    const shift = rosterEntry.shiftId != null ? shiftById.get(rosterEntry.shiftId) || null : null;
    return {
      shift,
      isWeeklyOff: false,
      isOverride: true,
      note: rosterEntry.note || '',
    };
  }

  const dow = new Date(year, month - 1, day).getDay();
  const effectiveOffDays =
    Array.isArray(employee.defaultOffDays) && employee.defaultOffDays.length > 0
      ? employee.defaultOffDays
      : monthWeeklyHolidays;
  const isWeeklyOff = effectiveOffDays.includes(dow);
  const shift =
    !isWeeklyOff && employee.defaultShiftId != null
      ? shiftById.get(employee.defaultShiftId) || null
      : null;

  return {
    shift,
    isWeeklyOff,
    isOverride: false,
    note: '',
  };
}

export function calculateEmployeeRosterNightSummary(params: {
  employee: Pick<Employee, 'employeeId' | 'defaultShiftId' | 'defaultOffDays' | 'isNightAllowanceEligible'>;
  config: Pick<MonthConfig, 'year' | 'month' | 'weeklyHolidays'>;
  attendanceList: AttendanceRecord[];
  rosterEntries: RosterEntry[];
  shifts: ShiftDefinition[];
}): EmployeeRosterNightSummary {
  const {employee, config, attendanceList, rosterEntries, shifts} = params;
  const totalDays = getDaysInMonth(config.year, config.month);
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const attByDay = new Map<number, AttendanceRecord>();
  for (const rec of attendanceList) {
    if (rec.employeeId === employee.employeeId) {
      attByDay.set(rec.day, rec);
    }
  }

  const rosterByDay = new Map<number, RosterEntry>();
  for (const entry of rosterEntries) {
    if (entry.employeeId === employee.employeeId) {
      rosterByDay.set(entry.day, entry);
    }
  }

  let nightShiftCount = 0;
  let nightAllowanceAmount = 0;
  let weeklyOffDaysCount = 0;

  for (let d = 1; d <= totalDays; d++) {
    const resolved = resolveEmployeeDayRoster({
      year: config.year,
      month: config.month,
      day: d,
      employee,
      monthWeeklyHolidays: config.weeklyHolidays,
      rosterEntry: rosterByDay.get(d),
      shiftById,
    });
    if (resolved.isWeeklyOff) weeklyOffDaysCount++;

    const rec = attByDay.get(d);
    const status: AttendanceStatus = rec ? rec.status : resolved.isWeeklyOff ? 'W' : 'P';
    if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
      if (status === 'P') {
        nightShiftCount += 1;
        if (employee.isNightAllowanceEligible !== false) {
          nightAllowanceAmount += Number(resolved.shift.nightAllowanceRate) || 0;
        }
      } else if (status === 'H') {
        nightShiftCount += 0.5;
        if (employee.isNightAllowanceEligible !== false) {
          nightAllowanceAmount += (Number(resolved.shift.nightAllowanceRate) || 0) * 0.5;
        }
      }
    }
  }

  return {
    nightShiftCount: round2(nightShiftCount),
    nightAllowanceAmount: round2(nightAllowanceAmount),
    weeklyOffDaysCount,
  };
}

export interface AttendanceTimeMetrics {
  inTime: string;
  outTime: string;
  lateMinutes: number;
  isLate: boolean;
  earlyOutMinutes: number;
  isEarlyOut: boolean;
  workedMinutes: number;
  workedHours: number;
  regularOtHours: number;
  holidayOtHours: number;
}

export function parseTimeToMinutes(hhmm: string | undefined | null): number | null {
  if (typeof hhmm !== 'string') return null;
  const trimmed = hhmm.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function normalizeTimeHHMM(hhmm: string | undefined | null): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function calculateAttendanceTimeMetrics(params: {
  status: AttendanceStatus;
  inTime?: string | null;
  outTime?: string | null;
  shift?: Pick<
    ShiftDefinition,
    'startTime' | 'endTime' | 'breakMinutes' | 'graceMinutes' | 'isNightShift'
  > | null;
}): AttendanceTimeMetrics {
  const {status, shift} = params;
  const inTime = normalizeTimeHHMM(params.inTime);
  const outTime = normalizeTimeHHMM(params.outTime);

  if (status === 'A') {
    return {
      inTime: '',
      outTime: '',
      lateMinutes: 0,
      isLate: false,
      earlyOutMinutes: 0,
      isEarlyOut: false,
      workedMinutes: 0,
      workedHours: 0,
      regularOtHours: 0,
      holidayOtHours: 0,
    };
  }

  const inM = parseTimeToMinutes(inTime);
  const outM = parseTimeToMinutes(outTime);

  const schedStart = shift ? (parseTimeToMinutes(shift.startTime) ?? 8 * 60) : 8 * 60;
  const schedEndRaw = shift ? (parseTimeToMinutes(shift.endTime) ?? 17 * 60) : 17 * 60;
  const schedEnd = schedEndRaw <= schedStart ? schedEndRaw + 1440 : schedEndRaw;
  const graceMinutes = shift ? Math.max(0, Math.round(Number(shift.graceMinutes) || 0)) : 15;
  const breakMinutes = shift ? Math.max(0, Math.round(Number(shift.breakMinutes) || 0)) : 60;

  let lateMinutes = 0;
  let earlyOutMinutes = 0;
  const isWorkingStatus = status === 'P' || status === 'H';
  if (isWorkingStatus && inM !== null) {
    let arrivalDiff = inM - schedStart;
    if (arrivalDiff < -720) arrivalDiff += 1440;
    else if (arrivalDiff > 720) arrivalDiff -= 1440;
    if (arrivalDiff > graceMinutes) {
      lateMinutes = Math.min(720, Math.round(arrivalDiff));
    }
  }

  let workedMinutes = 0;
  let regularOtHours = 0;
  let holidayOtHours = 0;

  if (inM !== null && outM !== null) {
    let alignedIn = inM;
    if (schedStart - alignedIn > 720) {
      alignedIn += 1440;
    } else if (alignedIn - schedStart > 720) {
      alignedIn -= 1440;
    }

    let alignedOut = outM;
    while (alignedOut < alignedIn) {
      alignedOut += 1440;
    }

    const rawSpanMinutes = Math.max(0, alignedOut - alignedIn);
    const appliedBreak = rawSpanMinutes >= 360 ? Math.min(breakMinutes, rawSpanMinutes) : 0;
    workedMinutes = Math.max(0, rawSpanMinutes - appliedBreak);

    if (status === 'W' || status === 'L' || status === 'G') {
      holidayOtHours = Math.min(24, round2(workedMinutes / 60));
      regularOtHours = 0;
    } else {
      const extraMinutes = Math.max(0, alignedOut - schedEnd);
      regularOtHours = Math.min(24, round2(extraMinutes / 60));
      holidayOtHours = 0;
      if (alignedOut < schedEnd) {
        earlyOutMinutes = Math.min(720, Math.round(schedEnd - alignedOut));
      }
    }
  } else if (isWorkingStatus && outM !== null) {
    let alignedOut = outM;
    if (schedEnd - alignedOut > 720) {
      alignedOut += 1440;
    } else if (alignedOut - schedEnd > 720) {
      alignedOut -= 1440;
    }
    if (alignedOut < schedEnd) {
      earlyOutMinutes = Math.min(720, Math.round(schedEnd - alignedOut));
    }
  }

  return {
    inTime,
    outTime,
    lateMinutes,
    isLate: lateMinutes > 0,
    earlyOutMinutes,
    isEarlyOut: earlyOutMinutes > 0,
    workedMinutes,
    workedHours: round2(workedMinutes / 60),
    regularOtHours,
    holidayOtHours,
  };
}

export function resolveShiftDefaultTimes(
  primaryShift?: Pick<ShiftDefinition, 'startTime' | 'endTime'> | null,
  fallbackShift?: Pick<ShiftDefinition, 'startTime' | 'endTime'> | null
): {inTime: string; outTime: string} {
  const activeShift = primaryShift || fallbackShift || null;
  const inTime = normalizeTimeHHMM(activeShift?.startTime) || '08:00';
  const outTime = normalizeTimeHHMM(activeShift?.endTime) || '17:00';
  return {inTime, outTime};
}

export function calculateGrossSalary(emp: Pick<Employee, 'basicSalary' | 'houseRent' | 'medicalAllowance' | 'transportAllowance' | 'otherAllowance'>): number {
  return round2(
    (Number(emp.basicSalary) || 0) +
      (Number(emp.houseRent) || 0) +
      (Number(emp.medicalAllowance) || 0) +
      (Number(emp.transportAllowance) || 0) +
      (Number(emp.otherAllowance) || 0)
  );
}

export function computeLoanDeductionForMonth(
  loan: Pick<
    EmployeeLoan,
    'principalAmount' | 'totalPayableAmount' | 'monthlyInstallment' | 'paidAmount' | 'startMonthKey' | 'status'
  >,
  monthKey: string,
  repayments?: Pick<LoanRepayment, 'monthKey' | 'amount' | 'source'>[]
): {amount: number; posted: boolean; remainingAfter: number} {
  const principal = Math.max(0, Number(loan.principalAmount) || 0);
  const totalPayable = round2(
    loan.totalPayableAmount !== undefined && Number(loan.totalPayableAmount) > 0
      ? Math.max(principal, Number(loan.totalPayableAmount))
      : principal
  );
  const remainingBefore = round2(Math.max(0, totalPayable - Number(loan.paidAmount)));
  if (Array.isArray(repayments)) {
    const postedSum = round2(
      repayments
        .filter((r) => r.monthKey === monthKey && r.source === 'payroll')
        .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
    );
    if (postedSum > 0) {
      return {
        amount: postedSum,
        posted: true,
        remainingAfter: remainingBefore,
      };
    }
  }

  if (loan.status !== 'active') {
    return {amount: 0, posted: false, remainingAfter: remainingBefore};
  }
  if (!monthKey || monthKey < loan.startMonthKey) {
    return {amount: 0, posted: false, remainingAfter: remainingBefore};
  }
  if (remainingBefore <= 0) {
    return {amount: 0, posted: false, remainingAfter: 0};
  }
  const scheduled = round2(Math.min(Math.max(0, Number(loan.monthlyInstallment) || 0), remainingBefore));
  return {
    amount: scheduled,
    posted: false,
    remainingAfter: round2(Math.max(0, remainingBefore - scheduled)),
  };
}

export function computeMonthlyTds(
  employee: Employee,
  taxConfig: TaxConfig | undefined,
  grossSalary: number,
  options?: {bonusAndOtThisMonth?: number; earnedRatio?: number}
): number {
  if (!taxConfig?.enabled) return 0;
  if (employee.isTaxExempt) return 0;
  if (
    employee.monthlyTaxOverride !== null &&
    employee.monthlyTaxOverride !== undefined &&
    Number.isFinite(Number(employee.monthlyTaxOverride))
  ) {
    return round2(Math.max(0, Number(employee.monthlyTaxOverride)));
  }
  const monthlyBase = taxConfig.basis === 'basic' ? employee.basicSalary : grossSalary;
  const bonusAndOt =
    taxConfig.includeBonusAndOtInAnnual && options?.bonusAndOtThisMonth
      ? Math.max(0, Number(options.bonusAndOtThisMonth) || 0)
      : 0;
  const annualIncome = Math.max(0, monthlyBase * 12 + bonusAndOt);
  const baseExemption = Math.max(0, Number(taxConfig.annualExemptionAmount) || 0);
  const femaleExemption = Math.max(0, Number(taxConfig.femaleAnnualExemptionAmount) || 0);
  const effectiveExemption =
    employee.gender === 'Female' && femaleExemption > baseExemption
      ? femaleExemption
      : baseExemption;
  let remaining = Math.max(0, annualIncome - effectiveExemption);
  if (remaining <= 0) return 0;

  let annualTax = 0;
  const slabs = Array.isArray(taxConfig.slabs) && taxConfig.slabs.length > 0
    ? taxConfig.slabs
    : DEFAULT_TAX_CONFIG.slabs;
  for (const slab of slabs) {
    if (remaining <= 0) break;
    const rate = Math.max(0, Math.min(100, Number(slab.ratePercent) || 0));
    const width =
      slab.upToAnnualAmount === null || slab.upToAnnualAmount === undefined || slab.upToAnnualAmount <= 0
        ? remaining
        : Math.min(remaining, Number(slab.upToAnnualAmount));
    annualTax += width * (rate / 100);
    remaining -= width;
  }
  const rebatePct = Math.max(0, Math.min(100, Number(taxConfig.rebatePercent) || 0));
  if (rebatePct > 0) {
    annualTax = annualTax * (1 - rebatePct / 100);
  }
  let monthlyTax = annualTax / 12;
  if (taxConfig.prorateByAttendance && options?.earnedRatio !== undefined) {
    const ratio = Math.max(0, Math.min(1, Number(options.earnedRatio) || 0));
    monthlyTax *= ratio;
  }
  return round2(Math.max(0, monthlyTax));
}

export function computeMonthlyPfContribution(
  employee: Employee,
  pfConfig: PfConfig | undefined,
  grossSalary: number,
  options?: {earnedRatio?: number}
): {employeeShare: number; employerShare: number} {
  if (!pfConfig?.enabled || employee.isPfEnrolled === false) {
    return {employeeShare: 0, employerShare: 0};
  }
  let base = pfConfig.basis === 'gross' ? grossSalary : employee.basicSalary;
  if (pfConfig.prorateByAttendance && options?.earnedRatio !== undefined) {
    const ratio = Math.max(0, Math.min(1, Number(options.earnedRatio) || 0));
    base *= ratio;
  }
  const empPct = Math.max(0, Math.min(100, Number(pfConfig.employeeContributionPercent) || 0));
  const erPct = Math.max(0, Math.min(100, Number(pfConfig.employerContributionPercent) || 0));
  return {
    employeeShare: round2(Math.max(0, base) * (empPct / 100)),
    employerShare: round2(Math.max(0, base) * (erPct / 100)),
  };
}

export function computeLatePenalty(
  lateDays: number,
  employee: Employee,
  grossSalary: number,
  payableDaysUsed: number,
  latePolicy: LatePolicyConfig | undefined
): {penaltyDays: number; penaltyAmount: number} {
  if (!latePolicy?.enabled) return {penaltyDays: 0, penaltyAmount: 0};
  const threshold = Math.max(1, Math.floor(Number(latePolicy.lateDaysPerPenalty) || 3));
  const deductPerUnit = Math.max(0, Number(latePolicy.deductDaysPerPenalty) || 0);
  if (lateDays < threshold || deductPerUnit <= 0) {
    return {penaltyDays: 0, penaltyAmount: 0};
  }
  const units = Math.floor(lateDays / threshold);
  let penaltyDays = round2(units * deductPerUnit);
  if (
    latePolicy.maxPenaltyDaysPerMonth !== null &&
    latePolicy.maxPenaltyDaysPerMonth !== undefined &&
    Number.isFinite(Number(latePolicy.maxPenaltyDaysPerMonth)) &&
    Number(latePolicy.maxPenaltyDaysPerMonth) >= 0
  ) {
    penaltyDays = Math.min(penaltyDays, round2(Number(latePolicy.maxPenaltyDaysPerMonth)));
  }
  const base = latePolicy.basis === 'gross' ? grossSalary : employee.basicSalary;
  const safeDays = Math.max(1, payableDaysUsed);
  return {
    penaltyDays,
    penaltyAmount: round2((base / safeDays) * penaltyDays),
  };
}

export function computeRecurringTotalsForMonth(
  items: EmployeeRecurringItem[],
  employee: Employee,
  monthKey: string
): {recurringAllowance: number; recurringDeduction: number} {
  let recurringAllowance = 0;
  let recurringDeduction = 0;
  for (const item of items) {
    if (!item.isActive || item.employeeId !== employee.employeeId) continue;
    if (monthKey < item.startMonthKey) continue;
    if (item.endMonthKey && monthKey > item.endMonthKey) continue;
    const value =
      item.calcMode === 'percent_basic'
        ? round2((Math.max(0, employee.basicSalary) * Math.max(0, Number(item.amount) || 0)) / 100)
        : round2(Math.max(0, Number(item.amount) || 0));
    if (item.itemType === 'allowance') recurringAllowance = round2(recurringAllowance + value);
    else recurringDeduction = round2(recurringDeduction + value);
  }
  return {recurringAllowance, recurringDeduction};
}

export function calculateEmployeeSalary(
  serial: number,
  employee: Employee,
  config: MonthConfig,
  attendanceList: AttendanceRecord[],
  adjustment: MonthlyAdjustment | undefined,
  rosterOptions?: {
    rosterEntries?: RosterEntry[];
    shifts?: ShiftDefinition[];
    loanDeduction?: number;
    recurringAllowance?: number;
    recurringDeduction?: number;
    arrearAmount?: number;
    taxConfig?: TaxConfig;
    pfConfig?: PfConfig;
    latePolicyConfig?: LatePolicyConfig;
  }
): CalculatedSalaryRow {
  const stats = getMonthCalendarStats(
    config.year,
    config.month,
    config.weeklyHolidays,
    config.payableDaysMode,
    config.customPayableDays
  );

  const grossSalary = calculateGrossSalary(employee);

  // Build day map 1..totalCalendarDays with default status for missing days
  const recordByDay = new Map<number, AttendanceRecord>();
  for (const rec of attendanceList) {
    recordByDay.set(rec.day, rec);
  }

  const rosterByDay = new Map<number, RosterEntry>();
  if (rosterOptions?.rosterEntries) {
    for (const r of rosterOptions.rosterEntries) {
      if (r.employeeId === employee.employeeId) {
        rosterByDay.set(r.day, r);
      }
    }
  }
  const shiftById = new Map<number, ShiftDefinition>();
  if (rosterOptions?.shifts) {
    for (const s of rosterOptions.shifts) {
      shiftById.set(s.id, s);
    }
  }

  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let weeklyHolidayDays = 0;
  let paidLeaveDays = 0;
  let publicHolidayDays = 0;
  let preJoiningDays = 0;
  let dailyRegularOtHours = 0;
  let dailyHolidayOtHours = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;

  let rosterNightShifts = 0;

  // Determine mid-month / future joining boundary so pre-joining days do not default to Present/Weekly Off
  let joinBeforeDay = 0;
  const joinMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(employee.joiningDate || '').trim());
  if (joinMatch) {
    const jYear = Number(joinMatch[1]);
    const jMonth = Number(joinMatch[2]);
    const jDay = Number(joinMatch[3]);
    const currentMonthVal = config.year * 12 + config.month;
    const joinMonthVal = jYear * 12 + jMonth;
    if (joinMonthVal > currentMonthVal) {
      joinBeforeDay = stats.totalCalendarDays + 1;
    } else if (joinMonthVal === currentMonthVal && jDay > 1) {
      joinBeforeDay = Math.min(stats.totalCalendarDays + 1, jDay);
    }
  }

  for (let d = 1; d <= stats.totalCalendarDays; d++) {
    const rec = recordByDay.get(d);
    if (!rec && d < joinBeforeDay) {
      preJoiningDays++;
      continue;
    }
    const resolved = resolveEmployeeDayRoster({
      year: config.year,
      month: config.month,
      day: d,
      employee,
      monthWeeklyHolidays: config.weeklyHolidays,
      rosterEntry: rosterByDay.get(d),
      shiftById,
    });
    const status: AttendanceStatus = rec
      ? rec.status
      : resolved.isWeeklyOff
        ? 'W'
        : 'P';

    if (status === 'P') presentDays++;
    else if (status === 'A') absentDays++;
    else if (status === 'H') halfDays++;
    else if (status === 'W') weeklyHolidayDays++;
    else if (status === 'L') paidLeaveDays++;
    else if (status === 'G') publicHolidayDays++;

    if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
      if (status === 'P') rosterNightShifts += 1;
      else if (status === 'H') rosterNightShifts += 0.5;
    }

    if (rec) {
      dailyRegularOtHours += Number(rec.regularOtHours) || 0;
      dailyHolidayOtHours += Number(rec.holidayOtHours) || 0;
      const recLate = Math.max(0, Math.round(Number(rec.lateMinutes) || 0));
      if ((status === 'P' || status === 'H') && recLate > 0) {
        lateDays += 1;
        totalLateMinutes += recLate;
      }
    }
  }

  dailyRegularOtHours = round2(dailyRegularOtHours);
  dailyHolidayOtHours = round2(dailyHolidayOtHours);

  const effectivePresentDays = round2(presentDays + halfDays * 0.5);
  // Weekly Holiday (W), Paid Leave (L), Public Holiday (G) are paid and never counted as absent
  const effectiveAbsentDays = round2(absentDays + halfDays * 0.5);

  const extraRegularOtHours = round2(adjustment?.extraRegularOtHours ?? 0);
  const extraHolidayOtHours = round2(adjustment?.extraHolidayOtHours ?? 0);

  const totalRegularOtHours = round2(dailyRegularOtHours + extraRegularOtHours);
  const totalHolidayOtHours = round2(dailyHolidayOtHours + extraHolidayOtHours);

  const isOtEligible = employee.isOvertimeEligible !== false;
  const effectiveRegularOtRate =
    config.otFormulaMode === 'basic_based'
      ? round2((employee.basicSalary / 208) * 2)
      : round2(config.regularOtRate);

  const effectiveHolidayOtRate =
    config.holidayOtMode === 'multiplier'
      ? round2(effectiveRegularOtRate * (config.holidayOtMultiplier || 2))
      : round2(config.holidayOtRate);

  const regularOtAmount = isOtEligible
    ? round2(totalRegularOtHours * effectiveRegularOtRate)
    : 0;
  const holidayOtAmount = isOtEligible
    ? round2(totalHolidayOtHours * effectiveHolidayOtRate)
    : 0;
  const totalOtAmount = round2(regularOtAmount + holidayOtAmount);

  let attendanceBonus = 0;
  let attendanceBonusSource: CalculatedSalaryRow['attendanceBonusSource'] = 'auto';
  if (employee.isAttendanceBonusEligible === false) {
    attendanceBonus = 0;
    attendanceBonusSource = 'ineligible';
  } else if (
    adjustment?.attendanceBonusOverride !== null &&
    adjustment?.attendanceBonusOverride !== undefined &&
    Number.isFinite(Number(adjustment.attendanceBonusOverride))
  ) {
    attendanceBonus = round2(Math.max(0, Number(adjustment.attendanceBonusOverride)));
    attendanceBonusSource = 'manual';
  } else if (effectiveAbsentDays === 0 && preJoiningDays === 0) {
    const configuredRate =
      employee.attendanceBonusAmount !== null &&
      employee.attendanceBonusAmount !== undefined &&
      Number.isFinite(Number(employee.attendanceBonusAmount))
        ? Number(employee.attendanceBonusAmount)
        : Number(config.defaultAttendanceBonus ?? 0);
    attendanceBonus = round2(Math.max(0, configuredRate));
    attendanceBonusSource = 'auto';
  } else {
    attendanceBonus = 0;
    attendanceBonusSource = 'absent';
  }

  const festivalBonus = round2(adjustment?.festivalBonus ?? 0);
  const productionBonus = round2(adjustment?.productionBonus ?? 0);
  const nightAllowance = employee.isNightAllowanceEligible === false ? 0 : round2(adjustment?.nightAllowance ?? 0);
  const otherBonus = round2(adjustment?.otherBonus ?? 0);
  const totalBonus = round2(
    attendanceBonus + festivalBonus + productionBonus + nightAllowance + otherBonus
  );

  const deductionBase = config.deductionBasis === 'gross' ? grossSalary : round2(employee.basicSalary);
  const perDayDeductionRate = round2(deductionBase / stats.payableDaysUsed);

  const unpaidDaysTotal = preJoiningDays >= stats.totalCalendarDays
    ? stats.payableDaysUsed
    : round2(effectiveAbsentDays + preJoiningDays);
  const attendanceDeduction = config.attendanceDeductionEnabled
    ? preJoiningDays >= stats.totalCalendarDays
      ? round2(grossSalary)
      : round2(Math.min(deductionBase, (deductionBase / stats.payableDaysUsed) * unpaidDaysTotal))
    : 0;

  const otherDeduction = round2(adjustment?.otherDeduction ?? 0);
  const loanDeduction = round2(Math.max(0, Number(rosterOptions?.loanDeduction ?? 0) || 0));
  const recurringAllowance = round2(Math.max(0, Number(rosterOptions?.recurringAllowance ?? 0) || 0));
  const recurringDeduction = round2(Math.max(0, Number(rosterOptions?.recurringDeduction ?? 0) || 0));
  const arrearAmount = round2(Math.max(0, Number(rosterOptions?.arrearAmount ?? 0) || 0));

  const latePen = computeLatePenalty(
    lateDays,
    employee,
    grossSalary,
    stats.payableDaysUsed,
    rosterOptions?.latePolicyConfig
  );
  const latePenaltyDays = latePen.penaltyDays;
  const latePenaltyAmount = latePen.penaltyAmount;

  const earnedRatio =
    stats.payableDaysUsed > 0
      ? Math.max(0, Math.min(1, (stats.payableDaysUsed - unpaidDaysTotal) / stats.payableDaysUsed))
      : 1;
  const taxDeduction = computeMonthlyTds(employee, rosterOptions?.taxConfig, grossSalary, {
    bonusAndOtThisMonth: round2(totalOtAmount + totalBonus),
    earnedRatio,
  });
  const pf = computeMonthlyPfContribution(employee, rosterOptions?.pfConfig, grossSalary, {
    earnedRatio,
  });
  const pfEmployeeDeduction = pf.employeeShare;
  const pfEmployerContribution = pf.employerShare;

  const totalDeduction = round2(
    attendanceDeduction +
      latePenaltyAmount +
      otherDeduction +
      recurringDeduction +
      loanDeduction +
      taxDeduction +
      pfEmployeeDeduction
  );

  const rawNetSalary = round2(
    grossSalary + totalOtAmount + totalBonus + recurringAllowance + arrearAmount - totalDeduction
  );
  const netSalary = round2(Math.max(0, rawNetSalary));
  const deficitAmount = rawNetSalary < 0 ? round2(-rawNetSalary) : 0;

  const hasDoubleOtRisk =
    (dailyRegularOtHours > 0 && extraRegularOtHours > 0) ||
    (dailyHolidayOtHours > 0 && extraHolidayOtHours > 0);

  return {
    serial,
    employee,
    grossSalary,
    presentDays,
    absentDays,
    halfDays,
    weeklyHolidayDays,
    paidLeaveDays,
    publicHolidayDays,
    effectivePresentDays,
    effectiveAbsentDays,
    dailyRegularOtHours,
    extraRegularOtHours,
    totalRegularOtHours,
    regularOtRate: effectiveRegularOtRate,
    regularOtAmount,
    dailyHolidayOtHours,
    extraHolidayOtHours,
    totalHolidayOtHours,
    holidayOtRate: effectiveHolidayOtRate,
    holidayOtAmount,
    totalOtAmount,
    attendanceBonus,
    attendanceBonusSource,
    festivalBonus,
    productionBonus,
    nightAllowance,
    otherBonus,
    totalBonus,
    recurringAllowance,
    arrearAmount,
    payableDaysUsed: stats.payableDaysUsed,
    perDayDeductionRate,
    attendanceDeduction,
    latePenaltyDays,
    latePenaltyAmount,
    otherDeduction,
    recurringDeduction,
    loanDeduction,
    taxDeduction,
    pfEmployeeDeduction,
    pfEmployerContribution,
    deductionNote: adjustment?.deductionNote ?? '',
    totalDeduction,
    netSalary,
    rawNetSalary,
    deficitAmount,
    preJoiningDays,
    hasDoubleOtRisk,
    rosterNightShifts: round2(rosterNightShifts),
    lateDays,
    totalLateMinutes,
  };
}
