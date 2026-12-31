import {
  diffDaysInclusive,
  toYmdLocal,
  type ReportTab,
  type ReportTableDataset,
  type ReportDatasetContext,
} from '../reportTypes';
import {formatBDT, formatMonthLabel} from '../../../shared/formatters';
import {
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  round2,
  STAFF_CATEGORY_LABELS,
  type Employee,
  type EmployeeDocumentType,
} from '../../../shared/payrollEngine';

export function buildHrComplianceReportDataset(
  tab: ReportTab,
  ctx: ReportDatasetContext
): ReportTableDataset | null {
  const {
    settings,
    monthConfig,
    isEn,
    employees,
    filteredEmployees,
    filteredSalaryRows,
    paymentMethods,
    paymentMethodById,
    disbursementByEmpId,
    docSummaryByEmpId,
    employeeById,
    salaryRowByEmpId,
    shiftById,
    pfLedgerAggByEmpId,
    filteredLeaveRequests,
    filteredLoans,
    loans,
    filteredIncrements,
    filteredSettlements,
    settlements,
    filteredRecurringItems,
    filteredSalaryArrears,
    pfReportFilter,
    tdsFilter,
    tdsViewMode,
    tdsYtdData,
    tdsFromMonth,
    tdsToMonth,
    docAuditFilter,
    contractFilter,
    disbReconFilter,
    orgGroupMode,
    recArrMode,
    turnoverMode,
    otAuditFilter,
    matchesEmpFilters,
  } = ctx;

  switch (tab) {
        case 'leave-register': {
          const totalDaysSum = round2(
            filteredLeaveRequests.reduce((acc, r) => acc + (Number(r.totalDays) || 0), 0)
          );
          return {
            title: isEn
              ? `Leave Register (${monthConfig.year})`
              : `ছুটির নিবন্ধন রিপোর্ট (${monthConfig.year})`,
            sheetName: 'Leave Register',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Type' : 'ছুটির ধরন', format: 'text'},
              {label: isEn ? 'Dates' : 'তারিখ', format: 'text'},
              {label: isEn ? 'Working Days' : 'কর্মদিবস', format: 'hours'},
              {label: isEn ? 'Mode' : 'ধরন', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Reason' : 'কারণ', format: 'text'},
            ],
            rows: filteredLeaveRequests.map((r) => {
              const emp = employeeById.get(r.employeeId);
              return [
                r.employeeId,
                emp?.name || r.employeeName || r.employeeId,
                emp?.department || r.department || '—',
                r.leaveType.toUpperCase(),
                r.startDate === r.endDate ? r.startDate : `${r.startDate} → ${r.endDate}`,
                r.totalDays,
                r.isHalfDay ? (isEn ? 'Half-Day (0.5)' : 'অর্ধদিবস (০.৫)') : (isEn ? 'Full Day' : 'পূর্ণ দিন'),
                r.status.toUpperCase(),
                r.reason || '—',
              ];
            }),
            totalsRow:
              filteredLeaveRequests.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredLeaveRequests.length} requests` : `${filteredLeaveRequests.length} টি আবেদন`,
                    '',
                    '',
                    '',
                    totalDaysSum,
                    '',
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredLeaveRequests.map((r) => r.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'loan-ledger': {
          const totals = filteredLoans.reduce(
            (acc, l) => ({
              principal: round2(acc.principal + Number(l.principalAmount || 0)),
              emi: round2(acc.emi + Number(l.monthlyInstallment || 0)),
              paid: round2(acc.paid + Number(l.paidAmount || 0)),
              remaining: round2(acc.remaining + Number(l.remainingBalance || 0)),
            }),
            {principal: 0, emi: 0, paid: 0, remaining: 0}
          );
          return {
            title: isEn
              ? 'Employee Advance & Loan EMI Ledger'
              : 'অগ্রিম বেতন ও লোন কিস্তি লেজার',
            sheetName: 'Loan Ledger',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Type' : 'ধরন', format: 'text'},
              {label: isEn ? 'Start Month' : 'শুরুর মাস', format: 'text'},
              {label: isEn ? 'Principal' : 'মূল টাকা', format: 'money'},
              {label: isEn ? 'Monthly EMI' : 'মাসিক কিস্তি', format: 'money'},
              {label: isEn ? 'Paid' : 'পরিশোধিত', format: 'money'},
              {label: isEn ? 'Remaining' : 'বাকি টাকা', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredLoans.map((l) => {
              const emp = employeeById.get(l.employeeId);
              return [
                l.employeeId,
                emp?.name || l.employeeName || l.employeeId,
                emp?.department || l.department || '—',
                l.loanType === 'advance' ? (isEn ? 'Advance' : 'অগ্রিম') : (isEn ? 'Loan' : 'লোন'),
                l.startMonthKey,
                l.principalAmount,
                l.monthlyInstallment,
                l.paidAmount,
                l.remainingBalance,
                l.status.toUpperCase(),
              ];
            }),
            totalsRow:
              filteredLoans.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredLoans.length} loans` : `${filteredLoans.length} টি`,
                    '',
                    '',
                    '',
                    totals.principal,
                    totals.emi,
                    totals.paid,
                    totals.remaining,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredLoans.map((l) => l.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'increment-history': {
          const totalDelta = round2(
            filteredIncrements.reduce((acc, inc) => acc + (Number(inc.newGross) - Number(inc.prevGross)), 0)
          );
          return {
            title: isEn
              ? 'Salary Increment, Promotion & Transfer Register'
              : 'বেতন বৃদ্ধি, পদোন্নতি ও বদলির ইতিহাস রিপোর্ট',
            sheetName: 'Increment History',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Effective Date' : 'কার্যকর তারিখ', format: 'text'},
              {label: isEn ? 'Change Type' : 'পরিবর্তনের ধরন', format: 'text'},
              {label: isEn ? 'Designation' : 'পদবি', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Prev Gross' : 'পূর্বের গ্রস', format: 'money'},
              {label: isEn ? 'New Gross' : 'নতুন গ্রস', format: 'money'},
              {label: isEn ? 'Net Change' : 'গ্রস পরিবর্তন', format: 'signed-money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredIncrements.map((inc) => {
              const emp = employeeById.get(inc.employeeId);
              const delta = round2(Number(inc.newGross) - Number(inc.prevGross));
              return [
                inc.employeeId,
                emp?.name || inc.employeeName || inc.employeeId,
                inc.effectiveDate,
                inc.changeType.toUpperCase(),
                inc.prevDesignation === inc.newDesignation
                  ? inc.newDesignation
                  : `${inc.prevDesignation} → ${inc.newDesignation}`,
                inc.prevDepartment === inc.newDepartment
                  ? inc.newDepartment
                  : `${inc.prevDepartment} → ${inc.newDepartment}`,
                inc.prevGross,
                inc.newGross,
                delta,
                (inc.status || 'applied').toUpperCase(),
              ];
            }),
            totalsRow:
              filteredIncrements.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredIncrements.length} records` : `${filteredIncrements.length} টি রেকর্ড`,
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    totalDelta,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredIncrements.map((inc) => inc.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'ff-settlements': {
          const totals = filteredSettlements.reduce(
            (acc, s) => ({
              proRata: round2(acc.proRata + Number(s.proRataGross || 0)),
              leave: round2(acc.leave + Number(s.leaveEncashmentAmount || 0)),
              benefit: round2(acc.benefit + Number(s.serviceBenefitAmount || 0)),
              loan: round2(acc.loan + Number(s.loanRecoveryAmount || 0)),
              net: round2(acc.net + Number(s.netPayable || 0)),
            }),
            {proRata: 0, leave: 0, benefit: 0, loan: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Full & Final (F&F) Settlement Register'
              : 'চূড়ান্ত হিসাব (F&F Settlement) নিবন্ধন',
            sheetName: 'FF Settlements',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Separation' : 'কারণ', format: 'text'},
              {label: isEn ? 'Last Working Day' : 'শেষ কর্মদিবস', format: 'text'},
              {label: isEn ? 'Pro-Rata Gross' : 'আনুপাতিক বেতন', format: 'money'},
              {label: isEn ? 'Leave Encash' : 'ছুটি নগদায়ন', format: 'money'},
              {label: isEn ? 'Service Benefit' : 'সার্ভিস বেনিফিট', format: 'money'},
              {label: isEn ? 'Loan Recovery' : 'লোন সমন্বয়', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রাপ্য', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredSettlements.map((s) => [
              s.employeeId,
              s.employeeName,
              s.department,
              s.separationType.toUpperCase(),
              s.lastWorkingDay,
              s.proRataGross,
              s.leaveEncashmentAmount,
              s.serviceBenefitAmount,
              s.loanRecoveryAmount,
              s.netPayable,
              s.status.toUpperCase(),
            ]),
            totalsRow:
              filteredSettlements.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredSettlements.length} exits` : `${filteredSettlements.length} জন`,
                    '',
                    '',
                    '',
                    totals.proRata,
                    totals.leave,
                    totals.benefit,
                    totals.loan,
                    totals.net,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredSettlements.map((s) => s.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'pf-statement': {
          const rowsSource = filteredEmployees
            .map((emp) => {
              const sRow = salaryRowByEmpId.get(emp.employeeId);
              const ledger = pfLedgerAggByEmpId.get(emp.employeeId) ?? {
                empShare: 0,
                erShare: 0,
                profit: 0,
                payouts: 0,
                entries: 0,
              };
              const monthEmp = sRow?.pfEmployeeDeduction || 0;
              const monthEr = sRow?.pfEmployerContribution || 0;
              const totalBalance = round2(ledger.empShare + ledger.erShare);
              return {
                emp,
                monthEmp,
                monthEr,
                cumEmp: ledger.empShare,
                cumEr: ledger.erShare,
                profit: ledger.profit,
                payouts: ledger.payouts,
                totalBalance,
                entries: ledger.entries,
              };
            })
            .filter((item) => {
              if (pfReportFilter === 'ENROLLED') return item.emp.isPfEnrolled !== false;
              if (pfReportFilter === 'WITH_BALANCE') {
                return item.totalBalance !== 0 || item.monthEmp > 0 || item.entries > 0;
              }
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              monthEmp: round2(acc.monthEmp + item.monthEmp),
              monthEr: round2(acc.monthEr + item.monthEr),
              cumEmp: round2(acc.cumEmp + item.cumEmp),
              cumEr: round2(acc.cumEr + item.cumEr),
              profit: round2(acc.profit + item.profit),
              payouts: round2(acc.payouts + item.payouts),
              totalBalance: round2(acc.totalBalance + item.totalBalance),
            }),
            {monthEmp: 0, monthEr: 0, cumEmp: 0, cumEr: 0, profit: 0, payouts: 0, totalBalance: 0}
          );

          return {
            title: isEn
              ? 'Provident Fund (PF) Statement & Cumulative Ledger'
              : 'প্রভিডেন্ট ফান্ড (PF) স্টেটমেন্ট ও সঞ্চিত লেজার',
            sheetName: 'PF Statement',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'PF Member ID' : 'PF মেম্বার আইডি', format: 'text'},
              {label: isEn ? 'PF Join Date' : 'PF শুরুর তারিখ', format: 'text'},
              {label: isEn ? 'PF Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Month Emp PF' : 'চলতি মাস (কর্মী)', format: 'money'},
              {label: isEn ? 'Month Er PF' : 'চলতি মাস (প্রতিষ্ঠান)', format: 'money'},
              {label: isEn ? 'Net Emp Share' : 'নিট কর্মী অংশ', format: 'money'},
              {label: isEn ? 'Net Er Share' : 'নিট প্রতিষ্ঠান অংশ', format: 'money'},
              {label: isEn ? 'Profit / Interest' : 'মুনাফা / সুদ', format: 'money'},
              {label: isEn ? 'Withdrawals / F&F' : 'উত্তোলন / F&F', format: 'money'},
              {label: isEn ? 'Total PF Balance' : 'মোট PF ব্যালেন্স', format: 'money'},
            ],
            rows: rowsSource.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              item.emp.department,
              item.emp.pfMemberId || '—',
              item.emp.pfJoinDate || item.emp.joiningDate || '—',
              item.emp.status === 'Inactive'
                ? isEn
                  ? 'Inactive'
                  : 'নিষ্ক্রিয়'
                : item.emp.isPfEnrolled !== false
                  ? isEn
                    ? 'Enrolled'
                    : 'চালু'
                  : isEn
                    ? 'Exempt'
                    : 'অব্যাহতি',
              item.monthEmp,
              item.monthEr,
              item.cumEmp,
              item.cumEr,
              item.profit,
              item.payouts,
              item.totalBalance,
            ]),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    totals.monthEmp,
                    totals.monthEr,
                    totals.cumEmp,
                    totals.cumEr,
                    totals.profit,
                    totals.payouts,
                    totals.totalBalance,
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'tds-tax': {
          if (tdsViewMode === 'ytd') {
            const rowsSource = (tdsYtdData?.employees || []).filter((e) => {
              if (!matchesEmpFilters(e.employeeId, e.employeeName, e.department)) return false;
              const fullEmp = employeeById.get(e.employeeId);
              if (tdsFilter === 'TAXABLE') return e.totalTaxDeducted > 0;
              if (tdsFilter === 'EXEMPT_OR_NO_TIN') {
                return Boolean(fullEmp?.isTaxExempt) || !e.tinNumber?.trim();
              }
              return true;
            });
            const totals = rowsSource.reduce(
              (acc, e) => ({
                gross: round2(acc.gross + e.totalGross),
                payrollTds: round2(acc.payrollTds + e.payrollTaxTotal),
                ffTds: round2(acc.ffTds + e.settlementTaxTotal),
                totalTds: round2(acc.totalTds + e.totalTaxDeducted),
              }),
              {gross: 0, payrollTds: 0, ffTds: 0, totalTds: 0}
            );
            return {
              title: isEn
                ? `YTD Income Tax (TDS) Summary (${tdsFromMonth} to ${tdsToMonth})`
                : `বাৎসরিক (YTD) আয়কর ও TDS সারসংক্ষেপ (${tdsFromMonth} থেকে ${tdsToMonth})`,
              sheetName: 'TDS YTD Summary',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'e-TIN Number' : 'e-TIN নম্বর', format: 'text'},
                {label: isEn ? 'Tax Zone / Circle' : 'ট্যাক্স জোন / সার্কেল', format: 'text'},
                {label: isEn ? 'YTD Gross' : 'মোট গ্রস আয়', format: 'money'},
                {label: isEn ? 'Payroll YTD TDS' : 'মাসিক বেতন TDS', format: 'money'},
                {label: isEn ? 'F&F Settlement TDS' : 'F&F নিষ্পত্তি TDS', format: 'money'},
                {label: isEn ? 'Total YTD TDS' : 'মোট বাৎসরিক TDS', format: 'money'},
              ],
              rows: rowsSource.map((e) => [
                e.employeeId,
                e.employeeName,
                e.department,
                e.tinNumber || '—',
                e.taxZone || '—',
                e.totalGross,
                e.payrollTaxTotal,
                e.settlementTaxTotal,
                e.totalTaxDeducted,
              ]),
              totalsRow:
                rowsSource.length > 0
                  ? [
                      isEn ? 'Total' : 'সর্বমোট',
                      isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                      '',
                      '',
                      '',
                      totals.gross,
                      totals.payrollTds,
                      totals.ffTds,
                      totals.totalTds,
                    ]
                  : undefined,
              rowEmployeeIds: rowsSource.map((e) => e.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const rowsSource = filteredSalaryRows.filter((r) => {
            if (tdsFilter === 'TAXABLE') return (r.taxDeduction || 0) > 0;
            if (tdsFilter === 'EXEMPT_OR_NO_TIN') {
              return Boolean(r.employee.isTaxExempt) || !r.employee.tinNumber?.trim();
            }
            return true;
          });

          const totals = rowsSource.reduce(
            (acc, r) => {
              const monthlyTds = r.taxDeduction || 0;
              return {
                gross: round2(acc.gross + r.grossSalary),
                monthlyTds: round2(acc.monthlyTds + monthlyTds),
                annualEst: round2(acc.annualEst + monthlyTds * 12),
              };
            },
            {gross: 0, monthlyTds: 0, annualEst: 0}
          );

          return {
            title: isEn
              ? 'Income Tax (TDS) & e-TIN Deduction Statement'
              : 'আয়কর (TDS) ও e-TIN কর্তন স্টেটমেন্ট',
            sheetName: 'TDS Tax Statement',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'e-TIN Number' : 'e-TIN নম্বর', format: 'text'},
              {label: isEn ? 'Tax Zone / Circle' : 'ট্যাক্স জোন / সার্কেল', format: 'text'},
              {label: isEn ? 'Tax Mode' : 'ট্যাক্স অবস্থা', format: 'text'},
              {label: isEn ? 'Gross Salary' : 'গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Monthly TDS' : 'মাসিক TDS', format: 'money'},
              {label: isEn ? 'Est. Annual TDS' : 'আনুমানিক বাৎসরিক TDS', format: 'money'},
            ],
            rows: rowsSource.map((r) => {
              const e = r.employee;
              const monthlyTds = r.taxDeduction || 0;
              const modeLabel = e.isTaxExempt
                ? isEn
                  ? 'Tax Exempt'
                  : 'ট্যাক্স অব্যাহতি'
                : e.monthlyTaxOverride !== null && e.monthlyTaxOverride !== undefined
                  ? isEn
                    ? 'Manual Override'
                    : 'ম্যানুয়াল নির্ধারিত'
                  : monthlyTds > 0
                    ? isEn
                      ? 'Auto Slab'
                      : 'অটো স্ল্যাব'
                    : isEn
                      ? 'Below Threshold'
                      : 'সীমার নিচে';
              return [
                e.employeeId,
                e.name,
                e.department,
                e.tinNumber || '—',
                e.taxZone || '—',
                modeLabel,
                r.grossSalary,
                monthlyTds,
                round2(monthlyTds * 12),
              ];
            }),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    totals.gross,
                    totals.monthlyTds,
                    totals.annualEst,
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'document-audit': {
          const audited = filteredEmployees
            .map((emp) => {
              const summary = docSummaryByEmpId.get(emp.employeeId);
              const totalFiles = summary?.totalCount || 0;
              const types = summary?.docTypes || new Set<EmployeeDocumentType>();
              const hasNidFile = types.has('nid');
              const hasApptFile = types.has('appointment_letter');
              const hasEtinFile = types.has('etin');
              const missingProfile: string[] = [];
              if (!emp.photo) missingProfile.push(isEn ? 'Photo' : 'ছবি');
              if (!emp.nidNumber) missingProfile.push(isEn ? 'NID No.' : 'NID নম্বর');
              if (!emp.mobile) missingProfile.push(isEn ? 'Mobile' : 'মোবাইল');
              if (!emp.bankInfo) missingProfile.push(isEn ? 'Bank/MFS' : 'ব্যাংক/MFS');
              if (!emp.nomineeName || !emp.nomineeMobile) {
                missingProfile.push(isEn ? 'Nominee' : 'নমিনি');
              }
              if (!emp.emergencyContactName || !emp.emergencyContactMobile) {
                missingProfile.push(isEn ? 'Emergency' : 'জরুরি যোগাযোগ');
              }
              const isReady = hasNidFile && hasApptFile && missingProfile.length === 0;
              return {
                emp,
                totalFiles,
                hasNidFile,
                hasApptFile,
                hasEtinFile,
                missingProfile,
                isReady,
              };
            })
            .filter((item) => {
              if (docAuditFilter === 'INCOMPLETE') return !item.isReady;
              if (docAuditFilter === 'NO_FILES') return item.totalFiles === 0;
              if (docAuditFilter === 'READY') return item.isReady;
              return true;
            });

          const uploadedMark = isEn ? 'Uploaded' : 'আপলোড আছে';
          const missingMark = isEn ? 'Missing' : 'বাকি আছে';
          const readyCount = audited.filter((a) => a.isReady).length;

          return {
            title: isEn
              ? 'Employee Document Vault & Onboarding Readiness Audit'
              : 'ডকুমেন্ট ভল্ট ও অনবোর্ডিং প্রোফাইল সম্পূর্ণতা অডিট',
            sheetName: 'Document Audit',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Vault Files' : 'আপলোড ফাইল', format: 'count'},
              {label: isEn ? 'NID Scan' : 'NID স্ক্যান', format: 'text'},
              {label: isEn ? 'Appt. Letter' : 'নিয়োগপত্র', format: 'text'},
              {label: isEn ? 'e-TIN File' : 'e-TIN ফাইল', format: 'text'},
              {label: isEn ? 'Missing Profile Fields' : 'অসম্পূর্ণ প্রোফাইল তথ্য', format: 'text'},
              {label: isEn ? 'Status' : 'প্রস্তুতি অবস্থা', format: 'text'},
            ],
            rows: audited.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              item.emp.department,
              item.totalFiles,
              item.hasNidFile ? uploadedMark : missingMark,
              item.hasApptFile ? uploadedMark : missingMark,
              item.hasEtinFile ? uploadedMark : missingMark,
              item.missingProfile.length > 0
                ? item.missingProfile.join(', ')
                : isEn
                  ? 'All Filled'
                  : 'সব পূরণকৃত',
              item.isReady
                ? isEn
                  ? 'Complete'
                  : 'সম্পূর্ণ'
                : isEn
                  ? 'Pending Items'
                  : 'অসম্পূর্ণ',
            ]),
            totalsRow:
              audited.length > 0
                ? [
                    isEn ? 'Summary' : 'সারসংক্ষেপ',
                    isEn ? `${audited.length} staff` : `${audited.length} জন`,
                    '',
                    audited.reduce((s, a) => s + a.totalFiles, 0),
                    '',
                    '',
                    '',
                    '',
                    isEn
                      ? `Ready: ${readyCount} / ${audited.length}`
                      : `সম্পূর্ণ: ${readyCount} / ${audited.length}`,
                  ]
                : undefined,
            rowEmployeeIds: audited.map((a) => a.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'contract-probation': {
          const todayYmd = toYmdLocal(new Date());
          const empTypeLabel = (type?: string) => {
            switch (type) {
              case 'probation':
                return isEn ? 'Probation' : 'প্রবেশন';
              case 'contractual':
                return isEn ? 'Contractual' : 'চুক্তিভিত্তিক';
              case 'intern':
                return isEn ? 'Intern' : 'ইন্টার্ন';
              case 'part_time':
                return isEn ? 'Part-Time' : 'খণ্ডকালীন';
              case 'daily_wage':
                return isEn ? 'Daily Wage' : 'দৈনিক মজুরি';
              default:
                return isEn ? 'Permanent' : 'স্থায়ী';
            }
          };

          const items = filteredEmployees
            .filter((e) => e.status === 'Active')
            .map((emp) => {
              const type = emp.employmentType || 'permanent';
              const contractDiff = emp.contractEndDate
                ? diffDaysInclusive(todayYmd, emp.contractEndDate)
                : null;
              const confirmDiff = emp.confirmationDate
                ? diffDaysInclusive(todayYmd, emp.confirmationDate)
                : null;

              let alertText = isEn ? 'Active / Regular' : 'সক্রিয় / নিয়মিত';
              let isUrgent = false;

              if (contractDiff !== null) {
                const daysRem = contractDiff - 1;
                if (daysRem < 0) {
                  alertText = isEn
                    ? `Contract Expired (${Math.abs(daysRem)}d ago)`
                    : `চুক্তির মেয়াদ শেষ (${Math.abs(daysRem)} দিন আগে)`;
                  isUrgent = true;
                } else if (daysRem <= 60) {
                  alertText = isEn
                    ? `Contract Ends in ${daysRem}d`
                    : `চুক্তি শেষ হবে ${daysRem} দিনে`;
                  isUrgent = true;
                } else {
                  alertText = isEn
                    ? `Contract Active (${daysRem}d left)`
                    : `চুক্তি সক্রিয় (${daysRem} দিন বাকি)`;
                }
              } else if (type === 'probation') {
                if (confirmDiff !== null) {
                  const daysRem = confirmDiff - 1;
                  if (daysRem < 0) {
                    alertText = isEn
                      ? `Confirmation Overdue (${Math.abs(daysRem)}d)`
                      : `কনফার্মেশন বকেয়া (${Math.abs(daysRem)} দিন)`;
                    isUrgent = true;
                  } else if (daysRem <= 30) {
                    alertText = isEn
                      ? `Confirmation in ${daysRem}d`
                      : `কনফার্মেশন ${daysRem} দিনে`;
                    isUrgent = true;
                  } else {
                    alertText = isEn
                      ? `Probation (${daysRem}d to confirm)`
                      : `প্রবেশন (${daysRem} দিন বাকি)`;
                  }
                } else {
                  alertText = isEn ? 'Probation (No Confirm Date)' : 'প্রবেশন (তারিখ নির্ধারিত নয়)';
                  isUrgent = true;
                }
              } else if (type === 'intern' || type === 'contractual') {
                alertText = isEn ? `${empTypeLabel(type)} (No End Date)` : `${empTypeLabel(type)} (মেয়াদ উল্লেখ নেই)`;
              }

              return {
                emp,
                type,
                contractDiff,
                confirmDiff,
                isUrgent,
                alertText,
              };
            })
            .filter((item) => {
              if (contractFilter === 'PROBATION') return item.type === 'probation';
              if (contractFilter === 'EXPIRING_SOON') return item.isUrgent;
              if (contractFilter === 'ALL_TRACKED') {
                return (
                  item.type !== 'permanent' ||
                  Boolean(item.emp.contractEndDate) ||
                  Boolean(item.emp.confirmationDate)
                );
              }
              return true;
            });

          const urgentCount = items.filter((i) => i.isUrgent).length;

          return {
            title: isEn
              ? 'Probation, Confirmation & Contract Expiry Tracker'
              : 'প্রবেশন, কনফার্মেশন ও চুক্তির মেয়াদ ট্র্যাকার',
            sheetName: 'Contract & Probation',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Dept & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Employment Type' : 'চাকরির ধরন', format: 'text'},
              {label: isEn ? 'Joining Date' : 'যোগদানের তারিখ', format: 'text'},
              {label: isEn ? 'Confirmation Date' : 'কনফার্মেশন তারিখ', format: 'text'},
              {label: isEn ? 'Contract End Date' : 'চুক্তির শেষ তারিখ', format: 'text'},
              {label: isEn ? 'Notice (Days)' : 'নোটিশ (দিন)', format: 'count'},
              {label: isEn ? 'Milestone / Alert' : 'মাইলস্টোন ও সতর্কতা', format: 'text'},
            ],
            rows: items.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              `${item.emp.department} · ${item.emp.designation}`,
              empTypeLabel(item.type),
              item.emp.joiningDate || '—',
              item.emp.confirmationDate || '—',
              item.emp.contractEndDate || '—',
              item.emp.noticePeriodDays ?? '—',
              item.alertText,
            ]),
            totalsRow:
              items.length > 0
                ? [
                    isEn ? 'Summary' : 'সারসংক্ষেপ',
                    isEn ? `${items.length} staff` : `${items.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    isEn
                      ? `Action / Due Soon: ${urgentCount}`
                      : `মনোযোগ প্রয়োজন: ${urgentCount} জন`,
                  ]
                : undefined,
            rowEmployeeIds: items.map((i) => i.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'disbursement-reconciliation': {
          const rowsSource = filteredSalaryRows
            .map((r) => {
              const disb = disbursementByEmpId.get(r.employee.employeeId);
              const resolved = resolveEmployeePaymentDisplay(r.employee, paymentMethods);
              const methodDef = disb?.paymentMethodId
                ? paymentMethodById.get(disb.paymentMethodId)
                : r.employee.paymentMethodId
                  ? paymentMethodById.get(r.employee.paymentMethodId)
                  : undefined;
              const isPaid = disb?.status === 'paid';
              const paidAmount = isPaid
                ? round2((disb?.paidAmount ?? 0) > 0 ? disb!.paidAmount : r.netSalary)
                : 0;
              const remainingDue = round2(Math.max(0, r.netSalary - paidAmount));
              const statusLabel = isPaid
                ? remainingDue > 0
                  ? isEn
                    ? 'Partial Paid'
                    : 'আংশিক পরিশোধিত'
                  : isEn
                    ? 'Paid'
                    : 'পরিশোধিত (Paid)'
                : isEn
                  ? 'Unpaid / Pending'
                  : 'বকেয়া (Unpaid)';
              return {
                r,
                disb,
                channelLabel: methodDef
                  ? isEn
                    ? methodDef.nameEn
                    : methodDef.nameBn || methodDef.nameEn
                  : resolved.category === 'cash'
                    ? isEn
                      ? 'Cash in Hand'
                      : 'নগদ ক্যাশ (Cash)'
                    : resolved.bankOrProvider || (isEn ? resolved.labelEn : resolved.labelBn || resolved.labelEn),
                isPaid,
                paidAmount,
                remainingDue,
                statusLabel,
              };
            })
            .filter((item) => {
              if (disbReconFilter === 'PAID') return item.isPaid;
              if (disbReconFilter === 'UNPAID') return !item.isPaid || item.remainingDue > 0;
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              net: round2(acc.net + item.r.netSalary),
              paid: round2(acc.paid + item.paidAmount),
              due: round2(acc.due + item.remainingDue),
            }),
            {net: 0, paid: 0, due: 0}
          );

          return {
            title: isEn
              ? 'Salary Disbursement & Unpaid Reconciliation Report'
              : 'বেতন বিতরণ ও বকেয়া রিকনসিলিয়েশন রিপোর্ট',
            sheetName: 'Disbursement Recon',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Payment Channel' : 'পেমেন্ট মাধ্যম', format: 'text'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
              {label: isEn ? 'Paid Amount' : 'পরিশোধিত টাকা', format: 'money'},
              {label: isEn ? 'Remaining Due' : 'বকেয়া টাকা', format: 'money'},
              {label: isEn ? 'Payment Date' : 'পেমেন্ট তারিখ', format: 'text'},
              {label: isEn ? 'Reference No.' : 'রেফারেন্স নং', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: rowsSource.map((item) => [
              item.r.employee.employeeId,
              item.r.employee.name,
              item.r.employee.department,
              item.channelLabel,
              item.r.netSalary,
              item.paidAmount,
              item.remainingDue,
              item.disb?.paymentDate || '—',
              item.disb?.referenceNo || '—',
              item.statusLabel,
            ]),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    totals.net,
                    totals.paid,
                    totals.due,
                    '',
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'location-manager': {
          const map = new Map<
            string,
            {
              groupName: string;
              staffCount: number;
              workerCount: number;
              staffCatCount: number;
              officerCount: number;
              basic: number;
              gross: number;
              otAndBonus: number;
              employerPf: number;
              net: number;
            }
          >();

          for (const r of filteredSalaryRows) {
            let groupKey = '';
            if (orgGroupMode === 'location') {
              groupKey =
                r.employee.workLocation?.trim() ||
                (isEn ? 'Unassigned Location / HQ' : 'শাখা অনির্ধারিত');
            } else {
              const mgrId = r.employee.reportingManagerId?.trim();
              if (mgrId) {
                const mgr = employeeById.get(mgrId);
                groupKey = mgr ? `${mgr.name} (${mgr.employeeId})` : mgrId;
              } else {
                groupKey = isEn ? 'Top Level / No Manager' : 'ম্যানেজার অনির্ধারিত';
              }
            }
            const cur = map.get(groupKey) ?? {
              groupName: groupKey,
              staffCount: 0,
              workerCount: 0,
              staffCatCount: 0,
              officerCount: 0,
              basic: 0,
              gross: 0,
              otAndBonus: 0,
              employerPf: 0,
              net: 0,
            };
            const cat = normalizeStaffCategory(r.employee.staffCategory);
            cur.staffCount += 1;
            if (cat === 'worker') cur.workerCount += 1;
            else if (cat === 'staff') cur.staffCatCount += 1;
            else cur.officerCount += 1;
            cur.basic = round2(cur.basic + r.employee.basicSalary);
            cur.gross = round2(cur.gross + r.grossSalary);
            cur.otAndBonus = round2(cur.otAndBonus + r.totalOtAmount + r.totalBonus);
            cur.employerPf = round2(cur.employerPf + (r.pfEmployerContribution || 0));
            cur.net = round2(cur.net + r.netSalary);
            map.set(groupKey, cur);
          }

          const grouped = Array.from(map.values()).sort((a, b) => b.net - a.net);
          const totals = grouped.reduce(
            (acc, g) => ({
              staffCount: acc.staffCount + g.staffCount,
              basic: round2(acc.basic + g.basic),
              gross: round2(acc.gross + g.gross),
              otAndBonus: round2(acc.otAndBonus + g.otAndBonus),
              employerPf: round2(acc.employerPf + g.employerPf),
              net: round2(acc.net + g.net),
            }),
            {staffCount: 0, basic: 0, gross: 0, otAndBonus: 0, employerPf: 0, net: 0}
          );

          return {
            title:
              orgGroupMode === 'location'
                ? isEn
                  ? 'Work Location / Branch Headcount & Cost Report'
                  : 'কর্মস্থল / শাখা-ভিত্তিক জনবল ও বেতন ব্যয় রিপোর্ট'
                : isEn
                  ? 'Reporting Manager Team & Cost Breakdown'
                  : 'রিপোর্টিং ম্যানেজার-ভিত্তিক টিম ও ব্যয় বিশ্লেষণ',
            sheetName: orgGroupMode === 'location' ? 'Location Costing' : 'Manager Costing',
            columns: [
              {
                label:
                  orgGroupMode === 'location'
                    ? isEn
                      ? 'Work Location / Branch'
                      : 'কর্মস্থল / শাখা'
                    : isEn
                      ? 'Reporting Manager'
                      : 'রিপোর্টিং ম্যানেজার',
                format: 'text',
              },
              {label: isEn ? 'Headcount' : 'মোট কর্মী', format: 'count'},
              {label: isEn ? 'W / S / O Split' : 'শ্রমিক/স্টাফ/অফিসার', format: 'text'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'OT + Bonus' : 'OT ও বোনাস', format: 'money'},
              {label: isEn ? 'Employer PF' : 'প্রতিষ্ঠান PF', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: grouped.map((g) => [
              g.groupName,
              g.staffCount,
              `${g.workerCount} / ${g.staffCatCount} / ${g.officerCount}`,
              g.basic,
              g.gross,
              g.otAndBonus,
              g.employerPf,
              g.net,
            ]),
            totalsRow:
              grouped.length > 0
                ? [
                    isEn ? 'Grand Total' : 'সর্বমোট',
                    totals.staffCount,
                    '',
                    totals.basic,
                    totals.gross,
                    totals.otAndBonus,
                    totals.employerPf,
                    totals.net,
                  ]
                : undefined,
          };
        }

        case 'recurring-arrears': {
          if (recArrMode === 'recurring') {
            return {
              title: isEn
                ? 'Recurring Allowances & Deductions Register'
                : 'স্থায়ী (Recurring) ভাতা ও কর্তন নিবন্ধন',
              sheetName: 'Recurring Items',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Type' : 'ধরন', format: 'text'},
                {label: isEn ? 'Item Name' : 'বিবরণ', format: 'text'},
                {label: isEn ? 'Calculation' : 'পদ্ধতি', format: 'text'},
                {label: isEn ? 'Amount / %' : 'পরিমাণ / হার', format: 'text'},
                {label: isEn ? 'Active Period' : 'মেয়াদকাল', format: 'text'},
                {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
                {label: isEn ? 'Note' : 'নোট', format: 'text'},
              ],
              rows: filteredRecurringItems.map((ri) => {
                const emp = employeeById.get(ri.employeeId);
                return [
                  ri.employeeId,
                  emp?.name || ri.employeeName || ri.employeeId,
                  emp?.department || ri.department || '—',
                  ri.itemType === 'allowance'
                    ? isEn
                      ? 'Allowance (+)'
                      : 'ভাতা (+)'
                    : isEn
                      ? 'Deduction (-)'
                      : 'কর্তন (-)',
                  ri.name,
                  ri.calcMode === 'percent_basic'
                    ? isEn
                      ? '% of Basic'
                      : 'বেসিকের %'
                    : isEn
                      ? 'Fixed Amount'
                      : 'নির্দিষ্ট টাকা',
                  ri.calcMode === 'percent_basic'
                    ? `${ri.amount}%`
                    : formatBDT(ri.amount, settings.currency),
                  `${ri.startMonthKey} → ${ri.endMonthKey || (isEn ? 'Ongoing' : 'চলমান')}`,
                  ri.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Paused' : 'বন্ধ',
                  ri.note || '—',
                ];
              }),
              totalsRow:
                filteredRecurringItems.length > 0
                  ? [
                      isEn ? 'Total' : 'সর্বমোট',
                      isEn
                        ? `${filteredRecurringItems.length} items`
                        : `${filteredRecurringItems.length} টি আইটেম`,
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                    ]
                  : undefined,
              rowEmployeeIds: filteredRecurringItems.map((ri) => ri.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const arrearTotal = round2(
            filteredSalaryArrears.reduce((acc, sa) => acc + (Number(sa.amount) || 0), 0)
          );
          return {
            title: isEn
              ? 'Salary Arrears (Pending & Posted) Register'
              : 'বেতনের এরিয়া (Pending ও Posted) নিবন্ধন',
            sheetName: 'Salary Arrears',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Arrear Period' : 'এরিয়া সময়কাল', format: 'text'},
              {label: isEn ? 'Months' : 'মাস', format: 'count'},
              {label: isEn ? 'Target Month' : 'বেতনের মাস', format: 'text'},
              {label: isEn ? 'Arrear Amount' : 'এরিয়া পরিমাণ', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Note' : 'নোট', format: 'text'},
            ],
            rows: filteredSalaryArrears.map((sa) => {
              const emp = employeeById.get(sa.employeeId);
              return [
                sa.employeeId,
                emp?.name || sa.employeeName || sa.employeeId,
                emp?.department || sa.department || '—',
                `${sa.fromDate} → ${sa.toDate}`,
                sa.monthsCount,
                sa.targetMonthKey,
                sa.amount,
                sa.status === 'posted'
                  ? isEn
                    ? 'Posted'
                    : 'পোস্ট হয়েছে'
                  : isEn
                    ? 'Pending'
                    : 'বকেয়া',
                sa.note || '—',
              ];
            }),
            totalsRow:
              filteredSalaryArrears.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn
                      ? `${filteredSalaryArrears.length} records`
                      : `${filteredSalaryArrears.length} টি রেকর্ড`,
                    '',
                    '',
                    '',
                    '',
                    arrearTotal,
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredSalaryArrears.map((sa) => sa.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'turnover-headcount': {
          const settlementExitByEmp = new Map<string, string>();
          for (const st of settlements) {
            if (st.lastWorkingDay) {
              settlementExitByEmp.set(st.employeeId, st.lastWorkingDay);
            }
          }
          const getExitDate = (e: Employee): string => {
            const stDate = settlementExitByEmp.get(e.employeeId);
            if (stDate) return stDate;
            if (e.status === 'Inactive' && e.updatedAt) {
              return e.updatedAt.slice(0, 10);
            }
            return '';
          };
          const selectedYearPrefix = String(monthConfig.year);

          if (turnoverMode === 'by-dept') {
            const deptMap = new Map<
              string,
              {
                department: string;
                active: number;
                inactive: number;
                joinedInYear: number;
                exitedInYear: number;
              }
            >();
            for (const e of filteredEmployees) {
              const d = e.department || (isEn ? 'Unassigned' : 'অনির্ধারিত');
              const cur = deptMap.get(d) ?? {
                department: d,
                active: 0,
                inactive: 0,
                joinedInYear: 0,
                exitedInYear: 0,
              };
              if (e.status === 'Active') cur.active += 1;
              else cur.inactive += 1;
              if ((e.joiningDate || '').startsWith(selectedYearPrefix)) {
                cur.joinedInYear += 1;
              }
              const exitDt = getExitDate(e);
              if (exitDt.startsWith(selectedYearPrefix)) {
                cur.exitedInYear += 1;
              }
              deptMap.set(d, cur);
            }

            const rowsList = Array.from(deptMap.values()).sort((a, b) => b.active - a.active);
            const totals = rowsList.reduce(
              (acc, d) => ({
                active: acc.active + d.active,
                inactive: acc.inactive + d.inactive,
                joined: acc.joined + d.joinedInYear,
                exited: acc.exited + d.exitedInYear,
              }),
              {active: 0, inactive: 0, joined: 0, exited: 0}
            );
            const totalRoster = totals.active + totals.inactive;
            const totalRetention =
              totalRoster > 0 ? `${round2((totals.active / totalRoster) * 100)}%` : '0%';

            return {
              title: isEn
                ? `Department Headcount, Joining & Attrition (${monthConfig.year})`
                : `ডিপার্টমেন্টভিত্তিক জনবল, যোগদান ও বিদায় (${monthConfig.year})`,
              sheetName: 'Headcount & Turnover',
              columns: [
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Active' : 'সক্রিয়', format: 'count'},
                {label: isEn ? 'Inactive' : 'নিষ্ক্রিয়', format: 'count'},
                {label: isEn ? 'Total Roster' : 'মোট রেকর্ড', format: 'count'},
                {
                  label: isEn ? `Joined (${monthConfig.year})` : `যোগদান (${monthConfig.year})`,
                  format: 'count',
                },
                {
                  label: isEn ? `Separated (${monthConfig.year})` : `বিদায় (${monthConfig.year})`,
                  format: 'count',
                },
                {label: isEn ? 'Retention %' : 'ধরে রাখার হার', format: 'text'},
              ],
              rows: rowsList.map((d) => {
                const tot = d.active + d.inactive;
                const ret = tot > 0 ? `${round2((d.active / tot) * 100)}%` : '0%';
                return [
                  d.department,
                  d.active,
                  d.inactive,
                  tot,
                  d.joinedInYear,
                  d.exitedInYear,
                  ret,
                ];
              }),
              totalsRow:
                rowsList.length > 0
                  ? [
                      isEn ? 'Grand Total' : 'সর্বমোট',
                      totals.active,
                      totals.inactive,
                      totalRoster,
                      totals.joined,
                      totals.exited,
                      totalRetention,
                    ]
                  : undefined,
            };
          }

          // By Month (12 months of selectedYear)
          const monthBuckets = Array.from({length: 12}, (_, idx) => {
            const m = idx + 1;
            const mk = `${monthConfig.year}-${String(m).padStart(2, '0')}`;
            let joined = 0;
            let exited = 0;
            for (const e of filteredEmployees) {
              if ((e.joiningDate || '').startsWith(mk)) joined += 1;
              if (getExitDate(e).startsWith(mk)) exited += 1;
            }
            return {
              year: monthConfig.year,
              month: m,
              joined,
              exited,
              net: joined - exited,
            };
          });
          const mTotals = monthBuckets.reduce(
            (acc, b) => ({
              joined: acc.joined + b.joined,
              exited: acc.exited + b.exited,
              net: acc.net + b.net,
            }),
            {joined: 0, exited: 0, net: 0}
          );

          return {
            title: isEn
              ? `Monthly Joining vs Separation Trend (${monthConfig.year})`
              : `মাসিক যোগদান ও বিদায় বিশ্লেষণ (${monthConfig.year})`,
            sheetName: 'Monthly Turnover',
            columns: [
              {label: isEn ? 'Month' : 'মাস', format: 'text'},
              {label: isEn ? 'New Joinings' : 'নতুন যোগদান', format: 'count'},
              {label: isEn ? 'Separations / Exits' : 'বিদায়ী কর্মী', format: 'count'},
              {label: isEn ? 'Net Headcount Change' : 'নিট জনবল পরিবর্তন', format: 'count'},
            ],
            rows: monthBuckets.map((b) => [
              formatMonthLabel(b.year, b.month, settings.language),
              b.joined,
              b.exited,
              b.net > 0 ? `+${b.net}` : b.net,
            ]),
            totalsRow: [
              isEn ? `Total (${monthConfig.year})` : `সর্বমোট (${monthConfig.year})`,
              mTotals.joined,
              mTotals.exited,
              mTotals.net > 0 ? `+${mTotals.net}` : mTotals.net,
            ],
          };
        }

        case 'ot-shift-audit': {
          const rowsSource = filteredSalaryRows
            .map((r) => {
              const cat = normalizeStaffCategory(r.employee.staffCategory);
              const otEligible =
                r.employee.isOvertimeEligible !== undefined
                  ? Boolean(r.employee.isOvertimeEligible)
                  : cat !== 'officer';
              const totalOtHrs = round2(r.totalRegularOtHours + r.totalHolidayOtHours);
              const mismatch = !otEligible && totalOtHrs > 0;
              const sh = r.employee.defaultShiftId
                ? shiftById.get(r.employee.defaultShiftId)
                : null;
              const notes: string[] = [];
              if (mismatch) {
                notes.push(
                  isEn
                    ? 'Non-OT Staff has OT Hours'
                    : 'OT অযোগ্য কর্মীর OT ঘণ্টা রয়েছে'
                );
              }
              if ((r.latePenaltyAmount || 0) > 0) {
                notes.push(
                  isEn
                    ? `Late Penalty (${r.latePenaltyDays}d)`
                    : `লেইট পেনাল্টি (${r.latePenaltyDays} দিন)`
                );
              }
              if ((r.rosterNightShifts || 0) > 0 && r.nightAllowance <= 0) {
                notes.push(
                  isEn ? 'Night Shift (No Allowance)' : 'নাইট শিফট (ভাতা প্রযোজ্য নয়)'
                );
              }
              return {
                r,
                cat,
                otEligible,
                totalOtHrs,
                mismatch,
                shiftLabel: sh ? `[${sh.code}] ${sh.name}` : isEn ? 'Default' : 'সাধারণ',
                auditNote:
                  notes.length > 0
                    ? notes.join(' · ')
                    : isEn
                      ? 'Normal'
                      : 'স্বাভাবিক',
              };
            })
            .filter((item) => {
              if (otAuditFilter === 'INELIGIBLE_WITH_OT') return item.mismatch;
              if (otAuditFilter === 'OT_LOGGED') return item.totalOtHrs > 0;
              if (otAuditFilter === 'NIGHT_OR_LATE') {
                return (
                  (item.r.rosterNightShifts || 0) > 0 ||
                  item.r.nightAllowance > 0 ||
                  (item.r.lateDays || 0) > 0
                );
              }
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              otHrs: round2(acc.otHrs + item.totalOtHrs),
              otAmt: round2(acc.otAmt + item.r.totalOtAmount),
              nightShifts: acc.nightShifts + (item.r.rosterNightShifts || 0),
              nightAmt: round2(acc.nightAmt + item.r.nightAllowance),
              lateDays: acc.lateDays + (item.r.lateDays || 0),
              latePen: round2(acc.latePen + (item.r.latePenaltyAmount || 0)),
            }),
            {otHrs: 0, otAmt: 0, nightShifts: 0, nightAmt: 0, lateDays: 0, latePen: 0}
          );

          return {
            title: isEn
              ? 'OT Eligibility, Night Shift & Late Penalty Audit'
              : 'OT যোগ্যতা, নাইট শিফট ও লেইট পেনাল্টি বিশ্লেষণ',
            sheetName: 'OT & Shift Audit',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Category & Dept' : 'বিভাগ ও ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Duty Shift' : 'ডিউটি শিফট', format: 'text'},
              {label: isEn ? 'OT Eligible' : 'OT প্রযোজ্য', format: 'text'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'OT Amount' : 'OT টাকা', format: 'money'},
              {label: isEn ? 'Night Shifts' : 'নাইট শিফট', format: 'count'},
              {label: isEn ? 'Night Allow.' : 'নাইট ভাতা', format: 'money'},
              {label: isEn ? 'Late Days' : 'বিলম্ব দিন', format: 'count'},
              {label: isEn ? 'Late Penalty' : 'লেইট পেনাল্টি', format: 'money'},
              {label: isEn ? 'Audit Note' : 'পর্যবেক্ষণ', format: 'text'},
            ],
            rows: rowsSource.map((item) => {
              const catInfo = STAFF_CATEGORY_LABELS[item.cat];
              return [
                item.r.employee.employeeId,
                item.r.employee.name,
                `${isEn ? catInfo.en : catInfo.bn} · ${item.r.employee.department}`,
                item.shiftLabel,
                item.otEligible ? (isEn ? 'Yes' : 'হ্যাঁ') : isEn ? 'No' : 'না',
                item.totalOtHrs,
                item.r.totalOtAmount,
                item.r.rosterNightShifts || 0,
                item.r.nightAllowance,
                item.r.lateDays || 0,
                item.r.latePenaltyAmount || 0,
                item.auditNote,
              ];
            }),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    totals.otHrs,
                    totals.otAmt,
                    totals.nightShifts,
                    totals.nightAmt,
                    totals.lateDays,
                    totals.latePen,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }
    default:
      return null;
  }
}
