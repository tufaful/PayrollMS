import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  calculateEmployeeSalary,
  calculateGrossSalary,
  computeLatePenalty,
  computeLoanDeductionForMonth,
  computeMonthlyPfContribution,
  computeMonthlyTds,
  computeRecurringTotalsForMonth,
  DEFAULT_LATE_POLICY_CONFIG,
  DEFAULT_PF_CONFIG,
  DEFAULT_TAX_CONFIG,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  getDaysInMonth,
  getMonthCalendarStats,
  hasModulePermission,
  maskAccountValue,
  numberToWordsForAdvice,
  round2,
  type AttendanceRecord,
  type Employee,
  type EmployeeRecurringItem,
  type MonthConfig,
} from '../src/shared/payrollEngine.ts';

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 1,
    employeeId: 'EMP-001',
    name: 'Rahim Uddin',
    guardianName: 'Karim Uddin',
    mobile: '01700000000',
    nidNumber: '1234567890',
    presentAddress: 'Dhaka',
    permanentAddress: 'Comilla',
    staffCategory: 'worker',
    salaryGradeId: 1,
    department: 'Sewing',
    designation: 'Operator',
    section: 'Line A',
    joiningDate: '2024-01-01',
    basicSalary: 10000,
    houseRent: 5000,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 800,
    bankInfo: '',
    status: 'Active',
    ...overrides,
  };
}

function makeMonthConfig(overrides: Partial<MonthConfig> = {}): MonthConfig {
  return {
    monthKey: '2025-04',
    year: 2025,
    month: 4,
    weeklyHolidays: [5], // Friday
    payableDaysMode: 'calendar_days',
    customPayableDays: 30,
    attendanceDeductionEnabled: true,
    deductionBasis: 'basic',
    otBasis: 'basic',
    otMultiplier: 2,
    isLocked: false,
    ...overrides,
  } as MonthConfig;
}

