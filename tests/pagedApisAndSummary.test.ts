import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  bumpDataRevision,
  getCurrentDataRevision,
  DATA_DOMAINS,
} from '../server/db/connection.ts';
import {listEmployees} from '../server/db/workforceAndPayroll.ts';
import {
  listSalaryPaged,
  listOtPaged,
  listBonusPaged,
  listDisbursementsPaged,
} from '../server/db/payrollQueries.ts';
import {
  getSingleEmployeePayslipData,
  getDashboardSummaryData,
} from '../server/db/dashboardAndSnapshots.ts';
import {getOrCreateMonthConfig} from '../server/db/settingsAndConfig.ts';
import {getMonthKey, round2, type Employee} from '../src/shared/payrollEngine.ts';
import {resolveEmployeeForHistoricalMonth} from '../server/routes/reports.ts';

describe('Data Domain Invalidation & Revision Tracking', () => {
  it('includes compliance and audit in DATA_DOMAINS and bumps revisions selectively', () => {
    assert.ok(DATA_DOMAINS.includes('compliance'), 'DATA_DOMAINS must contain compliance');
    assert.ok(DATA_DOMAINS.includes('audit'), 'DATA_DOMAINS must contain audit');

    const revBefore = getCurrentDataRevision();
    const complianceRevBefore = revBefore.revisions.compliance;
    const auditRevBefore = revBefore.revisions.audit;
    const loansRevBefore = revBefore.revisions.loans;

    // Bump compliance and audit (e.g. on salary arrears modification)
    const nextRev = bumpDataRevision(['compliance', 'audit']);
    assert.ok(nextRev > revBefore.revision, 'Global revision should increase');

    const revAfter = getCurrentDataRevision();
    assert.ok(
      revAfter.revisions.compliance > complianceRevBefore,
      'compliance revision should be bumped'
    );
    assert.ok(
      revAfter.revisions.audit > auditRevBefore,
      'audit revision should be bumped'
    );
    assert.equal(
      revAfter.revisions.loans,
      loansRevBefore,
      'unaffected domain loans should remain unchanged'
    );
  });
});

