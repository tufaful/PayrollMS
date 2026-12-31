import {
  getLocalizedWeekday,
  diffDaysInclusive,
  type ReportTab,
  type ReportTableDataset,
  type ReportDatasetContext,
} from '../reportTypes';
import {Wallet} from 'lucide-react';
import {ATTENDANCE_STATUS_INFO, formatMonthLabel, formatTimeDisplay12h} from '../../../shared/formatters';
import {
  normalizeStaffCategory,
  round2,
  STAFF_CATEGORY_LABELS,
  type Employee,
} from '../../../shared/payrollEngine';

export function buildPayrollReportDataset(
  tab: ReportTab,
  ctx: ReportDatasetContext
): ReportTableDataset | null {
  const {
    settings,
    isEn,
    filteredEmployees,
    filteredSalaryRows,
    filteredBankMfsRows,
    shiftById,
    gradeById,
    categoryData,
    deptData,
    groupingMode,
    groupedCostingData,
    topSheetTotals,
    attendanceMode,
    attendanceReportData,
    attendanceSingleDate,
    attendanceStartDate,
    attendanceEndDate,
    filteredSingleDayRows,
    filteredCustomAttendanceRows,
    singleDaySummary,
    filteredCompliance,
    multiMonthRows,
    historyEmpId,
    historyRows,
  } = ctx;

  switch (tab) {
        case 'top-sheet': {
          return {
            title: isEn
              ? 'Executive Payroll Top Sheet'
              : 'নির্বাহী পে-রোল টপ-শিট (Executive Top Sheet)',
            sheetName: 'Executive Top Sheet',
            columns: [
              {label: isEn ? 'Category' : 'বিভাগ (Category)', format: 'text'},
              {label: isEn ? 'Headcount' : 'জনবল', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Regular OT' : 'নিয়মিত OT', format: 'money'},
              {label: isEn ? 'Holiday OT' : 'ছুটির OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয় (Net)', format: 'money'},
            ],
            rows: categoryData.map((c) => {
              const catInfo = STAFF_CATEGORY_LABELS[c.category];
              return [
                isEn ? catInfo.enFull : `${catInfo.bn} (${catInfo.en})`,
                c.workers,
                c.basic,
                c.gross,
                c.regOtAmt,
                c.holOtAmt,
                c.totalBonus,
                c.totalDed,
                c.net,
              ];
            }),
            totalsRow: [
              isEn ? 'Grand Total' : 'সর্বমোট (Grand Total)',
              topSheetTotals.workers,
              topSheetTotals.basic,
              topSheetTotals.gross,
              topSheetTotals.regOtAmt,
              topSheetTotals.holOtAmt,
              topSheetTotals.bonus,
              topSheetTotals.deduction,
              topSheetTotals.net,
            ],
          };
        }

        case 'monthly-salary': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              basic: round2(acc.basic + r.employee.basicSalary),
              gross: round2(acc.gross + r.grossSalary),
              ot: round2(acc.ot + r.totalOtAmount),
              bonus: round2(acc.bonus + r.totalBonus),
              ded: round2(acc.ded + r.totalDeduction),
              net: round2(acc.net + r.netSalary),
            }),
            {basic: 0, gross: 0, ot: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Monthly Salary Report'
              : 'মাসিক বেতন রিপোর্ট (Monthly Salary Report)',
            sheetName: 'Monthly Salary',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Category' : 'বিভাগ', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Basic Salary' : 'Basic বেতন', format: 'money'},
              {label: isEn ? 'Gross Salary' : 'Gross বেতন', format: 'money'},
              {label: isEn ? 'Total OT' : 'মোট OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => {
              const catInfo = STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)];
              return [
                r.employee.employeeId,
                r.employee.name,
                isEn ? catInfo.en : catInfo.bn,
                r.employee.department,
                r.employee.basicSalary,
                r.grossSalary,
                r.totalOtAmount,
                r.totalBonus,
                r.totalDeduction,
                r.netSalary,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              '',
              totals.basic,
              totals.gross,
              totals.ot,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'bank-mfs': {
          const totalNet = round2(
            filteredBankMfsRows.reduce((s, item) => s + item.row.netSalary, 0)
          );
          return {
            title: isEn
              ? 'Bank, Mobile Banking (bKash/Nagad) & Cash Payment Transfer Sheet'
              : 'ব্যাংক, মোবাইল ব্যাংকিং (bKash/Nagad) ও ক্যাশ পেমেন্ট ট্রান্সফার শিট',
            sheetName: 'Bank MFS Cash Sheet',
            columns: [
              {label: isEn ? 'SL' : 'ক্রমিক', format: 'count'},
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Payment Method' : 'পেমেন্ট মাধ্যম', format: 'text'},
              {label: isEn ? 'Account / Wallet No.' : 'অ্যাকাউন্ট / ওয়ালেট নম্বর', format: 'text'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয় টাকা', format: 'money'},
            ],
            rows: filteredBankMfsRows.map(({row, payment}, idx) => [
              idx + 1,
              row.employee.employeeId,
              row.employee.name,
              `${row.employee.department} · ${row.employee.designation}`,
              payment.category === 'cash'
                ? isEn
                  ? 'Cash in Hand'
                  : 'নগদ ক্যাশ (Cash)'
                : payment.bankOrProvider || (isEn ? payment.labelEn : payment.labelBn || payment.labelEn),
              payment.category === 'cash'
                ? isEn
                  ? 'Cash'
                  : 'নগদ'
                : payment.accountNumber || '—',
              row.netSalary,
            ]),
            totalsRow: [
              '',
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredBankMfsRows.length} staff` : `${filteredBankMfsRows.length} জন`,
              '',
              '',
              isEn ? 'Total Disbursement' : 'মোট ডিসবার্সমেন্ট',
              totalNet,
            ],
            rowEmployeeIds: filteredBankMfsRows.map((item) => item.row.employee.employeeId),
            idColIndex: 1,
            nameColIndex: 2,
          };
        }

        case 'category': {
          const totals = categoryData.reduce(
            (acc, c) => ({
              workers: acc.workers + c.workers,
              basic: round2(acc.basic + c.basic),
              gross: round2(acc.gross + c.gross),
              regOt: round2(acc.regOt + c.regOtAmt),
              holOt: round2(acc.holOt + c.holOtAmt),
              bonus: round2(acc.bonus + c.totalBonus),
              ded: round2(acc.ded + c.totalDed),
              net: round2(acc.net + c.net),
            }),
            {workers: 0, basic: 0, gross: 0, regOt: 0, holOt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Category-wise Salary Summary (Worker / Staff / Officer)'
              : 'বিভাগভিত্তিক বেতন সারসংক্ষেপ (শ্রমিক / কর্মচারী / কর্মকর্তা)',
            sheetName: 'Category Summary',
            columns: [
              {label: isEn ? 'Category' : 'বিভাগ (Category)', format: 'text'},
              {label: isEn ? 'Headcount' : 'কর্মী সংখ্যা', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: 'Regular OT', format: 'money'},
              {label: 'Holiday OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: categoryData.map((c) => {
              const catInfo = STAFF_CATEGORY_LABELS[c.category];
              return [
                isEn ? catInfo.enFull : `${catInfo.bn} (${catInfo.en})`,
                c.workers,
                c.basic,
                c.gross,
                c.regOtAmt,
                c.holOtAmt,
                c.totalBonus,
                c.totalDed,
                c.net,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.regOt,
              totals.holOt,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'department': {
          const totals = deptData.reduce(
            (acc, d) => ({
              workers: acc.workers + d.workers,
              basic: round2(acc.basic + d.basic),
              gross: round2(acc.gross + d.gross),
              regOt: round2(acc.regOt + d.regOtAmt),
              holOt: round2(acc.holOt + d.holOtAmt),
              bonus: round2(acc.bonus + d.totalBonus),
              ded: round2(acc.ded + d.totalDed),
              net: round2(acc.net + d.net),
            }),
            {workers: 0, basic: 0, gross: 0, regOt: 0, holOt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Department-wise Salary Summary'
              : 'ডিপার্টমেন্টভিত্তিক বেতন সারসংক্ষেপ',
            sheetName: 'Department Salary',
            columns: [
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Headcount' : 'কর্মী সংখ্যা', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: 'Regular OT', format: 'money'},
              {label: 'Holiday OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: deptData.map((d) => [
              d.department,
              d.workers,
              d.basic,
              d.gross,
              d.regOtAmt,
              d.holOtAmt,
              d.totalBonus,
              d.totalDed,
              d.net,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.regOt,
              totals.holOt,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'line-shift-grade': {
          const modeTitle = isEn
            ? groupingMode === 'section'
              ? 'Salary Analysis by Line / Section'
              : groupingMode === 'shift'
                ? 'Salary & Night Allowance Analysis by Shift'
                : 'Headcount & Cost Analysis by Salary Grade'
            : groupingMode === 'section'
              ? 'লাইন / সেকশন অনুযায়ী বেতন বিশ্লেষণ'
              : groupingMode === 'shift'
                ? 'শিফট অনুযায়ী বেতন ও নাইট ভাতা বিশ্লেষণ'
                : 'বেতন গ্রেড অনুযায়ী জনবল ও ব্যয় বিশ্লেষণ';
          const firstColLabel = isEn
            ? groupingMode === 'section'
              ? 'Line / Section'
              : groupingMode === 'shift'
                ? 'Duty Shift'
                : 'Salary Grade'
            : groupingMode === 'section'
              ? 'লাইন / সেকশন'
              : groupingMode === 'shift'
                ? 'ডিউটি শিফট'
                : 'বেতন গ্রেড';
          const totals = groupedCostingData.reduce(
            (acc, g) => ({
              workers: acc.workers + g.workers,
              basic: round2(acc.basic + g.basic),
              gross: round2(acc.gross + g.gross),
              otHours: round2(acc.otHours + g.otHours),
              otAmt: round2(acc.otAmt + g.otAmount),
              nightShifts: round2(acc.nightShifts + g.nightShifts),
              nightAllow: round2(acc.nightAllow + g.nightAllowance),
              bonus: round2(acc.bonus + g.totalBonus),
              ded: round2(acc.ded + g.totalDed),
              net: round2(acc.net + g.net),
            }),
            {
              workers: 0,
              basic: 0,
              gross: 0,
              otHours: 0,
              otAmt: 0,
              nightShifts: 0,
              nightAllow: 0,
              bonus: 0,
              ded: 0,
              net: 0,
            }
          );
          return {
            title: modeTitle,
            sheetName:
              groupingMode === 'section'
                ? 'Line Costing'
                : groupingMode === 'shift'
                  ? 'Shift Costing'
                  : 'Grade Costing',
            columns: [
              {label: firstColLabel, format: 'text'},
              {label: isEn ? 'Headcount' : 'জনবল', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'OT Amount' : 'OT টাকা', format: 'money'},
              {label: isEn ? 'Night Shifts' : 'নাইট শিফট', format: 'hours'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: groupedCostingData.map((g) => [
              g.groupLabel,
              g.workers,
              g.basic,
              g.gross,
              g.otHours,
              g.otAmount,
              g.nightShifts,
              g.totalBonus,
              g.totalDed,
              g.net,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.otHours,
              totals.otAmt,
              totals.nightShifts,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'attendance': {
          if (attendanceMode === 'single') {
            const totals = filteredSingleDayRows.reduce(
              (acc, r) => ({
                lateCount: acc.lateCount + (r.lateMinutes > 0 ? 1 : 0),
                lateMins: acc.lateMins + r.lateMinutes,
                regOt: round2(acc.regOt + r.regularOtHours),
                holOt: round2(acc.holOt + r.holidayOtHours),
                totOt: round2(acc.totOt + r.totalOtHours),
              }),
              {lateCount: 0, lateMins: 0, regOt: 0, holOt: 0, totOt: 0}
            );
            const dateDisplay = attendanceReportData?.startDate || attendanceSingleDate;
            const wd = getLocalizedWeekday(dateDisplay, attendanceReportData?.weekdayBn, isEn);
            const dayName = wd ? ` (${wd})` : '';
            return {
              title: isEn
                ? `Single-Day Attendance Report — ${dateDisplay}${dayName}`
                : `একক দিনের হাজিরা রিপোর্ট — ${dateDisplay}${dayName}`,
              sheetName: 'Daily Attendance',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Punch Card' : 'পাঞ্চ কার্ড', format: 'text'},
                {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Status' : 'স্ট্যাটাস', format: 'text'},
                {label: isEn ? 'Assigned Shift & Time' : 'নির্ধারিত শিফট ও সময়', format: 'text'},
                {label: isEn ? 'In Time' : 'ইন টাইম', format: 'text'},
                {label: isEn ? 'Out Time' : 'আউট টাইম', format: 'text'},
                {label: isEn ? 'Late (min)' : 'বিলম্ব (মি.)', format: 'count'},
                {label: isEn ? 'Regular OT (hrs)' : 'সাধারণ OT (ঘ.)', format: 'hours'},
                {label: isEn ? 'Holiday OT (hrs)' : 'ছুটির OT (ঘ.)', format: 'hours'},
                {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              ],
              rows: filteredSingleDayRows.map((r) => {
                const stInfo = ATTENDANCE_STATUS_INFO[r.status];
                const shiftDisplay = r.isWeeklyOff
                  ? isEn
                    ? 'OFF · Weekly Off'
                    : 'OFF · সাপ্তাহিক ছুটি'
                  : `[${r.shiftCode || '—'}] ${r.shiftName}${r.shiftTimeLabel ? ` · ${r.shiftTimeLabel}` : ''}`;
                return [
                  r.employeeId,
                  r.punchCardId || '—',
                  r.name,
                  r.department,
                  `${r.status} · ${isEn ? stInfo.shortEn : stInfo.shortBn}`,
                  shiftDisplay,
                  formatTimeDisplay12h(r.inTime),
                  formatTimeDisplay12h(r.outTime),
                  r.lateMinutes > 0 ? r.lateMinutes : '—',
                  r.regularOtHours,
                  r.holidayOtHours,
                  r.totalOtHours,
                ];
              }),
              totalsRow: [
                isEn ? 'Total' : 'সর্বমোট',
                isEn ? `${filteredSingleDayRows.length} staff` : `${filteredSingleDayRows.length} জন`,
                '',
                '',
                `P:${singleDaySummary.present} · A:${singleDaySummary.absent} · H:${singleDaySummary.half}`,
                '',
                '',
                '',
                totals.lateMins > 0
                  ? isEn
                    ? `${totals.lateCount} staff (${totals.lateMins}m)`
                    : `${totals.lateCount} জন (${totals.lateMins} মি.)`
                  : '—',
                totals.regOt,
                totals.holOt,
                totals.totOt,
              ],
              rowEmployeeIds: filteredSingleDayRows.map((r) => r.employeeId),
              idColIndex: 0,
              nameColIndex: 2,
            };
          }

          if (attendanceMode === 'custom') {
            const totals = filteredCustomAttendanceRows.reduce(
              (acc, r) => ({
                p: acc.p + r.presentDays,
                a: acc.a + r.absentDays,
                h: acc.h + r.halfDays,
                w: acc.w + r.weeklyHolidayDays,
                l: acc.l + r.paidLeaveDays,
                g: acc.g + r.publicHolidayDays,
                eff: round2(acc.eff + r.effectivePresentDays),
                lateDays: acc.lateDays + r.lateDays,
                lateMins: acc.lateMins + r.totalLateMinutes,
                ot: round2(acc.ot + r.totalOtHours),
              }),
              {p: 0, a: 0, h: 0, w: 0, l: 0, g: 0, eff: 0, lateDays: 0, lateMins: 0, ot: 0}
            );
            const spanDays =
              attendanceReportData?.mode === 'custom'
                ? attendanceReportData.totalDays
                : diffDaysInclusive(attendanceStartDate, attendanceEndDate) || 0;
            return {
              title: isEn
                ? `Custom Date Range Attendance Summary (${attendanceStartDate} to ${attendanceEndDate} · ${spanDays} days)`
                : `কাস্টম ডেট রেঞ্জ হাজিরা সারসংক্ষেপ (${attendanceStartDate} থেকে ${attendanceEndDate} · ${spanDays} দিন)`,
              sheetName: 'Custom Attendance',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Present (P)' : 'উপস্থিত (P)', format: 'count'},
                {label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)', format: 'count'},
                {label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)', format: 'count'},
                {label: isEn ? 'Weekly (W)' : 'সাপ্তাহিক (W)', format: 'count'},
                {label: isEn ? 'Paid Leave (L)' : 'সবেতন ছুটি (L)', format: 'count'},
                {label: isEn ? 'Public Hol. (G)' : 'সরকারি ছুটি (G)', format: 'count'},
                {label: isEn ? 'Effective Present' : 'কার্যকর উপস্থিতি', format: 'hours'},
                {label: isEn ? 'Late Days' : 'বিলম্বিত দিন', format: 'count'},
                {label: isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)', format: 'count'},
                {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              ],
              rows: filteredCustomAttendanceRows.map((r) => [
                r.employeeId,
                r.name,
                r.department,
                r.presentDays,
                r.absentDays,
                r.halfDays,
                r.weeklyHolidayDays,
                r.paidLeaveDays,
                r.publicHolidayDays,
                r.effectivePresentDays,
                r.lateDays,
                r.totalLateMinutes,
                r.totalOtHours,
              ]),
              totalsRow: [
                isEn ? 'Total' : 'সর্বমোট',
                isEn ? `${filteredCustomAttendanceRows.length} staff` : `${filteredCustomAttendanceRows.length} জন`,
                '',
                totals.p,
                totals.a,
                totals.h,
                totals.w,
                totals.l,
                totals.g,
                totals.eff,
                totals.lateDays,
                totals.lateMins,
                totals.ot,
              ],
              rowEmployeeIds: filteredCustomAttendanceRows.map((r) => r.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              p: acc.p + r.presentDays,
              a: acc.a + r.absentDays,
              h: acc.h + r.halfDays,
              w: acc.w + r.weeklyHolidayDays,
              l: acc.l + r.paidLeaveDays,
              g: acc.g + r.publicHolidayDays,
              eff: round2(acc.eff + r.effectivePresentDays),
              lateDays: acc.lateDays + (r.lateDays || 0),
              lateMins: acc.lateMins + (r.totalLateMinutes || 0),
              ot: round2(acc.ot + r.totalRegularOtHours + r.totalHolidayOtHours),
            }),
            {p: 0, a: 0, h: 0, w: 0, l: 0, g: 0, eff: 0, lateDays: 0, lateMins: 0, ot: 0}
          );
          return {
            title: isEn
              ? 'Monthly Attendance & Leave Summary'
              : 'মাসিক হাজিরা ও ছুটি সারসংক্ষেপ (Attendance Summary)',
            sheetName: 'Attendance Summary',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Present (P)' : 'উপস্থিত (P)', format: 'count'},
              {label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)', format: 'count'},
              {label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)', format: 'count'},
              {label: isEn ? 'Weekly (W)' : 'সাপ্তাহিক (W)', format: 'count'},
              {label: isEn ? 'Paid Leave (L)' : 'সবেতন ছুটি (L)', format: 'count'},
              {label: isEn ? 'Public Hol. (G)' : 'সরকারি ছুটি (G)', format: 'count'},
              {label: isEn ? 'Effective Present' : 'কার্যকর উপস্থিতি', format: 'hours'},
              {label: isEn ? 'Late Days' : 'বিলম্বিত দিন', format: 'count'},
              {label: isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)', format: 'count'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.presentDays,
              r.absentDays,
              r.halfDays,
              r.weeklyHolidayDays,
              r.paidLeaveDays,
              r.publicHolidayDays,
              r.effectivePresentDays,
              r.lateDays || 0,
              r.totalLateMinutes || 0,
              round2(r.totalRegularOtHours + r.totalHolidayOtHours),
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.p,
              totals.a,
              totals.h,
              totals.w,
              totals.l,
              totals.g,
              totals.eff,
              totals.lateDays,
              totals.lateMins,
              totals.ot,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'ot': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              regHr: round2(acc.regHr + r.totalRegularOtHours),
              regAmt: round2(acc.regAmt + r.regularOtAmount),
              holHr: round2(acc.holHr + r.totalHolidayOtHours),
              holAmt: round2(acc.holAmt + r.holidayOtAmount),
              totAmt: round2(acc.totAmt + r.totalOtAmount),
            }),
            {regHr: 0, regAmt: 0, holHr: 0, holAmt: 0, totAmt: 0}
          );
          return {
            title: isEn
              ? 'Monthly Overtime (OT) Report'
              : 'মাসিক ওভারটাইম (OT) রিপোর্ট',
            sheetName: 'Overtime Report',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Reg. OT (hrs)' : 'নিয়মিত OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Reg. Rate' : 'নিয়মিত OT হার', format: 'money'},
              {label: isEn ? 'Reg. OT Amount' : 'নিয়মিত OT টাকা', format: 'money'},
              {label: isEn ? 'Hol. OT (hrs)' : 'ছুটির OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Hol. Rate' : 'ছুটির OT হার', format: 'money'},
              {label: isEn ? 'Hol. OT Amount' : 'ছুটির OT টাকা', format: 'money'},
              {label: isEn ? 'Total OT Amount' : 'মোট OT টাকা', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.totalRegularOtHours,
              r.regularOtRate,
              r.regularOtAmount,
              r.totalHolidayOtHours,
              r.holidayOtRate,
              r.holidayOtAmount,
              r.totalOtAmount,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.regHr,
              '',
              totals.regAmt,
              totals.holHr,
              '',
              totals.holAmt,
              totals.totAmt,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'bonus': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              att: round2(acc.att + r.attendanceBonus),
              fest: round2(acc.fest + r.festivalBonus),
              prod: round2(acc.prod + r.productionBonus),
              night: round2(acc.night + r.nightAllowance),
              other: round2(acc.other + r.otherBonus),
              tot: round2(acc.tot + r.totalBonus),
            }),
            {att: 0, fest: 0, prod: 0, night: 0, other: 0, tot: 0}
          );
          return {
            title: isEn ? 'Bonus & Night Allowance Report' : 'বোনাস ও নাইট ভাতা রিপোর্ট',
            sheetName: 'Bonus & Allowance',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস', format: 'money'},
              {label: isEn ? 'Festival Bonus' : 'উৎসব বোনাস', format: 'money'},
              {label: isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস', format: 'money'},
              {label: isEn ? 'Night Allowance' : 'নাইট ভাতা', format: 'money'},
              {label: isEn ? 'Other Bonus' : 'অন্যান্য বোনাস', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.attendanceBonus,
              r.festivalBonus,
              r.productionBonus,
              r.nightAllowance,
              r.otherBonus,
              r.totalBonus,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              totals.att,
              totals.fest,
              totals.prod,
              totals.night,
              totals.other,
              totals.tot,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'deduction': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              abs: round2(acc.abs + r.effectiveAbsentDays),
              attDed: round2(acc.attDed + r.attendanceDeduction),
              othDed: round2(acc.othDed + r.otherDeduction),
              loanDed: round2(acc.loanDed + (r.loanDeduction || 0)),
              lateDed: round2(acc.lateDed + (r.latePenaltyAmount || 0)),
              recDed: round2(acc.recDed + (r.recurringDeduction || 0)),
              taxDed: round2(acc.taxDed + (r.taxDeduction || 0)),
              pfDed: round2(acc.pfDed + (r.pfEmployeeDeduction || 0)),
              totDed: round2(acc.totDed + r.totalDeduction),
            }),
            {abs: 0, attDed: 0, othDed: 0, loanDed: 0, lateDed: 0, recDed: 0, taxDed: 0, pfDed: 0, totDed: 0}
          );
          return {
            title: isEn
              ? 'Absence, Loan, Tax, PF & Other Deduction Report'
              : 'অনুপস্থিতি, লোন, আয়কর, PF ও অন্যান্য কর্তন রিপোর্ট',
            sheetName: 'Deduction Report',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Effective Absent (days)' : 'কার্যকর অনুপস্থিতি (দিন)', format: 'hours'},
              {label: isEn ? 'Attendance Deduction' : 'হাজিরা কর্তন', format: 'money'},
              {label: isEn ? 'Late Penalty' : 'লেইট পেনাল্টি', format: 'money'},
              {label: isEn ? 'Other Deduction' : 'অন্যান্য কর্তন', format: 'money'},
              {label: isEn ? 'Recurring Ded.' : 'স্থায়ী কর্তন', format: 'money'},
              {label: isEn ? 'Loan EMI' : 'অগ্রিম / লোন', format: 'money'},
              {label: isEn ? 'Tax / TDS' : 'আয়কর (TDS)', format: 'money'},
              {label: isEn ? 'PF (Emp)' : 'PF (কর্মী)', format: 'money'},
              {label: isEn ? 'Deduction Note' : 'কর্তন নোট', format: 'text'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.effectiveAbsentDays,
              r.attendanceDeduction,
              r.latePenaltyAmount || 0,
              r.otherDeduction,
              r.recurringDeduction || 0,
              r.loanDeduction || 0,
              r.taxDeduction || 0,
              r.pfEmployeeDeduction || 0,
              r.deductionNote || '—',
              r.totalDeduction,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.abs,
              totals.attDed,
              totals.lateDed,
              totals.othDed,
              totals.recDed,
              totals.loanDed,
              totals.taxDed,
              totals.pfDed,
              '',
              totals.totDed,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'compliance': {
          const flaggedCount = filteredCompliance.filter((c) => c.hasAnyFlag).length;
          return {
            title: isEn
              ? 'Labor Law & Compliance Audit Report'
              : 'বাংলাদেশ শ্রম আইন ও কমপ্লায়েন্স অডিট রিপোর্ট',
            sheetName: 'Compliance Audit',
            columns: [
              {label: isEn ? 'ID & Punch Card' : 'আইডি ও পাঞ্চ কার্ড', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Age & Blood Group' : 'বয়স ও রক্ত', format: 'text'},
              {label: isEn ? 'Nominee & Relation' : 'নমিনি ও সম্পর্ক', format: 'text'},
              {label: isEn ? 'Emergency Contact' : 'জরুরি যোগাযোগ', format: 'text'},
              {label: isEn ? 'Absent (days)' : 'অনুপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Audit Observation' : 'অডিট পর্যবেক্ষণ', format: 'text'},
            ],
            rows: filteredCompliance.map((c) => {
              const e = c.employee;
              const ageBlood = isEn
                ? `${c.age !== null ? `${c.age} yrs` : 'No DOB'} · ${e.bloodGroup || '—'}`
                : `${c.age !== null ? `${c.age} বছর` : 'বয়স নেই'} · ${e.bloodGroup || '—'}`;
              const nominee = e.nomineeName
                ? `${e.nomineeName} (${e.nomineeRelation || '—'})`
                : isEn
                  ? 'Incomplete'
                  : 'অসম্পূর্ণ';
              const emergency = e.emergencyContactMobile
                ? `${e.emergencyContactName || ''} (${e.emergencyContactMobile})`
                : isEn
                  ? 'Incomplete'
                  : 'অসম্পূর্ণ';
              return [
                `${e.employeeId}${e.punchCardId ? ` · ${e.punchCardId}` : ''}`,
                e.name,
                ageBlood,
                nominee,
                emergency,
                c.salaryRow?.effectiveAbsentDays ?? 0,
                c.totalOtHours,
                c.statusSummary,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredCompliance.length} staff` : `${filteredCompliance.length} জন`,
              '',
              '',
              '',
              round2(
                filteredCompliance.reduce(
                  (s, c) => s + (c.salaryRow?.effectiveAbsentDays ?? 0),
                  0
                )
              ),
              round2(filteredCompliance.reduce((s, c) => s + c.totalOtHours, 0)),
              isEn
                ? `Flags / Missing: ${flaggedCount} staff`
                : `সতর্কতা/বাকি: ${flaggedCount} জন`,
            ],
            rowEmployeeIds: filteredCompliance.map((c) => c.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'multi-month': {
          const totals = multiMonthRows.reduce(
            (acc, m) => ({
              gross: round2(acc.gross + m.totalGross),
              otHr: round2(acc.otHr + m.totalOtHours),
              otAmt: round2(acc.otAmt + m.totalOtAmount),
              bonus: round2(acc.bonus + m.totalBonus),
              ded: round2(acc.ded + m.totalDeduction),
              net: round2(acc.net + m.totalNetPayable),
            }),
            {gross: 0, otHr: 0, otAmt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Multi-Month Salary & OT Comparison Report'
              : 'বহু-মাসের বেতন ও OT তুলনামূলক রিপোর্ট',
            sheetName: 'Multi-Month Comparison',
            columns: [
              {label: isEn ? 'Month & Year' : 'মাস ও বছর', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Active Staff' : 'সক্রিয় কর্মী', format: 'count'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Total OT Amount' : 'মোট OT টাকা', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Total Net Salary' : 'মোট নিট বেতন', format: 'money'},
              {label: isEn ? 'vs Prev. Month' : 'পূর্ব মাসের তুলনা', format: 'signed-money'},
            ],
            rows: multiMonthRows.map((m) => [
              formatMonthLabel(m.year, m.month, settings.language),
              m.isLocked
                ? m.isSnapshotFrozen
                  ? isEn
                    ? 'Locked (Snapshot)'
                    : 'লককৃত (স্ন্যাপশট)'
                  : isEn
                    ? 'Locked'
                    : 'লক করা (Locked)'
                : isEn
                  ? 'Open'
                  : 'খোলা (Open)',
              m.activeWorkers,
              m.totalGross,
              m.totalOtHours,
              m.totalOtAmount,
              m.totalBonus,
              m.totalDeduction,
              m.totalNetPayable,
              m.netChangeFromPrev ?? (isEn ? 'First Month' : 'প্রথম মাস'),
            ]),
            totalsRow:
              multiMonthRows.length > 0
                ? [
                    isEn ? `Total ${multiMonthRows.length} months` : `মোট ${multiMonthRows.length} মাস`,
                    '',
                    '',
                    totals.gross,
                    totals.otHr,
                    totals.otAmt,
                    totals.bonus,
                    totals.ded,
                    totals.net,
                    '',
                  ]
                : undefined,
          };
        }

        case 'employee-history': {
          const totals = historyRows.reduce(
            (acc, h) => ({
              pres: round2(acc.pres + h.effectivePresentDays),
              abs: round2(acc.abs + h.effectiveAbsentDays),
              ot: round2(acc.ot + h.totalOtAmount),
              bonus: round2(acc.bonus + h.totalBonus),
              ded: round2(acc.ded + h.totalDeduction),
              net: round2(acc.net + h.netSalary),
            }),
            {pres: 0, abs: 0, ot: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? `Employee Multi-Month Salary History (${historyEmpId})`
              : `শ্রমিকের বহু-মাসের বেতন ইতিহাস (${historyEmpId})`,
            sheetName: 'Employee History',
            columns: [
              {label: isEn ? 'Month & Year' : 'মাস ও বছর', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Present (days)' : 'উপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Absent (days)' : 'অনুপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Gross Salary' : 'Gross বেতন', format: 'money'},
              {label: isEn ? 'Total OT' : 'মোট OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Salary' : 'নিট বেতন', format: 'money'},
            ],
            rows: historyRows.map((h) => [
              formatMonthLabel(h.year, h.month, settings.language),
              h.isLocked
                ? h.isSnapshotFrozen
                  ? isEn
                    ? 'Locked (Snapshot)'
                    : 'লককৃত (স্ন্যাপশট)'
                  : isEn
                    ? 'Locked'
                    : 'লককৃত'
                : isEn
                  ? 'Open'
                  : 'খোলা',
              h.effectivePresentDays,
              h.effectiveAbsentDays,
              h.grossSalary,
              h.totalOtAmount,
              h.totalBonus,
              h.totalDeduction,
              h.netSalary,
            ]),
            totalsRow:
              historyRows.length > 0
                ? [
                    isEn ? `Total ${historyRows.length} months` : `মোট ${historyRows.length} মাস`,
                    '',
                    totals.pres,
                    totals.abs,
                    '',
                    totals.ot,
                    totals.bonus,
                    totals.ded,
                    totals.net,
                  ]
                : undefined,
          };
        }

        case 'employee-directory': {
          return {
            title: isEn
              ? 'Complete Employee Directory (Punch Card, Blood Group, Nominee & Contacts)'
              : 'পূর্ণাঙ্গ শ্রমিক ডিরেক্টরি (পাঞ্চ কার্ড, রক্ত, নমিনি ও ঠিকানাসহ)',
            sheetName: 'Worker Directory',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Punch Card' : 'পাঞ্চ কার্ড', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Category' : 'বিভাগ', format: 'text'},
              {label: isEn ? 'Gender & Blood' : 'লিঙ্গ ও রক্ত', format: 'text'},
              {label: isEn ? 'Date of Birth' : 'জন্ম তারিখ', format: 'text'},
              {label: isEn ? 'Mobile' : 'মোবাইল', format: 'text'},
              {label: isEn ? 'NID Number' : 'NID নম্বর', format: 'text'},
              {label: isEn ? 'Nominee & Emergency' : 'নমিনি ও জরুরি', format: 'text'},
              {label: isEn ? 'Dept & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Shift & Grade' : 'শিফট ও গ্রেড', format: 'text'},
              {label: isEn ? 'Joined & Status' : 'যোগদান ও অবস্থা', format: 'text'},
            ],
            rows: filteredEmployees.map((e) => {
              const catInfo = STAFF_CATEGORY_LABELS[normalizeStaffCategory(e.staffCategory)];
              const sh = e.defaultShiftId ? shiftById.get(e.defaultShiftId) : null;
              const gr = e.salaryGradeId ? gradeById.get(e.salaryGradeId) : null;
              return [
                e.employeeId,
                e.punchCardId || '—',
                e.name,
                isEn ? catInfo.en : catInfo.bn,
                `${e.gender || '—'} · ${e.bloodGroup || '—'}`,
                e.dob || '—',
                e.mobile || '—',
                e.nidNumber || '—',
                `${e.nomineeName || '—'} / ${e.emergencyContactMobile || '—'}`,
                `${e.department} · ${e.designation}`,
                `${sh ? `[${sh.code}] ${sh.name}` : '—'} · ${gr ? gr.gradeName : isEn ? 'Custom' : 'কাস্টম'}`,
                `${e.joiningDate} · ${e.status}`,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredEmployees.length} staff` : `${filteredEmployees.length} জন`,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
            ],
            rowEmployeeIds: filteredEmployees.map((e) => e.employeeId),
            idColIndex: 0,
            nameColIndex: 2,
          };
        }
    default:
      return null;
  }
}