describe('payrollEngine core calculations', () => {
  it('calculates gross salary and rounds cleanly to 2 decimals', () => {
    const emp = makeEmployee({
      basicSalary: 10000.125,
      houseRent: 5000.125,
      medicalAllowance: 750,
      transportAllowance: 450,
      otherAllowance: 800,
    });
    assert.equal(calculateGrossSalary(emp), 17000.25);
    assert.equal(round2(1.005), 1.01);
  });

  it('computes calendar days including leap years', () => {
    assert.equal(getDaysInMonth(2024, 2), 29);
    assert.equal(getDaysInMonth(2025, 2), 28);
    assert.equal(getDaysInMonth(2025, 4), 30);
    const stats = getMonthCalendarStats(2025, 4, [5], 'fixed_30', 30);
    assert.equal(stats.totalCalendarDays, 30);
    assert.equal(stats.payableDaysUsed, 30);
  });

  it('handles loan deductions across start month, caps, posted payroll, and paid status', () => {
    const loan = {
      principalAmount: 10000,
      monthlyInstallment: 3000,
      paidAmount: 8000,
      startMonthKey: '2025-03',
      status: 'active' as const,
    };
    assert.deepEqual(computeLoanDeductionForMonth(loan, '2025-02'), {
      amount: 0,
      posted: false,
      remainingAfter: 2000,
    });
    assert.deepEqual(computeLoanDeductionForMonth(loan, '2025-04'), {
      amount: 2000,
      posted: false,
      remainingAfter: 0,
    });
    assert.deepEqual(
      computeLoanDeductionForMonth(loan, '2025-04', [
        {monthKey: '2025-04', amount: 1500, source: 'payroll'},
      ]),
      {amount: 1500, posted: true, remainingAfter: 2000}
    );
    assert.equal(
      computeLoanDeductionForMonth({...loan, status: 'paid'}, '2025-04').amount,
      0
    );
  });

  it('computes monthly TDS with progressive slabs, exemptions, and overrides', () => {
    const emp = makeEmployee({basicSalary: 50000});
    assert.equal(computeMonthlyTds(emp, {...DEFAULT_TAX_CONFIG, enabled: false}, 75000), 0);
    assert.equal(
      computeMonthlyTds({...emp, isTaxExempt: true}, {...DEFAULT_TAX_CONFIG, enabled: true}, 75000),
      0
    );
    assert.equal(
      computeMonthlyTds(
        {...emp, monthlyTaxOverride: 1250},
        {...DEFAULT_TAX_CONFIG, enabled: true},
        75000
      ),
      1250
    );
    const slabTax = computeMonthlyTds(
      emp,
      {
        ...DEFAULT_TAX_CONFIG,
        enabled: true,
        basis: 'gross',
        annualExemptionAmount: 350000,
        slabs: [
          {upToAnnualAmount: 100000, ratePercent: 5},
          {upToAnnualAmount: null, ratePercent: 10},
        ],
      },
      60000 // annual 720,000 -> taxable 370,000 -> 5,000 + 27,000 = 32,000 / 12
    );
    assert.equal(slabTax, 2666.67);
  });

  it('computes provident fund contributions for basic and gross basis', () => {
    const emp = makeEmployee({basicSalary: 10000, isPfEnrolled: true});
    const enabledPf = {
      ...DEFAULT_PF_CONFIG,
      enabled: true,
      basis: 'basic' as const,
      employeeContributionPercent: 8,
      employerContributionPercent: 8,
    };
    assert.deepEqual(computeMonthlyPfContribution(emp, enabledPf, 17000), {
      employeeShare: 800,
      employerShare: 800,
    });
    assert.deepEqual(
      computeMonthlyPfContribution({...emp, isPfEnrolled: false}, enabledPf, 17000),
      {employeeShare: 0, employerShare: 0}
    );
  });

  it('computes late penalty respecting threshold and monthly cap', () => {
    const emp = makeEmployee({basicSalary: 12000});
    const policy = {
      ...DEFAULT_LATE_POLICY_CONFIG,
      enabled: true,
      basis: 'basic' as const,
      lateDaysPerPenalty: 3,
      deductDaysPerPenalty: 1,
      maxPenaltyDaysPerMonth: 2,
    };
    assert.deepEqual(computeLatePenalty(2, emp, 18000, 30, policy), {
      penaltyDays: 0,
      penaltyAmount: 0,
    });
    assert.deepEqual(computeLatePenalty(6, emp, 18000, 30, policy), {
      penaltyDays: 2,
      penaltyAmount: 800,
    });
    // 10 late days = 3 units, capped at max 2 days
    assert.deepEqual(computeLatePenalty(10, emp, 18000, 30, policy), {
      penaltyDays: 2,
      penaltyAmount: 800,
    });
  });

  it('computes recurring allowances and deductions within active month windows', () => {
    const emp = makeEmployee({basicSalary: 10000});
    const items: EmployeeRecurringItem[] = [
      {
        id: 1,
        employeeId: 'EMP-001',
        itemType: 'allowance',
        name: 'Skill Allowance',
        amount: 10,
        calcMode: 'percent_basic',
        startMonthKey: '2025-01',
        endMonthKey: '2025-06',
        isActive: true,
        note: '',
        createdBy: 'admin',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        employeeId: 'EMP-001',
        itemType: 'deduction',
        name: 'Canteen',
        amount: 350,
        calcMode: 'fixed',
        startMonthKey: '2025-04',
        endMonthKey: null,
        isActive: true,
        note: '',
        createdBy: 'admin',
        createdAt: '2025-04-01T00:00:00.000Z',
        updatedAt: '2025-04-01T00:00:00.000Z',
      },
      {
        id: 3,
        employeeId: 'EMP-001',
        itemType: 'deduction',
        name: 'Inactive Fee',
        amount: 999,
        calcMode: 'fixed',
        startMonthKey: '2025-01',
        endMonthKey: null,
        isActive: false,
        note: '',
        createdBy: 'admin',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ];
    assert.deepEqual(computeRecurringTotalsForMonth(items, emp, '2025-04'), {
      recurringAllowance: 1000,
      recurringDeduction: 350,
    });
    assert.deepEqual(computeRecurringTotalsForMonth(items, emp, '2025-07'), {
      recurringAllowance: 0,
      recurringDeduction: 350,
    });
  });

  it('computes full employee salary with absences, OT, loan, and recurring totals', () => {
    const emp = makeEmployee();
    const config = makeMonthConfig();
    const attendance: AttendanceRecord[] = [
      {employeeId: 'EMP-001', monthKey: '2025-04', day: 1, status: 'A', regularOtHours: 0, holidayOtHours: 0},
      {employeeId: 'EMP-001', monthKey: '2025-04', day: 2, status: 'P', regularOtHours: 2, holidayOtHours: 0},
    ] as AttendanceRecord[];

    const row = calculateEmployeeSalary(1, emp, config, attendance, undefined, {
      loanDeduction: 500,
      recurringAllowance: 300,
      recurringDeduction: 100,
    });

    assert.equal(row.grossSalary, 17000);
    assert.equal(row.absentDays, 1);
    assert.equal(row.attendanceDeduction, 333.33);
    assert.ok(row.netSalary > 0);
    assert.equal(row.loanDeduction, 500);
    assert.equal(row.recurringAllowance, 300);
    assert.equal(row.recurringDeduction, 100);
  });

  it('enforces module permissions and masks bank accounts properly', () => {
    assert.equal(hasModulePermission(FULL_ADMIN_PERMISSIONS, 'payroll', 'manage'), true);
    assert.equal(hasModulePermission(EMPTY_PERMISSIONS, 'payroll', 'view'), false);
    assert.equal(
      hasModulePermission({...EMPTY_PERMISSIONS, employees: 'view'}, 'employees', 'view'),
      true
    );
    assert.equal(
      hasModulePermission({...EMPTY_PERMISSIONS, employees: 'view'}, 'employees', 'manage'),
      false
    );
    assert.equal(maskAccountValue('123456789012', false).endsWith('9012'), true);
    assert.equal(maskAccountValue('123456789012', true), '123456789012');
    assert.match(numberToWordsForAdvice(1500, 'BDT'), /One Thousand Five Hundred/i);
  });

  it('does not pay Holiday OT on a Comp-Off duty day when holidayOtHours are cleared', () => {
    const emp = makeEmployee();
    const config = makeMonthConfig({
      otFormulaMode: 'fixed_rate',
      regularOtRate: 65,
      holidayOtMode: 'fixed',
      holidayOtRate: 130,
      holidayOtMultiplier: 2,
    });
    const compOffAttendance: AttendanceRecord[] = [
      {
        employeeId: 'EMP-001',
        monthKey: '2025-04',
        day: 4, // Friday weekly off converted to Comp-Off duty
        status: 'W',
        regularOtHours: 0,
        holidayOtHours: 0,
        compOffDays: 1,
      },
    ] as AttendanceRecord[];

    const holidayOtAttendance: AttendanceRecord[] = [
      {
        employeeId: 'EMP-001',
        monthKey: '2025-04',
        day: 4,
        status: 'W',
        regularOtHours: 0,
        holidayOtHours: 8,
        compOffDays: 0,
      },
    ] as AttendanceRecord[];

    const compOffRow = calculateEmployeeSalary(1, emp, config, compOffAttendance, undefined);
    const holidayOtRow = calculateEmployeeSalary(1, emp, config, holidayOtAttendance, undefined);

    assert.equal(compOffRow.totalHolidayOtHours, 0);
    assert.equal(compOffRow.totalOtAmount, 0);
    assert.equal(holidayOtRow.totalHolidayOtHours, 8);
    assert.equal(holidayOtRow.totalOtAmount, 1040);
    assert.equal(round2(compOffRow.netSalary + holidayOtRow.totalOtAmount), holidayOtRow.netSalary);
  });

  it('prorates salary and blocks auto attendance bonus for mid-month and future-month joiners', () => {
    const config = makeMonthConfig({defaultAttendanceBonus: 500});
    const midJoiner = makeEmployee({joiningDate: '2025-04-16', basicSalary: 10000});
    const midRow = calculateEmployeeSalary(1, midJoiner, config, [], undefined);
    assert.equal(midRow.preJoiningDays, 15);
    assert.equal(midRow.attendanceBonus, 0);
    assert.equal(midRow.attendanceDeduction, 5000);
    assert.equal(midRow.netSalary, 12000);

    const futureJoiner = makeEmployee({joiningDate: '2025-05-01', basicSalary: 10000});
    const futureRow = calculateEmployeeSalary(1, futureJoiner, config, [], undefined);
    assert.equal(futureRow.preJoiningDays, 30);
    assert.equal(futureRow.attendanceBonus, 0);
    assert.equal(futureRow.attendanceDeduction, 17000);
    assert.equal(futureRow.netSalary, 0);
  });

  it('floors net salary at 0 and records deduction deficit when deductions exceed earnings', () => {
    const emp = makeEmployee({basicSalary: 10000});
    const config = makeMonthConfig();
    const row = calculateEmployeeSalary(1, emp, config, [], undefined, {
      loanDeduction: 20000,
    });
    assert.equal(row.grossSalary, 17000);
    assert.equal(row.rawNetSalary, -3000);
    assert.equal(row.netSalary, 0);
    assert.equal(row.deficitAmount, 3000);
  });

  it('supports female exemption, bonus/OT inclusion, rebate %, and attendance proration in TDS', () => {
    const femaleEmp = makeEmployee({gender: 'Female', basicSalary: 32000});
    const taxCfg = {
      ...DEFAULT_TAX_CONFIG,
      enabled: true,
      basis: 'basic' as const,
      annualExemptionAmount: 350000,
      femaleAnnualExemptionAmount: 400000,
      includeBonusAndOtInAnnual: true,
      rebatePercent: 10,
      prorateByAttendance: true,
      slabs: [{upToAnnualAmount: null, ratePercent: 10}],
    };
    // Annual basic = 384,000 <= 400,000 female exemption -> 0
    assert.equal(computeMonthlyTds(femaleEmp, taxCfg, 45000, {bonusAndOtThisMonth: 0, earnedRatio: 1}), 0);
    // Adding 20,000 bonus/OT -> annual 404,000 -> taxable 4,000 -> tax 400 -> 10% rebate => 360/yr => 30/mo
    assert.equal(computeMonthlyTds(femaleEmp, taxCfg, 45000, {bonusAndOtThisMonth: 20000, earnedRatio: 1}), 30);
    // Prorated at 0.5 earnedRatio => 15/mo
    assert.equal(computeMonthlyTds(femaleEmp, taxCfg, 45000, {bonusAndOtThisMonth: 20000, earnedRatio: 0.5}), 15);
  });

  it('supports attendance-prorated PF contributions', () => {
    const emp = makeEmployee({basicSalary: 10000, isPfEnrolled: true});
    const pfCfg = {
      ...DEFAULT_PF_CONFIG,
      enabled: true,
      basis: 'basic' as const,
      employeeContributionPercent: 10,
      employerContributionPercent: 10,
      prorateByAttendance: true,
    };
    assert.deepEqual(computeMonthlyPfContribution(emp, pfCfg, 17000, {earnedRatio: 0.5}), {
      employeeShare: 500,
      employerShare: 500,
    });
  });

  it('uses totalPayableAmount (principal + flat interest) for loan EMI deductions', () => {
    const loan = {
      principalAmount: 10000,
      totalPayableAmount: 11000, // 10% flat interest
      monthlyInstallment: 3000,
      paidAmount: 9500,
      startMonthKey: '2025-03',
      status: 'active' as const,
    };
    assert.deepEqual(computeLoanDeductionForMonth(loan, '2025-04'), {
      amount: 1500,
      posted: false,
      remainingAfter: 0,
    });
  });
});