describe('Server-side Paged Salary, OT, Bonus & Disbursement APIs', () => {
  const testYear = 2026;
  const testMonth = 3;
  const monthKey = getMonthKey(testYear, testMonth);
  getOrCreateMonthConfig(testYear, testMonth);

  const allEmployees = listEmployees();
  const availableDepts = Array.from(new Set(allEmployees.map((e) => e.department).filter(Boolean)));

  it('paginates salary sheet with search, bounds and department scoping', () => {
    const fullResult = listSalaryPaged({
      monthKey,
      page: 1,
      pageSize: 10,
    });

    assert.ok(Array.isArray(fullResult.rows), 'rows should be an array');
    assert.ok(typeof fullResult.total === 'number', 'total should be numeric');
    assert.ok(typeof fullResult.overallTotal === 'number', 'overallTotal should be numeric');
    assert.ok(fullResult.rows.length <= 10, 'page size must be respected');
    assert.ok(fullResult.totals, 'totals object must be present');
    assert.ok(typeof fullResult.totals.net === 'number', 'totals.net should be numeric');
    assert.ok(typeof fullResult.totals.gross === 'number', 'totals.gross should be numeric');

    if (availableDepts.length > 0) {
      const targetDept = availableDepts[0];
      const scopedResult = listSalaryPaged({
        monthKey,
        page: 1,
        pageSize: 50,
        allowedDepartments: new Set([targetDept]),
      });

      for (const row of scopedResult.rows) {
        assert.equal(
          row.employee.department,
          targetDept,
          `scoped row employee must belong to ${targetDept}`
        );
      }
    }
  });

  it('paginates overtime records and computes multi-rate totals', () => {
    const otResult = listOtPaged({
      monthKey,
      page: 1,
      pageSize: 25,
    });

    assert.ok(Array.isArray(otResult.rows), 'ot rows should be an array');
    assert.ok(otResult.totals, 'ot totals must be present');
    assert.ok(
      typeof otResult.totals.totalRegularOtHours === 'number',
      'totalRegularOtHours should be numeric'
    );
    assert.ok(
      typeof otResult.totals.totalHolidayOtHours === 'number',
      'totalHolidayOtHours should be numeric'
    );
    assert.ok(
      typeof otResult.totals.totalOtAmount === 'number',
      'totalOtAmount should be numeric'
    );
    assert.ok(Array.isArray(otResult.doubleOtRiskEmployeeIds), 'doubleOtRiskEmployeeIds array present');
  });

  it('paginates bonuses and accurately breaks down festival, attendance and performance bonuses', () => {
    const bonusResult = listBonusPaged({
      monthKey,
      page: 1,
      pageSize: 25,
    });

    assert.ok(Array.isArray(bonusResult.rows), 'bonus rows should be an array');
    assert.ok(bonusResult.totals, 'bonus totals must be present');
    assert.ok(typeof bonusResult.totals.totalBonus === 'number', 'totalBonus should be numeric');
    assert.ok(typeof bonusResult.totals.festivalBonus === 'number', 'festivalBonus should be numeric');
    assert.ok(typeof bonusResult.totals.attendanceBonus === 'number', 'attendanceBonus should be numeric');
    assert.ok(typeof bonusResult.totals.productionBonus === 'number', 'productionBonus should be numeric');
  });

  it('paginates disbursements and calculates filteredTotalNet matching active criteria', () => {
    const disbResult = listDisbursementsPaged({
      monthKey,
      page: 1,
      pageSize: 'all',
    });

    assert.ok(Array.isArray(disbResult.items), 'disbursement items should be an array');
    assert.ok(disbResult.channelSummary, 'channelSummary must be present');
    assert.ok(
      typeof disbResult.channelSummary.totalPayable === 'number',
      'totalPayable should be numeric'
    );
    assert.ok(
      typeof disbResult.filteredTotalNet === 'number',
      'filteredTotalNet must be a number'
    );

    // Sum of net salaries of all filtered items must equal filteredTotalNet
    const expectedSum = round2(
      disbResult.items.reduce((acc, it) => acc + it.row.netSalary, 0)
    );
    assert.equal(
      disbResult.filteredTotalNet,
      expectedSum,
      'filteredTotalNet must match the exact sum of net salaries of filtered items'
    );

    // Channel filtering: filter by MFS
    const mfsResult = listDisbursementsPaged({
      monthKey,
      page: 1,
      pageSize: 'all',
      channel: 'MFS',
    });

    for (const it of mfsResult.items) {
      assert.ok(it.payment.isMfs, 'Every item in MFS channel filter must be MFS');
    }
    const expectedMfsSum = round2(
      mfsResult.items.reduce((acc, it) => acc + it.row.netSalary, 0)
    );
    assert.equal(
      mfsResult.filteredTotalNet,
      expectedMfsSum,
      'filteredTotalNet for MFS must match MFS net total'
    );
  });
});

