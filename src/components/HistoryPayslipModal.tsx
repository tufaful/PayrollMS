import {ArrowLeft, ArrowRight, CheckCircle2, Clock, Printer, Receipt, X} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {formatAmountInWords, formatBDT, formatHours, formatMonthLabel} from '../shared/formatters';
import {
  resolveEmployeePaymentDisplay,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type MonthConfig,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type SalaryArrear,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import {triggerPrintPdf} from '../utils/exportUtils';
import {
  computeEmployeePayslipExtras,
  formatPayPeriodLabel,
  formatPrintTimestamp,
  getAttendanceBonusSourceLabel,
  getDeductionBasisLabel,
  getEmploymentTypeLabel,
  getOtFormulaLabel,
  getShortVerificationCode,
  getStaffCategoryLabel,
  loadSavedCustomization,
  PayslipQrCode,
  type PayslipYtdSummary,
} from './payslipHelpers';

export interface HistoryPayslipDisbursement {
  status: 'paid' | 'unpaid';
  paidAmount?: number;
  paymentDate: string;
  referenceNo: string;
  companyAccountLabel?: string;
  note?: string;
}

export interface HistoryPayslipItem extends CalculatedSalaryRow {
  monthKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  disbursement?: HistoryPayslipDisbursement | null;
}

interface HistoryPayslipModalProps {
  employee: Employee;
  item: HistoryPayslipItem;
  settings: AppSettings;
  paymentMethods?: PaymentMethodDefinition[];
  monthConfig?: MonthConfig | null;
  leaveBalance?: EmployeeLeaveBalance | null;
  loans?: EmployeeLoan[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  onBack: () => void;
  onClose: () => void;
  onOpenPayslip?: (employeeId: string, year?: number, month?: number) => void;
}

export default function HistoryPayslipModal({
  employee,
  item: s,
  settings,
  paymentMethods = [],
  monthConfig = null,
  leaveBalance = null,
  loans = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  onBack,
  onClose,
  onOpenPayslip,
}: HistoryPayslipModalProps) {
  useEscapeKey(true, onClose);
  const customization = useMemo(() => loadSavedCustomization(), []);
  const [ytdSummary, setYtdSummary] = useState<PayslipYtdSummary | null>(null);
  const isEn = settings.language === 'en';
  const resolvedPay = resolveEmployeePaymentDisplay(s.employee, paymentMethods);
  const paymentLabel = isEn ? resolvedPay.labelEn : resolvedPay.labelBn;
  const paymentDisplay =
    resolvedPay.category === 'cash' || !resolvedPay.accountNumber
      ? paymentLabel
      : `${resolvedPay.bankOrProvider || paymentLabel} · ${resolvedPay.accountNumber}`;

  useEffect(() => {
    if (!customization.showYtdSummary) return;
    let cancelled = false;
    const fromMonth = `${s.year}-01`;
    const toMonth = s.monthKey;
    apiFetch(`/api/reports/tds-ytd?fromMonth=${encodeURIComponent(fromMonth)}&toMonth=${encodeURIComponent(toMonth)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload || !Array.isArray(payload.employees)) return;
        const found = payload.employees.find((e: {employeeId: string}) => e.employeeId === employee.employeeId);
        if (found) {
          setYtdSummary({
            totalGross: Number(found.totalGross) || 0,
            totalTaxDeducted: Number(found.totalTaxDeducted) || 0,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customization.showYtdSummary, s.year, s.monthKey, employee.employeeId]);

  const extras = useMemo(
    () =>
      computeEmployeePayslipExtras(employee, s.monthKey, s.year, {
        recurringItems,
        salaryArrears,
        loans,
        pfLedger,
        singleLeaveBalance: leaveBalance,
      }),
    [employee, s.monthKey, s.year, recurringItems, salaryArrears, loans, pfLedger, leaveBalance]
  );

  const matchingMonthConfig = monthConfig && monthConfig.monthKey === s.monthKey ? monthConfig : null;
  const verificationCode = getShortVerificationCode(
    matchingMonthConfig?.dataHash,
    s.monthKey,
    employee.employeeId,
    s.netSalary
  );
  const printTimestamp = useMemo(
    () => formatPrintTimestamp(matchingMonthConfig?.updatedAt, isEn),
    [matchingMonthConfig?.updatedAt, isEn]
  );

  const showAmt = (flag: boolean, amount: number) =>
    flag && (!customization.hideZeroRows || amount > 0);

  const visibleGross =
    (customization.showBasic ? s.employee.basicSalary : 0) +
    (customization.showHouseRent ? s.employee.houseRent : 0) +
    (customization.showMedical ? s.employee.medicalAllowance : 0) +
    (customization.showTransport ? s.employee.transportAllowance : 0) +
    (customization.showOtherAllowance ? s.employee.otherAllowance : 0);

  const visibleAdditions =
    (customization.showRegularOt ? s.regularOtAmount : 0) +
    (customization.showHolidayOt ? s.holidayOtAmount : 0) +
    (customization.showNightAllowance ? s.nightAllowance : 0) +
    (customization.showAttendanceBonus ? s.attendanceBonus : 0) +
    (customization.showFestivalBonus ? s.festivalBonus : 0) +
    (customization.showProductionBonus ? s.productionBonus : 0) +
    (customization.showOtherBonus ? s.otherBonus : 0) +
    (customization.showRecurringAllowance ? s.recurringAllowance || 0 : 0) +
    (customization.showArrears ? s.arrearAmount || 0 : 0);

  const visibleDeductions =
    (customization.showAttendanceDeduction ? s.attendanceDeduction : 0) +
    (customization.showLatePenalty ? s.latePenaltyAmount || 0 : 0) +
    (customization.showLoanDeduction ? s.loanDeduction || 0 : 0) +
    (customization.showTaxDeduction ? s.taxDeduction || 0 : 0) +
    (customization.showPfEmployee ? s.pfEmployeeDeduction || 0 : 0) +
    (customization.showRecurringDeduction ? s.recurringDeduction || 0 : 0) +
    (customization.showOtherDeduction ? s.otherDeduction : 0);

  const visibleNet = visibleGross + visibleAdditions - visibleDeductions;
  const hasHiddenAmountFields =
    (!customization.showBasic && s.employee.basicSalary > 0) ||
    (!customization.showHouseRent && s.employee.houseRent > 0) ||
    (!customization.showMedical && s.employee.medicalAllowance > 0) ||
    (!customization.showTransport && s.employee.transportAllowance > 0) ||
    (!customization.showOtherAllowance && s.employee.otherAllowance > 0) ||
    (!customization.showRegularOt && s.regularOtAmount > 0) ||
    (!customization.showHolidayOt && s.holidayOtAmount > 0) ||
    (!customization.showNightAllowance && s.nightAllowance > 0) ||
    (!customization.showAttendanceBonus && s.attendanceBonus > 0) ||
    (!customization.showFestivalBonus && s.festivalBonus > 0) ||
    (!customization.showProductionBonus && s.productionBonus > 0) ||
    (!customization.showOtherBonus && s.otherBonus > 0) ||
    (!customization.showRecurringAllowance && (s.recurringAllowance || 0) > 0) ||
    (!customization.showArrears && (s.arrearAmount || 0) > 0) ||
    (!customization.showAttendanceDeduction && s.attendanceDeduction > 0) ||
    (!customization.showLatePenalty && (s.latePenaltyAmount || 0) > 0) ||
    (!customization.showLoanDeduction && (s.loanDeduction || 0) > 0) ||
    (!customization.showTaxDeduction && (s.taxDeduction || 0) > 0) ||
    (!customization.showPfEmployee && (s.pfEmployeeDeduction || 0) > 0) ||
    (!customization.showRecurringDeduction && (s.recurringDeduction || 0) > 0) ||
    (!customization.showOtherDeduction && s.otherDeduction > 0);

  const bonusSourceLabel = getAttendanceBonusSourceLabel(s.attendanceBonusSource, isEn);

  const earnings: Array<{
    key: string;
    label: string;
    amount: number;
    hint?: string;
    subLines?: Array<{label: string; amount: number}>;
  }> = [
    ...(showAmt(customization.showBasic, s.employee.basicSalary)
      ? [{key: 'basic', label: isEn ? 'Basic Salary' : 'মূল বেতন', amount: s.employee.basicSalary}]
      : []),
    ...(showAmt(customization.showHouseRent, s.employee.houseRent)
      ? [{key: 'houseRent', label: isEn ? 'House Rent' : 'বাড়িভাড়া', amount: s.employee.houseRent}]
      : []),
    ...(showAmt(customization.showMedical, s.employee.medicalAllowance)
      ? [{key: 'medical', label: isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা', amount: s.employee.medicalAllowance}]
      : []),
    ...(showAmt(customization.showTransport, s.employee.transportAllowance)
      ? [{key: 'transport', label: isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা', amount: s.employee.transportAllowance}]
      : []),
    ...(showAmt(customization.showOtherAllowance, s.employee.otherAllowance)
      ? [{key: 'otherAllowance', label: isEn ? 'Other Allowance' : 'অন্যান্য ভাতা', amount: s.employee.otherAllowance}]
      : []),
    ...(customization.showRegularOt && s.regularOtAmount > 0
      ? [
          {
            key: 'regularOt',
            label: isEn ? 'Regular OT Pay' : 'সাধারণ OT',
            amount: s.regularOtAmount,
            hint:
              customization.showOtBreakdown && (s.dailyRegularOtHours > 0 || s.extraRegularOtHours > 0)
                ? `${formatHours(s.dailyRegularOtHours)} + ${formatHours(s.extraRegularOtHours)} ${isEn ? 'h' : 'ঘ.'}`
                : `${formatHours(s.totalRegularOtHours)}${isEn ? 'h' : ' ঘ.'}`,
          },
        ]
      : []),
    ...(customization.showHolidayOt && s.holidayOtAmount > 0
      ? [
          {
            key: 'holidayOt',
            label: isEn ? 'Holiday OT Pay' : 'ছুটির দিনের OT',
            amount: s.holidayOtAmount,
            hint:
              customization.showOtBreakdown && (s.dailyHolidayOtHours > 0 || s.extraHolidayOtHours > 0)
                ? `${formatHours(s.dailyHolidayOtHours)} + ${formatHours(s.extraHolidayOtHours)} ${isEn ? 'h' : 'ঘ.'}`
                : `${formatHours(s.totalHolidayOtHours)}${isEn ? 'h' : ' ঘ.'}`,
          },
        ]
      : []),
    ...(customization.showNightAllowance && s.nightAllowance > 0
      ? [
          {
            key: 'night',
            label: isEn ? 'Night Allowance' : 'নাইট ভাতা',
            amount: s.nightAllowance,
            hint: s.rosterNightShifts
              ? isEn
                ? `${s.rosterNightShifts} nights`
                : `${s.rosterNightShifts} রাত`
              : undefined,
          },
        ]
      : []),
    ...(customization.showAttendanceBonus && s.attendanceBonus > 0
      ? [
          {
            key: 'attBonus',
            label: isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস',
            amount: s.attendanceBonus,
            hint: customization.showAttendanceBonusSource && bonusSourceLabel ? bonusSourceLabel : undefined,
          },
        ]
      : []),
    ...(customization.showFestivalBonus && s.festivalBonus > 0
      ? [{key: 'festBonus', label: isEn ? 'Festival Bonus' : 'উৎসব বোনাস', amount: s.festivalBonus}]
      : []),
    ...(customization.showProductionBonus && s.productionBonus > 0
      ? [{key: 'prodBonus', label: isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস', amount: s.productionBonus}]
      : []),
    ...(customization.showOtherBonus && s.otherBonus > 0
      ? [{key: 'otherBonus', label: isEn ? 'Other Bonus' : 'অন্যান্য বোনাস', amount: s.otherBonus}]
      : []),
    ...(customization.showRecurringAllowance && (s.recurringAllowance || 0) > 0
      ? [
          {
            key: 'recAllow',
            label: isEn ? 'Recurring Allowances' : 'স্থায়ী মাসিক ভাতা',
            amount: s.recurringAllowance || 0,
            subLines:
              customization.showAdjustmentDetails && extras.recurringAllowances.length > 0
                ? extras.recurringAllowances.map((it) => ({label: it.name, amount: it.amount}))
                : undefined,
          },
        ]
      : []),
    ...(customization.showArrears && (s.arrearAmount || 0) > 0
      ? [
          {
            key: 'arrears',
            label: isEn ? 'Salary Arrears' : 'বকেয়া বেতন',
            amount: s.arrearAmount || 0,
            subLines:
              customization.showAdjustmentDetails && extras.arrearItems.length > 0
                ? extras.arrearItems.map((ar) => ({
                    label: ar.note || `${ar.fromDate}–${ar.toDate}`,
                    amount: ar.amount,
                  }))
                : undefined,
          },
        ]
      : []),
  ];

  const deductions: Array<{
    key: string;
    label: string;
    amount: number;
    hint?: string;
    subLines?: Array<{label: string; amount: number}>;
  }> = [
    ...(customization.showAttendanceDeduction && s.attendanceDeduction > 0
      ? [
          {
            key: 'attDed',
            label: isEn ? 'Absence Deduction' : 'অনুপস্থিতি কর্তন',
            amount: s.attendanceDeduction,
            hint: `${formatHours(s.effectiveAbsentDays)}${isEn ? 'd' : ' দিন'}`,
          },
        ]
      : []),
    ...(customization.showLatePenalty && (s.latePenaltyAmount || 0) > 0
      ? [
          {
            key: 'latePen',
            label: isEn ? 'Late Penalty' : 'বিলম্ব জরিমানা',
            amount: s.latePenaltyAmount || 0,
            hint: s.latePenaltyDays ? `${s.latePenaltyDays}${isEn ? 'd' : ' দিন'}` : undefined,
          },
        ]
      : []),
    ...(customization.showLoanDeduction && (s.loanDeduction || 0) > 0
      ? [{key: 'loan', label: isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি', amount: s.loanDeduction || 0}]
      : []),
    ...(customization.showTaxDeduction && (s.taxDeduction || 0) > 0
      ? [{key: 'tax', label: isEn ? 'Income Tax / TDS' : 'আয়কর (TDS)', amount: s.taxDeduction || 0}]
      : []),
    ...(customization.showPfEmployee && (s.pfEmployeeDeduction || 0) > 0
      ? [
          {
            key: 'pf',
            label: isEn ? 'Provident Fund (Emp.)' : 'প্রভিডেন্ট ফান্ড (কর্মী অংশ)',
            amount: s.pfEmployeeDeduction || 0,
          },
        ]
      : []),
    ...(customization.showRecurringDeduction && (s.recurringDeduction || 0) > 0
      ? [
          {
            key: 'recDed',
            label: isEn ? 'Recurring Deductions' : 'স্থায়ী মাসিক কর্তন',
            amount: s.recurringDeduction || 0,
            subLines:
              customization.showAdjustmentDetails && extras.recurringDeductions.length > 0
                ? extras.recurringDeductions.map((it) => ({label: it.name, amount: it.amount}))
                : undefined,
          },
        ]
      : []),
    ...(customization.showOtherDeduction && s.otherDeduction > 0
      ? [{key: 'otherDed', label: isEn ? 'Other Deduction' : 'অন্যান্য কর্তন', amount: s.otherDeduction}]
      : []),
  ];

  const disb = s.disbursement || null;
  const isPaidStatus = disb?.status === 'paid';
  const rawPaidAmt = Number(disb?.paidAmount || 0);
  const paidAmt = isPaidStatus ? (rawPaidAmt > 0 ? rawPaidAmt : s.netSalary) : 0;
  const dueAmt = Math.max(0, s.netSalary - paidAmt);
  const isPartialPaid = isPaidStatus && paidAmt > 0.01 && dueAmt > 0.01;
  const statusShort = isPartialPaid ? 'PARTIAL' : isPaidStatus ? 'PAID' : 'UNPAID';

  const employmentMetaParts = [
    getStaffCategoryLabel(employee.staffCategory, isEn),
    getEmploymentTypeLabel(employee.employmentType, isEn),
    employee.workLocation || '',
  ].filter(Boolean);

  const hasBankBranchInfo = Boolean(
    employee.accountHolderName || employee.branchName || employee.routingNumber
  );

  const hasHeader =
    customization.showFactoryLogoName ||
    customization.showFactoryAddress ||
    customization.showPayslipTitleMonth ||
    customization.showPayPeriod ||
    customization.showSerialNo;

  const hasEmpInfo =
    customization.showEmpName ||
    (customization.showEmpPhoto && Boolean(employee.photo)) ||
    customization.showEmpIdJoin ||
    customization.showEmpDeptSection ||
    customization.showEmpDesignation ||
    (customization.showEmploymentMeta && employmentMetaParts.length > 0) ||
    (customization.showEmpContactId && Boolean(employee.mobile || employee.nidNumber || employee.punchCardId)) ||
    customization.showEffectiveAttendance ||
    (customization.showRosterNightShifts && (s.rosterNightShifts || 0) > 0) ||
    (customization.showLateSummary && (s.lateDays > 0 || s.totalLateMinutes > 0)) ||
    customization.showPayableDaysRate ||
    (customization.showCalcBasis && Boolean(matchingMonthConfig)) ||
    customization.showEmpPayment ||
    (customization.showBankBranchDetails && hasBankBranchInfo) ||
    (customization.showEmpStatutoryIds && Boolean(employee.tinNumber || employee.pfMemberId)) ||
    (customization.showStatutoryExtra && Boolean(employee.taxZone || employee.pfJoinDate));

  const hasBalancesBlock =
    (customization.showLeaveBalance && Boolean(extras.leaveBalance)) ||
    (customization.showLoanBalance && extras.loanSummary.activeCount > 0) ||
    (customization.showPfBalance && extras.pfSummary.totalBalance > 0) ||
    (customization.showYtdSummary && (Boolean(ytdSummary) || extras.pfSummary.ytdTotal > 0));

  const hasFooterAudit =
    customization.showQrCode ||
    customization.showPrintTimestamp ||
    customization.showVerificationHash;

  const hasSignatures =
    customization.showEmployeeSignature || customization.showAuthorizedSignature;

  const qrPayload = [
    settings.factoryName || 'PAYSLIP',
    s.monthKey,
    employee.employeeId,
    `NET:${visibleNet}`,
    statusShort,
    verificationCode,
  ].join('|');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 no-print">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">
              {isEn ? 'Monthly Payslip' : 'মাসিক বেতন স্লিপ'} —{' '}
              {formatMonthLabel(s.year, s.month, settings.language)}
            </h3>
            <p className="text-xs text-slate-500 truncate">
              {employee.name} · <span className="font-mono-num">{employee.employeeId}</span> ·{' '}
              {employee.designation}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isEn ? 'History' : 'তালিকায় ফিরুন'}
            </button>
            <button
              type="button"
              onClick={triggerPrintPdf}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              {isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 text-xs print:overflow-visible">
          {/* Company Header */}
          {hasHeader && (
            <div className="border-b border-slate-200 pb-3 text-center">
              {(customization.showFactoryLogoName || customization.showFactoryAddress) && (
                <div className="flex items-center justify-center gap-2.5">
                  {customization.showFactoryLogoName && settings.factoryLogo && (
                    <img
                      src={settings.factoryLogo}
                      alt={settings.factoryName}
                      className="h-10 w-10 shrink-0 rounded border border-slate-200 object-contain"
                    />
                  )}
                  <div className="min-w-0 text-left sm:text-center">
                    {customization.showFactoryLogoName && (
                      <h4 className="text-base font-bold text-slate-900">
                        {settings.factoryName || (isEn ? 'Payroll Statement' : 'বেতন স্লিপ')}
                      </h4>
                    )}
                    {customization.showFactoryAddress && settings.factoryAddress && (
                      <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                        {settings.factoryAddress}
                      </p>
                    )}
                  </div>
                </div>
              )}
              {(customization.showPayslipTitleMonth || customization.showSerialNo) && (
                <p className="text-slate-600 font-medium mt-1.5">
                  {customization.showPayslipTitleMonth ? (isEn ? 'PAYSLIP — ' : 'বেতন স্লিপ — ') : ''}
                  {customization.showPayslipTitleMonth
                    ? formatMonthLabel(s.year, s.month, settings.language)
                    : ''}
                  {customization.showSerialNo && (
                    <span className="ml-1.5 font-mono-num text-slate-500">
                      #{String(s.serial).padStart(2, '0')}
                    </span>
                  )}
                  {customization.showPayslipTitleMonth && customization.showLockedBadge && s.isLocked
                    ? isEn
                      ? ' · Finalized / Locked'
                      : ' · চূড়ান্ত ও লককৃত'
                    : ''}
                </p>
              )}
              {customization.showPayPeriod && (
                <p className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                  {isEn ? 'Pay Period: ' : 'বেতনকাল: '}
                  {formatPayPeriodLabel(s.year, s.month, isEn)}
                </p>
              )}
            </div>
          )}

          {/* Employee Info */}
          {hasEmpInfo && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="flex items-start gap-3">
                {customization.showEmpPhoto && employee.photo && (
                  <img
                    src={employee.photo}
                    alt={employee.name}
                    className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                  />
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 flex-1 min-w-0">
                  {customization.showEmpName && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Employee' : 'কর্মীর নাম'}</span>
                      <span className="font-semibold text-slate-900">{employee.name}</span>
                    </div>
                  )}
                  {customization.showEmpIdJoin && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Employee ID' : 'কর্মী আইডি'}</span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {employee.employeeId}
                      </span>
                    </div>
                  )}
                  {customization.showEmpDeptSection && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Department' : 'বিভাগ'}</span>
                      <span className="font-semibold text-slate-900">
                        {employee.department}
                        {employee.section ? ` · ${employee.section}` : ''}
                      </span>
                    </div>
                  )}
                  {customization.showEmpDesignation && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Designation' : 'পদবি'}</span>
                      <span className="font-semibold text-slate-900">{employee.designation}</span>
                    </div>
                  )}
                  {customization.showEmploymentMeta && employmentMetaParts.length > 0 && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Category / Type' : 'ধরন / কর্মস্থল'}</span>
                      <span className="font-semibold text-slate-900">{employmentMetaParts.join(' · ')}</span>
                    </div>
                  )}
                  {customization.showEmpContactId &&
                    (employee.mobile || employee.nidNumber || employee.punchCardId) && (
                      <div>
                        <span className="text-slate-500 block">
                          {isEn ? 'Mobile / NID / Punch' : 'মোবাইল / NID / পাঞ্চ'}
                        </span>
                        <span className="font-mono-num font-semibold text-slate-900 break-words block">
                          {[employee.mobile, employee.nidNumber, employee.punchCardId]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    )}
                  {customization.showEffectiveAttendance && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Present / Absent' : 'কার্যকর উপস্থিত / অনুপস্থিত'}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        <span className="text-emerald-700">{formatHours(s.effectivePresentDays)}</span> /{' '}
                        <span className="text-rose-700">{formatHours(s.effectiveAbsentDays)}</span>
                      </span>
                    </div>
                  )}
                  {customization.showRosterNightShifts && (s.rosterNightShifts || 0) > 0 && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Night Shifts' : 'নাইট শিফট'}</span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {s.rosterNightShifts} {isEn ? 'nights' : 'রাত'}
                      </span>
                    </div>
                  )}
                  {customization.showLateSummary && (s.lateDays > 0 || s.totalLateMinutes > 0) && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Late Count / Minutes' : 'বিলম্ব (দিন / মিনিট)'}
                      </span>
                      <span className="font-mono-num font-semibold text-amber-800 print:text-slate-900">
                        {s.lateDays} {isEn ? 'd' : 'দিন'} · {s.totalLateMinutes}{' '}
                        {isEn ? 'min' : 'মিনিট'}
                      </span>
                    </div>
                  )}
                  {customization.showPayableDaysRate && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Payable Days / Rate' : 'প্রদেয় দিন / দৈনিক হার'}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {s.payableDaysUsed} {isEn ? 'd' : 'দিন'} ·{' '}
                        {formatBDT(s.perDayDeductionRate, settings.currency)}
                      </span>
                    </div>
                  )}
                  {customization.showCalcBasis && matchingMonthConfig && (
                    <div>
                      <span className="text-slate-500 block">{isEn ? 'Basis / OT Mode' : 'কর্তনের ভিত্তি / OT'}</span>
                      <span className="font-semibold text-slate-900">
                        {getDeductionBasisLabel(matchingMonthConfig.deductionBasis, isEn)} ·{' '}
                        {getOtFormulaLabel(matchingMonthConfig.otFormulaMode, isEn)}
                      </span>
                    </div>
                  )}
                  {customization.showEmpPayment && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Payment Account' : 'পেমেন্ট হিসাব'}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-900 break-words block">
                        {paymentDisplay}
                      </span>
                    </div>
                  )}
                  {customization.showBankBranchDetails && hasBankBranchInfo && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Holder / Branch / Routing' : 'হিসাবধারী / শাখা / রাউটিং'}
                      </span>
                      <span className="font-semibold text-slate-900 break-words block">
                        {[employee.accountHolderName, employee.branchName, employee.routingNumber]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                  {customization.showEmpStatutoryIds && employee.tinNumber && (
                    <div>
                      <span className="text-slate-500 block">e-TIN</span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {employee.tinNumber}
                      </span>
                    </div>
                  )}
                  {customization.showEmpStatutoryIds && employee.pfMemberId && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'PF Member ID' : 'PF সদস্য আইডি'}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-900">
                        {employee.pfMemberId}
                      </span>
                    </div>
                  )}
                  {customization.showStatutoryExtra && (employee.taxZone || employee.pfJoinDate) && (
                    <div>
                      <span className="text-slate-500 block">
                        {isEn ? 'Tax Zone / PF Join' : 'ট্যাক্স জোন / PF যোগদান'}
                      </span>
                      <span className="font-semibold text-slate-900 break-words block">
                        {[employee.taxZone, employee.pfJoinDate].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Attendance Strip */}
          {customization.showAttendanceStrip && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'P' : 'উপ.'}</span>
                <span className="font-mono-num font-bold text-slate-900">{s.presentDays}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'A' : 'অনুপ.'}</span>
                <span className="font-mono-num font-bold text-rose-700 print:text-slate-900">
                  {s.absentDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'H' : 'অর্ধ'}</span>
                <span className="font-mono-num font-bold text-amber-700 print:text-slate-900">
                  {s.halfDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'W' : 'সাপ্তা.'}</span>
                <span className="font-mono-num font-bold text-sky-700 print:text-slate-900">
                  {s.weeklyHolidayDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'L' : 'সবেতন'}</span>
                <span className="font-mono-num font-bold text-indigo-700 print:text-slate-900">
                  {s.paidLeaveDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">{isEn ? 'G' : 'সরকারি'}</span>
                <span className="font-mono-num font-bold text-violet-700 print:text-slate-900">
                  {s.publicHolidayDays}
                </span>
              </div>
            </div>
          )}

          {/* Earnings & Deductions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 overflow-hidden flex flex-col">
              <div className="bg-slate-50 px-3 py-2 font-bold text-slate-800 border-b border-slate-200">
                {isEn ? 'Earnings & Additions' : 'আয় ও ভাতা'}
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {earnings.length === 0 ? (
                  <div className="px-3 py-3 text-slate-400">
                    {isEn ? 'No visible earnings fields.' : 'দৃশ্যমান কোনো আয়ের খাত নেই।'}
                  </div>
                ) : (
                  earnings.map((item) => (
                    <div key={item.key} className="px-3 py-1.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700">
                          {item.label}
                          {item.hint && (
                            <span className="ml-1 font-mono-num text-[11px] text-slate-400">
                              ({item.hint})
                            </span>
                          )}
                        </span>
                        <span className="font-mono-num font-medium text-slate-900 shrink-0">
                          {formatBDT(item.amount, settings.currency)}
                        </span>
                      </div>
                      {item.subLines && item.subLines.length > 0 && (
                        <div className="pl-3 space-y-0.5 text-[11px] text-slate-500">
                          {item.subLines.map((sub, i) => (
                            <div key={i} className="flex items-center justify-between gap-2">
                              <span className="truncate">• {sub.label}</span>
                              <span className="font-mono-num shrink-0">
                                {formatBDT(sub.amount, settings.currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
              {(customization.showGrossSalary || customization.showTotalOtBonus) && (
                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-900">
                  <span>{isEn ? 'Gross + Additions' : 'মোট আয়'}</span>
                  <span className="font-mono-num">
                    {formatBDT(visibleGross + visibleAdditions, settings.currency)}
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 overflow-hidden flex flex-col">
              <div className="bg-slate-50 px-3 py-2 font-bold text-slate-800 border-b border-slate-200">
                {isEn ? 'Deductions' : 'কর্তনসমূহ'}
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {deductions.length === 0 ? (
                  <div className="px-3 py-3 text-slate-400">
                    {isEn ? 'No deductions for this month.' : 'এই মাসে কোনো কর্তন নেই।'}
                  </div>
                ) : (
                  deductions.map((item) => (
                    <div key={item.key} className="px-3 py-1.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700">
                          {item.label}
                          {item.hint && (
                            <span className="ml-1 font-mono-num text-[11px] text-slate-400">
                              ({item.hint})
                            </span>
                          )}
                        </span>
                        <span className="font-mono-num font-medium text-rose-700 shrink-0">
                          -{formatBDT(item.amount, settings.currency)}
                        </span>
                      </div>
                      {item.subLines && item.subLines.length > 0 && (
                        <div className="pl-3 space-y-0.5 text-[11px] text-slate-500">
                          {item.subLines.map((sub, i) => (
                            <div key={i} className="flex items-center justify-between gap-2">
                              <span className="truncate">• {sub.label}</span>
                              <span className="font-mono-num shrink-0">
                                -{formatBDT(sub.amount, settings.currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {customization.showDeductionNote && s.deductionNote && (
                  <div className="px-3 py-1.5 text-[11px] text-slate-600 bg-slate-50/50 break-words">
                    <span className="font-semibold">{isEn ? 'Note:' : 'নোট:'}</span>{' '}
                    {s.deductionNote}
                  </div>
                )}
              </div>
              {customization.showTotalDeduction && (
                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 font-bold text-rose-700">
                  <span>{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
                  <span className="font-mono-num">
                    -{formatBDT(visibleDeductions, settings.currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Net Payable, Amount in Words & Payment Status */}
          {customization.showNetPayable && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 space-y-2 print:border-slate-700 print:bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-bold text-teal-900 print:text-slate-900">
                    {hasHiddenAmountFields
                      ? isEn
                        ? 'Visible Net Payable'
                        : 'দৃশ্যমান নিট প্রদেয়'
                      : isEn
                        ? 'Net Payable Salary'
                        : 'নিট প্রদেয় বেতন'}
                  </span>
                  {customization.showPfEmployer && (s.pfEmployerContribution || 0) > 0 && (
                    <div className="text-[11px] text-teal-800 print:text-slate-700 mt-0.5">
                      {isEn ? 'Employer PF Contribution (info):' : 'কোম্পানির PF অংশ (তথ্য):'}{' '}
                      <span className="font-mono-num font-semibold">
                        {formatBDT(s.pfEmployerContribution || 0, settings.currency)}
                      </span>
                    </div>
                  )}
                </div>
                <span className="font-mono-num text-xl font-bold text-teal-800 print:text-slate-950">
                  {formatBDT(visibleNet, settings.currency)}
                </span>
              </div>

              {customization.showAmountInWords && (
                <div className="border-t border-teal-200/80 pt-1.5 text-[11px] text-slate-800 break-words print:border-slate-300">
                  <span className="font-semibold">{isEn ? 'In Words: ' : 'কথায়: '}</span>
                  {formatAmountInWords(visibleNet, settings.currency, settings.language)}
                </div>
              )}

              {customization.showPaymentStatus && (
                <div className="space-y-1 border-t border-teal-200/80 pt-1.5 text-[11px] print:border-slate-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {isPartialPaid ? (
                        <>
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                          <span className="text-amber-800 print:text-slate-900">
                            {isEn ? 'Payment Status: Partial Paid' : 'অবস্থা: আংশিক পরিশোধিত'}
                          </span>
                        </>
                      ) : isPaidStatus ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                          <span className="text-emerald-800 print:text-slate-900">
                            {isEn ? 'Payment Status: Paid' : 'অবস্থা: পরিশোধিত'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                          <span className="text-amber-800 print:text-slate-700">
                            {isEn ? 'Payment Status: Unpaid' : 'অবস্থা: বাকি'}
                          </span>
                        </>
                      )}
                    </span>
                    {isPaidStatus && (
                      <span className="font-mono-num text-[10.5px] text-slate-600">
                        {disb.paymentDate}
                        {disb.referenceNo ? ` · ${isEn ? 'Ref' : 'রেফ'}: ${disb.referenceNo}` : ''}
                        {disb.companyAccountLabel ? ` · ${disb.companyAccountLabel}` : ''}
                      </span>
                    )}
                  </div>
                  {isPartialPaid && (
                    <div className="font-mono-num text-[10.5px] text-slate-700">
                      {isEn ? 'Paid:' : 'পরিশোধ:'} {formatBDT(paidAmt, settings.currency)} ·{' '}
                      <span className="font-semibold text-amber-800 print:text-slate-900">
                        {isEn ? 'Due:' : 'বাকি:'} {formatBDT(dueAmt, settings.currency)}
                      </span>
                    </div>
                  )}
                  {customization.showDisbursementNote && disb?.note && (
                    <div className="text-[11px] text-slate-600 break-words">
                      {isEn ? 'Payment Note: ' : 'পেমেন্ট মন্তব্য: '}{disb.note}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Balances & YTD Summary */}
          {hasBalancesBlock && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
              {customization.showLeaveBalance && extras.leaveBalance && (() => {
                const compOff = extras.leaveBalance.customBalances?.find((cb) => cb.code === 'comp_off');
                const compNet = compOff ? (compOff.rawRemaining ?? compOff.remaining) : 0;
                return (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-600">
                      {isEn ? 'Leave Balance (A/C/S)' : 'অবশিষ্ট ছুটি (বা/নৈ/অ)'}
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {extras.leaveBalance.annualRemaining} / {extras.leaveBalance.casualRemaining} /{' '}
                      {extras.leaveBalance.sickRemaining} {isEn ? 'd' : 'দিন'}
                      {compNet !== 0 && (
                        <span className={compNet < 0 ? ' text-rose-700 print:text-slate-900' : ' text-cyan-800 print:text-slate-900'}>
                          {' '}· CO: {compNet > 0 ? `+${compNet}` : compNet}
                          {compNet < 0 ? (isEn ? ' due' : ' পাওনা') : ''}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })()}
              {customization.showLoanBalance && extras.loanSummary.activeCount > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-600">{isEn ? 'Loan Balance' : 'লোনের বাকি স্থিতি'}</span>
                  <span className="font-mono-num font-semibold text-rose-700 print:text-slate-900">
                    {formatBDT(extras.loanSummary.remainingBalance, settings.currency)}
                    {extras.loanSummary.remainingInstallments > 0
                      ? ` (${extras.loanSummary.remainingInstallments} ${isEn ? 'inst' : 'কিস্তি'})`
                      : ''}
                  </span>
                </div>
              )}
              {customization.showPfBalance && extras.pfSummary.totalBalance > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-600">{isEn ? 'Cumulative PF Balance' : 'মোট সঞ্চিত PF'}</span>
                  <span className="font-mono-num font-semibold text-teal-800 print:text-slate-900">
                    {formatBDT(extras.pfSummary.totalBalance, settings.currency)}
                  </span>
                </div>
              )}
              {customization.showYtdSummary && (ytdSummary || extras.pfSummary.ytdTotal > 0) && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 space-y-0.5 sm:col-span-2">
                  <div className="font-semibold text-slate-800">
                    {isEn ? `YTD Summary (${s.year})` : `বার্ষিক সারাংশ (${s.year})`}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-0.5 font-mono-num">
                    {ytdSummary && (
                      <>
                        <span>
                          {isEn ? 'Gross:' : 'মোট আয়:'}{' '}
                          <strong>{formatBDT(ytdSummary.totalGross, settings.currency)}</strong>
                        </span>
                        <span>
                          {isEn ? 'TDS:' : 'মোট TDS:'}{' '}
                          <strong>{formatBDT(ytdSummary.totalTaxDeducted, settings.currency)}</strong>
                        </span>
                      </>
                    )}
                    {extras.pfSummary.ytdTotal > 0 && (
                      <span>
                        {isEn ? 'PF:' : 'মোট PF:'}{' '}
                        <strong>{formatBDT(extras.pfSummary.ytdTotal, settings.currency)}</strong>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Custom Note */}
          {customization.customText.trim() && (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] text-slate-700 break-words">
              <div className="font-semibold text-slate-900 mb-0.5">
                {isEn ? 'Special Note / Message:' : 'বিশেষ নোট / বার্তা:'}
              </div>
              <p className="whitespace-pre-wrap leading-snug">{customization.customText.trim()}</p>
            </div>
          )}

          {/* Signature Lines */}
          {hasSignatures && (
            <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-slate-700">
              {customization.showEmployeeSignature ? (
                <div className="text-center">
                  <div className="border-t border-slate-400 pt-1.5 font-medium">
                    {isEn ? 'Employee Signature' : 'কর্মীর স্বাক্ষর'}
                  </div>
                </div>
              ) : (
                <div />
              )}
              {customization.showAuthorizedSignature ? (
                <div className="text-center">
                  <div className="border-t border-slate-400 pt-1.5 font-medium">
                    {isEn ? 'Authorized Signature' : 'অনুমোদিত স্বাক্ষর'}
                  </div>
                </div>
              ) : (
                <div />
              )}
            </div>
          )}

          {/* Footer Verification QR & Timestamp */}
          {hasFooterAudit && (
            <div className="flex items-center justify-between gap-3 border-t border-dashed border-slate-300 pt-3 text-[11px] text-slate-500">
              <div className="space-y-0.5 min-w-0">
                {customization.showVerificationHash && (
                  <div className="font-mono-num text-slate-700">
                    {isEn ? 'Verification Code: ' : 'যাচাই কোড: '}
                    <span className="font-semibold">{verificationCode}</span>
                  </div>
                )}
                {customization.showPrintTimestamp && printTimestamp && (
                  <div>
                    {isEn ? 'Printed / Updated: ' : 'প্রিন্ট / আপডেট: '}{printTimestamp}
                  </div>
                )}
              </div>
              {customization.showQrCode && (
                <PayslipQrCode
                  payload={qrPayload}
                  sizeClass="h-16 w-16"
                  alt={isEn ? 'Payslip verification QR code' : 'পে-স্লিপ যাচাই QR কোড'}
                />
              )}
            </div>
          )}

          {onOpenPayslip && employee.status === 'Active' && (
            <div className="flex justify-end no-print">
              <button
                type="button"
                onClick={() => {
                  const targetYear = s.year;
                  const targetMonth = s.month;
                  onClose();
                  onOpenPayslip(employee.employeeId, targetYear, targetMonth);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
              >
                <Receipt className="h-3.5 w-3.5" />
                {isEn ? 'Open in Full Payslip Designer' : 'পূর্ণাঙ্গ পে-স্লিপ পেজে খুলুন'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