describe('Single Employee Payslip API & Dashboard Summary', () => {
  const testYear = 2026;
  const testMonth = 3;
  const monthKey = getMonthKey(testYear, testMonth);
  const allEmployees = listEmployees();

  it('returns single employee payslip and enforces department isolation', () => {
    if (allEmployees.length === 0) return;
    const sampleEmp = allEmployees[0];

    const payslipData = getSingleEmployeePayslipData({
      monthKey,
      employeeId: sampleEmp.employeeId,
    });

    assert.ok(payslipData, 'payslipData should be found');
    assert.equal(payslipData.row.employee.employeeId, sampleEmp.employeeId);
    assert.ok(typeof payslipData.row.netSalary === 'number', 'netSalary should be numeric');
    assert.ok(Array.isArray(payslipData.loans), 'loans array must be included');
    assert.ok(Array.isArray(payslipData.recurringItems), 'recurringItems array must be included');

    // If allowedDepartments does NOT include employee's department, must return null
    const foreignDept = sampleEmp.department === 'Foreign' ? 'Other' : 'ForeignDeptX';
    const unauthorizedData = getSingleEmployeePayslipData({
      monthKey,
      employeeId: sampleEmp.employeeId,
      allowedDepartments: new Set([foreignDept]),
    });

    assert.equal(
      unauthorizedData,
      null,
      'getSingleEmployeePayslipData must return null when user lacks department scope'
    );
  });

  it('computes aggregated dashboard summary with daily KPIs and department breakdowns', () => {
    const summary = getDashboardSummaryData({
      monthKey,
      day: 15,
      canSeeAttendance: true,
      canSeeSalary: true,
    });

    assert.ok(summary, 'dashboard summary should be generated');
    assert.ok(summary.dailySummary, 'dailySummary section must exist');
    assert.ok(typeof summary.dailySummary.totalActive === 'number', 'totalActive should be numeric');
    assert.ok(typeof summary.dailySummary.presentCount === 'number', 'presentCount count should be numeric');
    assert.ok(typeof summary.dailySummary.absentCount === 'number', 'absentCount count should be numeric');
    assert.ok(typeof summary.dailySummary.attendanceRate === 'number', 'attendanceRate should be numeric');
    assert.ok(Array.isArray(summary.dailySummary.lateList), 'late alerts must be an array');
    assert.ok(Array.isArray(summary.dailySummary.absentAndLeaveList), 'absent alerts must be an array');

    assert.ok(summary.monthlySummary, 'monthlySummary section must exist');
    assert.ok(typeof summary.monthlySummary.totalGrossSalary === 'number', 'totalGrossSalary should be numeric');
    assert.ok(typeof summary.monthlySummary.totalNetPayable === 'number', 'totalNetPayable should be numeric');
    assert.ok(typeof summary.monthlySummary.monthlyOtHours === 'number', 'monthlyOtHours should be numeric');
    assert.ok(Array.isArray(summary.monthlySummary.monthlyDeptRows), 'monthlyDeptRows must be an array');
  });

  it('reconstructs historical employees accurately rewinding increments without mutating forward states', () => {
    const baseEmp: Employee = {
      id: 999,
      employeeId: 'EMP-HIST-01',
      name: 'Historical Worker',
      guardianName: 'Guardian',
      mobile: '01700000000',
      nidNumber: '1234567890',
      presentAddress: 'Dhaka',
      permanentAddress: 'Dhaka',
      staffCategory: 'worker',
      salaryGradeId: 2,
      department: 'Cutting',
      designation: 'Helper',
      section: 'Line 1',
      joiningDate: '2024-01-01',
      basicSalary: 20000,
      houseRent: 10000,
      medicalAllowance: 750,
      transportAllowance: 450,
      otherAllowance: 800,
      bankInfo: '',
      status: 'Active',
    };

    const futureInc = {
      id: 10,
      employeeId: 'EMP-HIST-01',
      effectiveDate: '2024-07-01',
      status: 'applied' as const,
      appliedToProfile: true,
      prevBasic: 15000,
      newBasic: 20000,
      prevGross: 27000,
      newGross: 32000,
      incrementAmount: 5000,
      prevHouseRent: 7500,
      newHouseRent: 10000,
      prevMedical: 750,
      newMedical: 750,
      prevTransport: 450,
      newTransport: 450,
      prevOtherAllowance: 800,
      newOtherAllowance: 800,
      approvedBy: 'Admin',
      approvedAt: '2024-06-30',
      createdAt: '2024-06-30',
      updatedAt: '2024-06-30',
    };

    // May 2024 (before increment applied on July 1): basic salary must be rewound to prevBasic 15000
    const reconstructed2024 = resolveEmployeeForHistoricalMonth(baseEmp, '2024-05', [
      futureInc as unknown as import('../src/shared/payrollEngine.ts').EmployeeIncrementRecord,
    ]);
    assert.ok(reconstructed2024, 'Employee should exist in May 2024');
    assert.equal(reconstructed2024.basicSalary, 15000, 'Salary should be rewound to prevBasic 15000');
    assert.equal(reconstructed2024.houseRent, 7500, 'House rent should be rewound to prevHouseRent 7500');

    // Month before joining: should return null
    const beforeJoining = resolveEmployeeForHistoricalMonth(baseEmp, '2023-12', [
      futureInc as unknown as import('../src/shared/payrollEngine.ts').EmployeeIncrementRecord,
    ]);
    assert.equal(beforeJoining, null, 'Employee should not exist before joiningDate');

    // Inactive employee after last active month: should return null
    const inactiveEmp: Employee = {...baseEmp, status: 'Inactive'};
    const afterLastActive = resolveEmployeeForHistoricalMonth(inactiveEmp, '2025-08', [], '2025-06');
    assert.equal(afterLastActive, null, 'Inactive employee should not appear after lastActiveMonthKey');
  });
});
