import {CheckCircle2, ChevronLeft, ChevronRight, Clock, Printer, SlidersHorizontal, Users, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {usePagination} from '../hooks/usePagination';
import {
  formatAmountInWords,
  formatBDT,
  formatHours,
  formatMonthLabel,
  getCurrencySymbol,
} from '../shared/formatters';
import {
  resolveEmployeePaymentDisplay,
  type AppSettings,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type MonthConfig,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type RosterEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import {triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import {
  COMPACT_THERMAL_CUSTOMIZATION,
  computeEmployeePayslipExtras,
  DEFAULT_CUSTOMIZATION,
  formatPayPeriodLabel,
  formatPrintTimestamp,
  getAttendanceBonusSourceLabel,
  getDeductionBasisLabel,
  getEmploymentTypeLabel,
  getOtFormulaLabel,
  getShortVerificationCode,
  getStaffCategoryLabel,
  loadSavedCustomization,
  PAYSLIP_STORAGE_KEY,
  PayslipQrCode,
  type PayslipCustomizationState,
  type PayslipYtdSummary,
} from './payslipHelpers';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import TablePagination from './TablePagination';
import WorkerFilterBar, {
  buildRosterShiftMap,
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  matchesWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

export {DEFAULT_CUSTOMIZATION, loadSavedCustomization, type PayslipCustomizationState};

const getPayslipConditionOptionsBn = (sym: string): ConditionFilterOption[] => [
  {value: 'STATUS_PAID', label: 'সম্পূর্ণ পরিশোধিত'},
  {value: 'STATUS_PARTIAL', label: 'আংশিক পরিশোধিত'},
  {value: 'STATUS_UNPAID', label: 'বাকি'},
  {value: 'HAS_OT', label: 'ওভারটাইম (OT) আছে'},
  {value: 'HAS_BONUS', label: `বোনাস / অতিরিক্ত ভাতা (${sym} > 0)`},
  {value: 'HAS_DEDUCTION', label: 'কর্তন (অনুপস্থিতি/লোন/ট্যাক্স/PF/অন্যান্য)'},
  {value: 'FULL_ATTENDANCE', label: 'পূর্ণ হাজিরা (অনুপস্থিতি নেই)'},
  {value: 'PAYMENT_CASH', label: 'নগদ পরিশোধ'},
  {value: 'PAYMENT_DIGITAL', label: 'ব্যাংক / MFS (সকল ডিজিটাল)'},
];

const getPayslipConditionOptionsEn = (sym: string): ConditionFilterOption[] => [
  {value: 'STATUS_PAID', label: 'Paid (Full)'},
  {value: 'STATUS_PARTIAL', label: 'Partial Paid'},
  {value: 'STATUS_UNPAID', label: 'Unpaid (Pending)'},
  {value: 'HAS_OT', label: 'Has Overtime (OT)'},
  {value: 'HAS_BONUS', label: `Has Bonus / Additions (${sym} > 0)`},
  {value: 'HAS_DEDUCTION', label: 'Has Deduction (Absence/Loan/Tax/PF/Other)'},
  {value: 'FULL_ATTENDANCE', label: 'Full Attendance (No Absence)'},
  {value: 'PAYMENT_CASH', label: 'Cash Payment (Cash in Hand)'},
  {value: 'PAYMENT_DIGITAL', label: 'Bank / MFS (All Digital)'},
];

type BoolFieldKey = keyof Omit<PayslipCustomizationState, 'customText'>;

interface FieldGroupDef {
  titleEn: string;
  titleBn: string;
  fields: Array<{key: BoolFieldKey; labelEn: string; labelBn: string}>;
}

const PRINT_FIELD_GROUPS: FieldGroupDef[] = [
  {
    titleEn: 'Header & Metadata',
    titleBn: 'হেডার ও স্লিপ তথ্য',
    fields: [
      {key: 'showFactoryLogoName', labelEn: 'Company Logo & Name', labelBn: 'প্রতিষ্ঠানের লোগো ও নাম'},
      {key: 'showFactoryAddress', labelEn: 'Company Address', labelBn: 'প্রতিষ্ঠানের ঠিকানা'},
      {key: 'showPayslipTitleMonth', labelEn: 'Month & Year Title', labelBn: 'মাস ও বছর শিরোনাম'},
      {key: 'showLockedBadge', labelEn: 'Finalized / Locked Badge', labelBn: 'চূড়ান্ত / লককৃত ব্যাজ'},
      {key: 'showPayPeriod', labelEn: 'Pay Period & Date Range', labelBn: 'বেতনকাল (তারিখ পরিসর)'},
      {key: 'showSerialNo', labelEn: 'Slip Serial Number', labelBn: 'স্লিপ সিরিয়াল নম্বর'},
      {key: 'showPrintTimestamp', labelEn: 'Print / Updated Timestamp', labelBn: 'প্রিন্ট / আপডেটের সময়'},
      {key: 'showVerificationHash', labelEn: 'Verification Code', labelBn: 'যাচাই কোড'},
    ],
  },
  {
    titleEn: 'Employee Details',
    titleBn: 'কর্মী বিবরণ অংশ',
    fields: [
      {key: 'showEmpIdJoin', labelEn: 'Employee ID & Joining Date', labelBn: 'কর্মী আইডি ও যোগদান'},
      {key: 'showEmpName', labelEn: 'Employee Name', labelBn: 'কর্মীর নাম'},
      {key: 'showEmpPhoto', labelEn: 'Employee Photo', labelBn: 'কর্মীর ছবি'},
      {key: 'showEmpDesignation', labelEn: 'Designation', labelBn: 'পদবি'},
      {key: 'showEmpDeptSection', labelEn: 'Department & Section', labelBn: 'বিভাগ ও সেকশন'},
      {key: 'showEmploymentMeta', labelEn: 'Type, Category & Location', labelBn: 'ধরন, শ্রেণি ও কর্মস্থল'},
      {key: 'showEmpContactId', labelEn: 'Mobile, NID & Punch ID', labelBn: 'মোবাইল, NID ও পাঞ্চ আইডি'},
      {key: 'showEmpPayment', labelEn: 'Payment Method & Account', labelBn: 'পেমেন্ট মাধ্যম ও অ্যাকাউন্ট'},
      {key: 'showBankBranchDetails', labelEn: 'Bank Holder, Branch & Routing', labelBn: 'ব্যাংক শাখা, নাম ও রাউটিং'},
      {key: 'showEmpStatutoryIds', labelEn: 'e-TIN / PF Member ID', labelBn: 'e-TIN / PF সদস্য আইডি'},
      {key: 'showStatutoryExtra', labelEn: 'Tax Zone & PF Join Date', labelBn: 'ট্যাক্স জোন ও PF যোগদান'},
    ],
  },
  {
    titleEn: 'Attendance & Policy',
    titleBn: 'হাজিরা ও হিসাব নীতি',
    fields: [
      {key: 'showAttendanceStrip', labelEn: 'Attendance Strip (P, A, H, W, L, G)', labelBn: 'উপস্থিতি স্ট্রিপ (P, A, H, W, L, G)'},
      {key: 'showEffectiveAttendance', labelEn: 'Effective Present / Absent', labelBn: 'কার্যকর উপস্থিত / অনুপস্থিত'},
      {key: 'showRosterNightShifts', labelEn: 'Roster Night Shifts', labelBn: 'রোস্টার নাইট শিফট সংখ্যা'},
      {key: 'showLateSummary', labelEn: 'Late Days & Minutes', labelBn: 'বিলম্ব (দিন ও মিনিট)'},
      {key: 'showPayableDaysRate', labelEn: 'Payable Days & Daily Rate', labelBn: 'প্রদেয় দিন ও দৈনিক হার'},
      {key: 'showCalcBasis', labelEn: 'Deduction Basis & OT Formula', labelBn: 'কর্তনের ভিত্তি ও OT ফর্মুলা'},
    ],
  },
  {
    titleEn: 'Regular Salary & Allowances',
    titleBn: 'নির্ধারিত বেতন ও ভাতা',
    fields: [
      {key: 'showBasic', labelEn: 'Basic Salary', labelBn: 'মূল বেতন'},
      {key: 'showHouseRent', labelEn: 'House Rent', labelBn: 'বাড়িভাড়া'},
      {key: 'showMedical', labelEn: 'Medical Allowance', labelBn: 'চিকিৎসা ভাতা'},
      {key: 'showTransport', labelEn: 'Transport Allowance', labelBn: 'যাতায়াত ভাতা'},
      {key: 'showOtherAllowance', labelEn: 'Other Allowance', labelBn: 'অন্যান্য ভাতা'},
      {key: 'showGrossSalary', labelEn: 'Gross Salary', labelBn: 'মোট বেতন'},
    ],
  },
  {
    titleEn: 'Overtime & Bonuses',
    titleBn: 'ওভারটাইম ও বোনাস',
    fields: [
      {key: 'showRegularOt', labelEn: 'Regular OT', labelBn: 'সাধারণ OT'},
      {key: 'showHolidayOt', labelEn: 'Holiday OT', labelBn: 'ছুটির দিনের OT'},
      {key: 'showOtBreakdown', labelEn: 'Daily vs Extra OT Split', labelBn: 'দৈনিক বনাম অতিরিক্ত OT বিভাজন'},
      {key: 'showAttendanceBonus', labelEn: 'Attendance Bonus', labelBn: 'হাজিরা বোনাস'},
      {key: 'showAttendanceBonusSource', labelEn: 'Bonus Source (Auto/Manual)', labelBn: 'হাজিরা বোনাসের উৎস'},
      {key: 'showFestivalBonus', labelEn: 'Festival Bonus', labelBn: 'উৎসব বোনাস'},
      {key: 'showProductionBonus', labelEn: 'Production Bonus', labelBn: 'প্রোডাকশন বোনাস'},
      {key: 'showNightAllowance', labelEn: 'Night Allowance', labelBn: 'নাইট ভাতা'},
      {key: 'showOtherBonus', labelEn: 'Other Bonus', labelBn: 'অন্যান্য বোনাস'},
      {key: 'showRecurringAllowance', labelEn: 'Recurring Allowance', labelBn: 'স্থায়ী ভাতা'},
      {key: 'showArrears', labelEn: 'Salary Arrears', labelBn: 'বকেয়া বেতন'},
      {key: 'showAdjustmentDetails', labelEn: 'Itemized Recurring & Arrears', labelBn: 'রিকারিং ও বকেয়ার খাতওয়ারি তালিকা'},
      {key: 'showTotalOtBonus', labelEn: 'Total OT + Bonus', labelBn: 'মোট OT + বোনাস'},
    ],
  },
  {
    titleEn: 'Deductions',
    titleBn: 'কর্তন হিসাব',
    fields: [
      {key: 'showAttendanceDeduction', labelEn: 'Absence Deduction', labelBn: 'অনুপস্থিতি কর্তন'},
      {key: 'showOtherDeduction', labelEn: 'Other Deduction', labelBn: 'অন্যান্য কর্তন'},
      {key: 'showLoanDeduction', labelEn: 'Advance / Loan EMI', labelBn: 'অগ্রিম / লোন কিস্তি'},
      {key: 'showLatePenalty', labelEn: 'Late Penalty', labelBn: 'বিলম্ব জরিমানা'},
      {key: 'showRecurringDeduction', labelEn: 'Recurring Deduction', labelBn: 'স্থায়ী কর্তন'},
      {key: 'showTaxDeduction', labelEn: 'Income Tax (TDS)', labelBn: 'আয়কর (TDS)'},
      {key: 'showPfEmployee', labelEn: 'Provident Fund (Emp)', labelBn: 'প্রভিডেন্ট ফান্ড (কর্মী)'},
      {key: 'showPfEmployer', labelEn: 'Employer PF (info)', labelBn: 'কোম্পানি PF অংশ (তথ্য)'},
      {key: 'showDeductionNote', labelEn: 'Deduction Note', labelBn: 'কর্তন নোট'},
      {key: 'showTotalDeduction', labelEn: 'Total Deduction', labelBn: 'মোট কর্তন'},
    ],
  },
  {
    titleEn: 'Balances & YTD Summary',
    titleBn: 'স্থিতি ও বাৎসরিক সারাংশ (YTD)',
    fields: [
      {key: 'showLeaveBalance', labelEn: 'Remaining Leave Balance', labelBn: 'অবশিষ্ট ছুটির ব্যালেন্স'},
      {key: 'showLoanBalance', labelEn: 'Loan Remaining & Installments', labelBn: 'সক্রিয় লোনের বাকি স্থিতি ও কিস্তি'},
      {key: 'showPfBalance', labelEn: 'Cumulative PF Balance', labelBn: 'মোট সঞ্চিত PF ব্যালেন্স'},
      {key: 'showYtdSummary', labelEn: 'YTD Gross, TDS & PF', labelBn: 'বার্ষিক সারাংশ (মোট আয়, TDS ও PF)'},
    ],
  },
  {
    titleEn: 'Net Payable, Status & QR',
    titleBn: 'নিট প্রদেয়, অবস্থা ও QR কোড',
    fields: [
      {key: 'showNetPayable', labelEn: 'Net Payable Salary', labelBn: 'নিট প্রদেয় বেতন'},
      {key: 'showAmountInWords', labelEn: 'Amount in Words', labelBn: 'কথায় টাকার পরিমাণ'},
      {key: 'showPaymentStatus', labelEn: 'Payment Status', labelBn: 'পরিশোধের অবস্থা'},
      {key: 'showDisbursementNote', labelEn: 'Payment Note / Remarks', labelBn: 'পেমেন্ট মন্তব্য'},
      {key: 'showQrCode', labelEn: 'Verification QR Code', labelBn: 'যাচাই QR কোড'},
    ],
  },
  {
    titleEn: 'Signature Section',
    titleBn: 'স্বাক্ষর অংশ',
    fields: [
      {key: 'showEmployeeSignature', labelEn: 'Employee Signature', labelBn: 'শ্রমিকের স্বাক্ষর'},
      {key: 'showAuthorizedSignature', labelEn: 'Authorized Signature', labelBn: 'অনুমোদিত স্বাক্ষর'},
    ],
  },
];

interface SalarySlipViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  paymentMethods?: PaymentMethodDefinition[];
  companyPaymentAccounts?: CompanyPaymentAccount[];
  disbursements?: SalaryDisbursement[];
  leaveBalances?: EmployeeLeaveBalance[];
  loans?: EmployeeLoan[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  initialEmployeeId?: string;
  revision?: number;
  onRequestPrintAllData?: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

function PayslipCard({
  row,
  settings,
  monthConfig,
  customization,
  paymentMethods = [],
  disbursement = null,
  companyAccount = null,
  leaveBalances = [],
  loans = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  ytdSummary = null,
  printTimestamp = '',
  onOpenEmployeeProfile,
}: {
  row: CalculatedSalaryRow;
  settings: AppSettings;
  monthConfig: MonthConfig;
  customization: PayslipCustomizationState;
  paymentMethods?: PaymentMethodDefinition[];
  disbursement?: SalaryDisbursement | null;
  companyAccount?: CompanyPaymentAccount | null;
  leaveBalances?: EmployeeLeaveBalance[];
  loans?: EmployeeLoan[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  ytdSummary?: PayslipYtdSummary | null;
  printTimestamp?: string;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}) {
  const isEn = settings.language === 'en';
  const resolvedPay = resolveEmployeePaymentDisplay(row.employee, paymentMethods);
  const paymentLabel = isEn ? resolvedPay.labelEn : resolvedPay.labelBn;
  const paymentDisplay =
    resolvedPay.category === 'cash' || !resolvedPay.accountNumber
      ? paymentLabel
      : `${resolvedPay.bankOrProvider || paymentLabel} · ${resolvedPay.accountNumber}`;

  const extras = useMemo(
    () =>
      computeEmployeePayslipExtras(row.employee, monthConfig.monthKey, monthConfig.year, {
        recurringItems,
        salaryArrears,
        loans,
        pfLedger,
        leaveBalances,
      }),
    [row.employee, monthConfig.monthKey, monthConfig.year, recurringItems, salaryArrears, loans, pfLedger, leaveBalances]
  );

  // Dynamic visible totals based on checkboxes
  const visibleGross =
    (customization.showBasic ? row.employee.basicSalary : 0) +
    (customization.showHouseRent ? row.employee.houseRent : 0) +
    (customization.showMedical ? row.employee.medicalAllowance : 0) +
    (customization.showTransport ? row.employee.transportAllowance : 0) +
    (customization.showOtherAllowance ? row.employee.otherAllowance : 0);

  const visibleOtBonus =
    (customization.showRegularOt ? row.regularOtAmount : 0) +
    (customization.showHolidayOt ? row.holidayOtAmount : 0) +
    (customization.showAttendanceBonus ? row.attendanceBonus : 0) +
    (customization.showFestivalBonus ? row.festivalBonus : 0) +
    (customization.showProductionBonus ? row.productionBonus : 0) +
    (customization.showNightAllowance ? row.nightAllowance : 0) +
    (customization.showOtherBonus ? row.otherBonus : 0) +
    (customization.showRecurringAllowance ? row.recurringAllowance || 0 : 0) +
    (customization.showArrears ? row.arrearAmount || 0 : 0);

  const visibleDeductions =
    (customization.showAttendanceDeduction ? row.attendanceDeduction : 0) +
    (customization.showOtherDeduction ? row.otherDeduction : 0) +
    (customization.showLoanDeduction ? row.loanDeduction || 0 : 0) +
    (customization.showLatePenalty ? row.latePenaltyAmount || 0 : 0) +
    (customization.showRecurringDeduction ? row.recurringDeduction || 0 : 0) +
    (customization.showTaxDeduction ? row.taxDeduction || 0 : 0) +
    (customization.showPfEmployee ? row.pfEmployeeDeduction || 0 : 0);

  const visibleNet = visibleGross + visibleOtBonus - visibleDeductions;
  const hasHiddenAmountFields =
    (!customization.showBasic && row.employee.basicSalary > 0) ||
    (!customization.showHouseRent && row.employee.houseRent > 0) ||
    (!customization.showMedical && row.employee.medicalAllowance > 0) ||
    (!customization.showTransport && row.employee.transportAllowance > 0) ||
    (!customization.showOtherAllowance && row.employee.otherAllowance > 0) ||
    (!customization.showRegularOt && row.regularOtAmount > 0) ||
    (!customization.showHolidayOt && row.holidayOtAmount > 0) ||
    (!customization.showAttendanceBonus && row.attendanceBonus > 0) ||
    (!customization.showFestivalBonus && row.festivalBonus > 0) ||
    (!customization.showProductionBonus && row.productionBonus > 0) ||
    (!customization.showNightAllowance && row.nightAllowance > 0) ||
    (!customization.showOtherBonus && row.otherBonus > 0) ||
    (!customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0) ||
    (!customization.showArrears && (row.arrearAmount || 0) > 0) ||
    (!customization.showAttendanceDeduction && row.attendanceDeduction > 0) ||
    (!customization.showOtherDeduction && row.otherDeduction > 0) ||
    (!customization.showLoanDeduction && (row.loanDeduction || 0) > 0) ||
    (!customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0) ||
    (!customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0) ||
    (!customization.showTaxDeduction && (row.taxDeduction || 0) > 0) ||
    (!customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0);

  const showAmt = (flag: boolean, value: number) =>
    flag && (!customization.hideZeroRows || value > 0);

  const verificationCode = getShortVerificationCode(
    monthConfig.dataHash,
    monthConfig.monthKey,
    row.employee.employeeId,
    row.netSalary
  );

  const employmentMetaParts = [
    getStaffCategoryLabel(row.employee.staffCategory, isEn),
    getEmploymentTypeLabel(row.employee.employmentType, isEn),
    row.employee.workLocation || '',
  ].filter(Boolean);

  const hasBankBranchInfo = Boolean(
    row.employee.accountHolderName || row.employee.branchName || row.employee.routingNumber
  );

  const hasHeader =
    customization.showFactoryLogoName ||
    customization.showFactoryAddress ||
    customization.showPayslipTitleMonth ||
    customization.showPayPeriod ||
    customization.showSerialNo;

  const hasEmpDetails =
    customization.showEmpIdJoin ||
    customization.showEmpName ||
    (customization.showEmpPhoto && Boolean(row.employee.photo)) ||
    customization.showEmpDesignation ||
    customization.showEmpDeptSection ||
    (customization.showEmploymentMeta && employmentMetaParts.length > 0) ||
    (customization.showEmpContactId &&
      Boolean(row.employee.mobile || row.employee.nidNumber || row.employee.punchCardId)) ||
    customization.showEmpPayment ||
    (customization.showBankBranchDetails && hasBankBranchInfo) ||
    (customization.showEmpStatutoryIds && Boolean(row.employee.tinNumber || row.employee.pfMemberId)) ||
    (customization.showStatutoryExtra && Boolean(row.employee.taxZone || row.employee.pfJoinDate));

  const hasAttendanceDetails =
    customization.showAttendanceStrip ||
    customization.showEffectiveAttendance ||
    (customization.showRosterNightShifts && (row.rosterNightShifts || 0) > 0) ||
    (customization.showLateSummary && (row.lateDays > 0 || row.totalLateMinutes > 0)) ||
    customization.showPayableDaysRate ||
    customization.showCalcBasis;

  const hasSalaryComp =
    showAmt(customization.showBasic, row.employee.basicSalary) ||
    showAmt(customization.showHouseRent, row.employee.houseRent) ||
    showAmt(customization.showMedical, row.employee.medicalAllowance) ||
    showAmt(customization.showTransport, row.employee.transportAllowance) ||
    showAmt(customization.showOtherAllowance, row.employee.otherAllowance) ||
    (customization.showGrossSalary && (!customization.hideZeroRows || visibleGross > 0));

  const hasAnyOtBonusRow =
    showAmt(customization.showRegularOt, row.regularOtAmount) ||
    showAmt(customization.showHolidayOt, row.holidayOtAmount) ||
    showAmt(customization.showAttendanceBonus, row.attendanceBonus) ||
    showAmt(customization.showFestivalBonus, row.festivalBonus) ||
    showAmt(customization.showProductionBonus, row.productionBonus) ||
    showAmt(customization.showNightAllowance, row.nightAllowance) ||
    showAmt(customization.showOtherBonus, row.otherBonus) ||
    (customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0) ||
    (customization.showArrears && (row.arrearAmount || 0) > 0);

  const hasOtBonus =
    hasAnyOtBonusRow ||
    (customization.showTotalOtBonus && (!customization.hideZeroRows || visibleOtBonus > 0));

  const hasAnyDeductionRow =
    showAmt(customization.showAttendanceDeduction, row.attendanceDeduction) ||
    showAmt(customization.showOtherDeduction, row.otherDeduction) ||
    (customization.showLoanDeduction && (row.loanDeduction || 0) > 0) ||
    (customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0) ||
    (customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0) ||
    (customization.showTaxDeduction && (row.taxDeduction || 0) > 0) ||
    (customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0) ||
    (customization.showPfEmployer && (row.pfEmployerContribution || 0) > 0) ||
    (customization.showDeductionNote && Boolean(row.deductionNote));

  const hasDeductions =
    hasAnyDeductionRow ||
    (customization.showTotalDeduction && (!customization.hideZeroRows || visibleDeductions > 0));

  const hasLeaveBalanceBlock = customization.showLeaveBalance && Boolean(extras.leaveBalance);
  const hasLoanBalanceBlock = customization.showLoanBalance && extras.loanSummary.activeCount > 0;
  const hasPfBalanceBlock = customization.showPfBalance && extras.pfSummary.totalBalance > 0;
  const hasYtdBlock =
    customization.showYtdSummary && (Boolean(ytdSummary) || extras.pfSummary.ytdTotal > 0);
  const hasBalancesBlock =
    hasLeaveBalanceBlock || hasLoanBalanceBlock || hasPfBalanceBlock || hasYtdBlock;

  const hasFooterAudit =
    customization.showQrCode ||
    customization.showPrintTimestamp ||
    customization.showVerificationHash;

  const hasSignatures =
    customization.showEmployeeSignature || customization.showAuthorizedSignature;

  const isPaidStatus = disbursement?.status === 'paid';
  const paidAmt = isPaidStatus
    ? (disbursement?.paidAmount ?? 0) > 0
      ? disbursement!.paidAmount
      : row.netSalary
    : 0;
  const dueAmt = Math.max(0, row.netSalary - paidAmt);
  const isPartialPaid = isPaidStatus && paidAmt > 0.01 && dueAmt > 0.01;
  const statusShort = isPartialPaid ? 'PARTIAL' : isPaidStatus ? 'PAID' : 'UNPAID';

  const qrPayload = [
    settings.factoryName || 'PAYSLIP',
    monthConfig.monthKey,
    row.employee.employeeId,
    `NET:${visibleNet}`,
    statusShort,
    verificationCode,
  ].join('|');

  const bonusSourceLabel = getAttendanceBonusSourceLabel(row.attendanceBonusSource, isEn);

  return (
    <div className="payslip-80mm-page mx-auto w-full max-w-[80mm] rounded-lg border border-slate-300 bg-white p-3 text-slate-900 print-avoid-break print:rounded-none print:border-slate-800 print:p-2 print:shadow-none space-y-2">
      {/* 1. Factory Header */}
      {hasHeader && (
        <div className="border-b border-dashed border-slate-400 pb-2 text-center">
          {customization.showFactoryLogoName && (
            <div className="flex items-center justify-center gap-2">
              {settings.factoryLogo && (
                <img
                  src={settings.factoryLogo}
                  alt={settings.factoryName}
                  className="h-8 w-8 shrink-0 rounded border border-slate-200 object-contain"
                />
              )}
              <h3 className="text-[13px] font-bold leading-tight text-slate-900 break-words">
                {settings.factoryName}
              </h3>
            </div>
          )}
          {customization.showFactoryAddress && settings.factoryAddress && (
            <p className="mt-0.5 text-[10px] leading-snug text-slate-600 break-words">
              {settings.factoryAddress}
            </p>
          )}
          {(customization.showPayslipTitleMonth || customization.showSerialNo) && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-1 text-[10px]">
              <span className="font-bold uppercase tracking-wide text-slate-900">
                {customization.showPayslipTitleMonth ? (isEn ? 'PAYSLIP' : 'বেতন স্লিপ') : ''}
                {customization.showSerialNo && (
                  <span className="ml-1 font-mono-num font-semibold text-slate-600">
                    #{String(row.serial).padStart(2, '0')}
                  </span>
                )}
                {customization.showPayslipTitleMonth &&
                  customization.showLockedBadge &&
                  monthConfig.isLocked && (
                    <span className="ml-1.5 rounded border border-emerald-300 bg-emerald-50 px-1 py-px text-[9px] font-semibold normal-case text-emerald-800 print:border-slate-700 print:bg-white print:text-slate-900">
                      {isEn ? 'Locked' : 'চূড়ান্ত'}
                    </span>
                  )}
              </span>
              {customization.showPayslipTitleMonth && (
                <span className="font-semibold text-slate-700 shrink-0">
                  {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
                </span>
              )}
            </div>
          )}
          {customization.showPayPeriod && (
            <div className="mt-0.5 text-[9.5px] text-slate-500 font-mono-num">
              {isEn ? 'Period: ' : 'বেতনকাল: '}
              {formatPayPeriodLabel(monthConfig.year, monthConfig.month, isEn)}
            </div>
          )}
        </div>
      )}

      {/* 2. Employee Details */}
      {hasEmpDetails && (
        <div className="space-y-0.5 text-[10.5px] leading-tight">
          <div className="flex items-start gap-2">
            {customization.showEmpPhoto && row.employee.photo && (
              <img
                src={row.employee.photo}
                alt={row.employee.name}
                className="h-10 w-10 shrink-0 rounded border border-slate-200 object-cover"
              />
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              {customization.showEmpIdJoin && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <div className="min-w-0">
                    <span className="text-slate-500">{isEn ? 'ID: ' : 'আইডি: '}</span>
                    <ClickableWorkerTrigger
                      employeeId={row.employee.employeeId}
                      label={row.employee.employeeId}
                      variant="id"
                      onOpenProfile={onOpenEmployeeProfile}
                      language={settings.language}
                    />
                  </div>
                  <div className="shrink-0 text-[10px] text-slate-600 font-mono-num">
                    {isEn ? 'Joined: ' : 'যোগদান: '}{row.employee.joiningDate || '—'}
                  </div>
                </div>
              )}
              {customization.showEmpName && (
                <div className="min-w-0 break-words">
                  <span className="text-slate-500">{isEn ? 'Name: ' : 'নাম: '}</span>
                  <ClickableWorkerTrigger
                    employeeId={row.employee.employeeId}
                    label={row.employee.name}
                    variant="name"
                    onOpenProfile={onOpenEmployeeProfile}
                    language={settings.language}
                    className="font-bold break-words"
                  />
                </div>
              )}
              {customization.showEmpDesignation && (
                <div className="min-w-0 break-words">
                  <span className="text-slate-500">{isEn ? 'Designation: ' : 'পদবি: '}</span>
                  <span className="font-medium text-slate-800">{row.employee.designation || '—'}</span>
                </div>
              )}
            </div>
          </div>
          {customization.showEmpDeptSection && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Dept / Section: ' : 'বিভাগ / সেকশন: '}</span>
              <span className="font-medium text-slate-800">
                {row.employee.department}
                {row.employee.section ? ` · ${row.employee.section}` : ''}
              </span>
            </div>
          )}
          {customization.showEmploymentMeta && employmentMetaParts.length > 0 && (
            <div className="min-w-0 break-words text-[9.5px] text-slate-600">
              {isEn ? 'Type: ' : 'ধরন: '}
              <span className="font-medium text-slate-800">{employmentMetaParts.join(' · ')}</span>
            </div>
          )}
          {customization.showEmpContactId &&
            (row.employee.mobile || row.employee.nidNumber || row.employee.punchCardId) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-600 font-mono-num">
                {row.employee.mobile && (
                  <span>
                    {isEn ? 'Mob: ' : 'মোবা: '}{row.employee.mobile}
                  </span>
                )}
                {row.employee.nidNumber && <span>NID: {row.employee.nidNumber}</span>}
                {row.employee.punchCardId && (
                  <span>
                    {isEn ? 'Punch: ' : 'পাঞ্চ: '}{row.employee.punchCardId}
                  </span>
                )}
              </div>
            )}
          {customization.showEmpPayment && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Payment: ' : 'পেমেন্ট: '}</span>
              <span className="font-semibold text-slate-900">{paymentDisplay}</span>
            </div>
          )}
          {customization.showBankBranchDetails && hasBankBranchInfo && (
            <div className="text-[9.5px] text-slate-600 break-words">
              {row.employee.accountHolderName && (
                <span>
                  {isEn ? 'A/C: ' : 'হিসাবধারী: '}{row.employee.accountHolderName}
                </span>
              )}
              {row.employee.branchName && (
                <span>
                  {row.employee.accountHolderName ? ' · ' : ''}
                  {isEn ? 'Br: ' : 'শাখা: '}{row.employee.branchName}
                </span>
              )}
              {row.employee.routingNumber && (
                <span className="font-mono-num">
                  {row.employee.accountHolderName || row.employee.branchName ? ' · ' : ''}
                  {isEn ? 'Routing: ' : 'রাউটিং: '}{row.employee.routingNumber}
                </span>
              )}
            </div>
          )}
          {customization.showEmpStatutoryIds && (row.employee.tinNumber || row.employee.pfMemberId) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-600 font-mono-num">
              {row.employee.tinNumber && <span>e-TIN: {row.employee.tinNumber}</span>}
              {row.employee.pfMemberId && <span>PF: {row.employee.pfMemberId}</span>}
            </div>
          )}
          {customization.showStatutoryExtra && (row.employee.taxZone || row.employee.pfJoinDate) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-600">
              {row.employee.taxZone && (
                <span>
                  {isEn ? 'Tax Zone: ' : 'ট্যাক্স জোন: '}{row.employee.taxZone}
                </span>
              )}
              {row.employee.pfJoinDate && (
                <span className="font-mono-num">
                  {isEn ? 'PF Join: ' : 'PF যোগদান: '}{row.employee.pfJoinDate}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Attendance Summary & Policy */}
      {hasAttendanceDetails && (
        <div className="border-y border-dashed border-slate-400 py-1.5 text-[10px] space-y-1">
          {customization.showAttendanceStrip && (
            <div className="grid grid-cols-3 gap-x-2 gap-y-0.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Present (P)' : 'উপস্থিত(P)'}</span>
                <span className="font-mono-num font-bold text-slate-900">{row.presentDays}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Absent (A)' : 'অনুপঃ(A)'}</span>
                <span className="font-mono-num font-bold text-rose-700 print:text-slate-900">
                  {row.absentDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Half Day (H)' : 'অর্ধ(H)'}</span>
                <span className="font-mono-num font-bold text-amber-700 print:text-slate-900">
                  {row.halfDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Weekly (W)' : 'সাপ্তাঃ(W)'}</span>
                <span className="font-mono-num font-bold text-sky-700 print:text-slate-900">
                  {row.weeklyHolidayDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Leave (L)' : 'সবেতন(L)'}</span>
                <span className="font-mono-num font-bold text-indigo-700 print:text-slate-900">
                  {row.paidLeaveDays}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-600">{isEn ? 'Public (G)' : 'সরকারি(G)'}</span>
                <span className="font-mono-num font-bold text-violet-700 print:text-slate-900">
                  {row.publicHolidayDays}
                </span>
              </div>
            </div>
          )}
          {(customization.showEffectiveAttendance ||
            (customization.showRosterNightShifts && (row.rosterNightShifts || 0) > 0) ||
            (customization.showLateSummary && (row.lateDays > 0 || row.totalLateMinutes > 0)) ||
            customization.showPayableDaysRate ||
            customization.showCalcBasis) && (
            <div className="space-y-0.5 border-t border-slate-200 pt-1 text-[9.5px] text-slate-600">
              {customization.showEffectiveAttendance && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span>{isEn ? 'Effective Present / Absent' : 'কার্যকর উপস্থিত / অনুপস্থিত'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatHours(row.effectivePresentDays)} /{' '}
                    <span className="text-rose-700 print:text-slate-900">
                      {formatHours(row.effectiveAbsentDays)}
                    </span>
                  </span>
                </div>
              )}
              {customization.showRosterNightShifts && (row.rosterNightShifts || 0) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span>{isEn ? 'Night Shifts (Roster)' : 'নাইট শিফট (রোস্টার)'}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {row.rosterNightShifts} {isEn ? 'nights' : 'রাত'}
                  </span>
                </div>
              )}
              {customization.showLateSummary && (row.lateDays > 0 || row.totalLateMinutes > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span>{isEn ? 'Late Count / Minutes' : 'বিলম্ব (দিন / মিনিট)'}</span>
                  <span className="font-mono-num font-semibold text-amber-800 print:text-slate-900">
                    {row.lateDays} {isEn ? 'd' : 'দিন'} · {row.totalLateMinutes}{' '}
                    {isEn ? 'min' : 'মিনিট'}
                  </span>
                </div>
              )}
              {customization.showPayableDaysRate && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span>{isEn ? 'Payable Days / Daily Rate' : 'প্রদেয় দিন / দৈনিক হার'}</span>
                  <span className="font-mono-num font-semibold text-slate-800">
                    {row.payableDaysUsed} {isEn ? 'd' : 'দিন'} ·{' '}
                    {formatBDT(row.perDayDeductionRate, settings.currency)}
                  </span>
                </div>
              )}
              {customization.showCalcBasis && (
                <div className="flex flex-wrap items-center justify-between gap-1 text-[9.5px] text-slate-500">
                  <span>{isEn ? 'Basis / OT Mode' : 'কর্তনের ভিত্তি / OT'}</span>
                  <span className="font-medium text-slate-700">
                    {getDeductionBasisLabel(monthConfig.deductionBasis, isEn)} ·{' '}
                    {getOtFormulaLabel(monthConfig.otFormulaMode, isEn)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Stacked Receipt Sections */}
      <div className="space-y-2 text-[10.5px] leading-snug">
        {/* 4. Salary Components */}
        {hasSalaryComp && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Regular Salary & Allowances' : 'নির্ধারিত বেতন ও ভাতা'}
            </div>
            {showAmt(customization.showBasic, row.employee.basicSalary) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Basic Salary' : 'মূল বেতন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.basicSalary, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showHouseRent, row.employee.houseRent) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'House Rent' : 'বাড়িভাড়া'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.houseRent, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showMedical, row.employee.medicalAllowance) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.medicalAllowance, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showTransport, row.employee.transportAllowance) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.transportAllowance, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showOtherAllowance, row.employee.otherAllowance) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.otherAllowance, settings.currency)}
                </span>
              </div>
            )}
            {customization.showGrossSalary && (!customization.hideZeroRows || visibleGross > 0) && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-bold text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Gross Salary' : 'মোট বেতন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(visibleGross, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 5. OT & Bonuses */}
        {hasOtBonus && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Overtime & Bonuses' : 'ওভারটাইম ও বোনাস'}
            </div>
            {showAmt(customization.showRegularOt, row.regularOtAmount) && (
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-slate-600">
                    {isEn ? 'Regular OT' : 'সাধারণ OT'} ({formatHours(row.totalRegularOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {row.regularOtRate})
                  </span>
                  <span className="font-mono-num shrink-0 whitespace-nowrap">
                    {formatBDT(row.regularOtAmount, settings.currency)}
                  </span>
                </div>
                {customization.showOtBreakdown &&
                  (row.dailyRegularOtHours > 0 || row.extraRegularOtHours > 0) && (
                    <div className="pl-2 text-[9.5px] text-slate-500 font-mono-num">
                      {isEn ? 'Daily:' : 'দৈনিক:'} {formatHours(row.dailyRegularOtHours)} ·{' '}
                      {isEn ? 'Extra:' : 'অতিরিক্ত:'} {formatHours(row.extraRegularOtHours)}
                    </div>
                  )}
              </div>
            )}
            {showAmt(customization.showHolidayOt, row.holidayOtAmount) && (
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-slate-600">
                    {isEn ? 'Holiday OT' : 'ছুটির দিনের OT'} ({formatHours(row.totalHolidayOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {row.holidayOtRate})
                  </span>
                  <span className="font-mono-num shrink-0 whitespace-nowrap">
                    {formatBDT(row.holidayOtAmount, settings.currency)}
                  </span>
                </div>
                {customization.showOtBreakdown &&
                  (row.dailyHolidayOtHours > 0 || row.extraHolidayOtHours > 0) && (
                    <div className="pl-2 text-[9.5px] text-slate-500 font-mono-num">
                      {isEn ? 'Daily:' : 'দৈনিক:'} {formatHours(row.dailyHolidayOtHours)} ·{' '}
                      {isEn ? 'Extra:' : 'অতিরিক্ত:'} {formatHours(row.extraHolidayOtHours)}
                    </div>
                  )}
              </div>
            )}
            {showAmt(customization.showAttendanceBonus, row.attendanceBonus) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">
                  {isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস'}
                  {customization.showAttendanceBonusSource && bonusSourceLabel && (
                    <span className="ml-1 text-[9.5px] text-slate-500">({bonusSourceLabel})</span>
                  )}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.attendanceBonus, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showFestivalBonus, row.festivalBonus) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Festival Bonus' : 'উৎসব বোনাস'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.festivalBonus, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showProductionBonus, row.productionBonus) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.productionBonus, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showNightAllowance, row.nightAllowance) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">
                  {isEn
                    ? `Night Allowance${row.rosterNightShifts ? ` (${row.rosterNightShifts} nights)` : ''}`
                    : `নাইট ভাতা${row.rosterNightShifts ? ` (${row.rosterNightShifts} রাত)` : ''}`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.nightAllowance, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showOtherBonus, row.otherBonus) && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.otherBonus, settings.currency)}
                </span>
              </div>
            )}
            {customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0 && (
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-slate-600">{isEn ? 'Recurring Allowance' : 'স্থায়ী ভাতা'}</span>
                  <span className="font-mono-num shrink-0 whitespace-nowrap">
                    {formatBDT(row.recurringAllowance || 0, settings.currency)}
                  </span>
                </div>
                {customization.showAdjustmentDetails && extras.recurringAllowances.length > 0 && (
                  <div className="space-y-0.5 pl-2 text-[9.5px] text-slate-500">
                    {extras.recurringAllowances.map((it) => (
                      <div key={it.id} className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words">• {it.name}</span>
                        <span className="font-mono-num shrink-0">
                          {formatBDT(it.amount, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {customization.showArrears && (row.arrearAmount || 0) > 0 && (
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-slate-600">{isEn ? 'Salary Arrears' : 'বকেয়া বেতন'}</span>
                  <span className="font-mono-num shrink-0 whitespace-nowrap">
                    {formatBDT(row.arrearAmount || 0, settings.currency)}
                  </span>
                </div>
                {customization.showAdjustmentDetails && extras.arrearItems.length > 0 && (
                  <div className="space-y-0.5 pl-2 text-[9.5px] text-slate-500">
                    {extras.arrearItems.map((ar) => (
                      <div key={ar.id} className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words">
                          • {ar.note || `${ar.fromDate}–${ar.toDate}`}
                        </span>
                        <span className="font-mono-num shrink-0">
                          {formatBDT(ar.amount, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {customization.showTotalOtBonus && (!customization.hideZeroRows || visibleOtBonus > 0) && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-bold text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Total OT + Bonus' : 'মোট OT + বোনাস'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(visibleOtBonus, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 6. Deductions */}
        {hasDeductions && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Deductions' : 'কর্তন'}
            </div>
            {showAmt(customization.showAttendanceDeduction, row.attendanceDeduction) && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn
                    ? `Absence (${formatHours(row.effectiveAbsentDays)} days)`
                    : `অনুপস্থিতি (${formatHours(row.effectiveAbsentDays)} দিন)`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.attendanceDeduction, settings.currency)}
                </span>
              </div>
            )}
            {showAmt(customization.showOtherDeduction, row.otherDeduction) && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.otherDeduction, settings.currency)}
                </span>
              </div>
            )}
            {customization.showLoanDeduction && (row.loanDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.loanDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn
                    ? `Late Penalty (${row.latePenaltyDays || 0}d)`
                    : `বিলম্ব জরিমানা (${row.latePenaltyDays || 0} দিন)`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.latePenaltyAmount || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0 && (
              <div className="space-y-0.5">
                <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                  <span className="min-w-0 break-words">{isEn ? 'Recurring Deduction' : 'স্থায়ী কর্তন'}</span>
                  <span className="font-mono-num shrink-0 whitespace-nowrap">
                    -{formatBDT(row.recurringDeduction || 0, settings.currency)}
                  </span>
                </div>
                {customization.showAdjustmentDetails && extras.recurringDeductions.length > 0 && (
                  <div className="space-y-0.5 pl-2 text-[9.5px] text-slate-500">
                    {extras.recurringDeductions.map((it) => (
                      <div key={it.id} className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words">• {it.name}</span>
                        <span className="font-mono-num shrink-0">
                          -{formatBDT(it.amount, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {customization.showTaxDeduction && (row.taxDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Income Tax (TDS)' : 'আয়কর (TDS)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.taxDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn ? 'Provident Fund (Emp)' : 'প্রভিডেন্ট ফান্ড (কর্মী)'}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.pfEmployeeDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showPfEmployer && (row.pfEmployerContribution || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-[9.5px] text-teal-800 print:text-slate-700">
                <span className="min-w-0 break-words">
                  {isEn ? 'Employer PF (info)' : 'কোম্পানি PF অংশ (তথ্য)'}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  +{formatBDT(row.pfEmployerContribution || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showDeductionNote && row.deductionNote && (
              <div className="text-[9.5px] text-slate-600 break-words">
                {isEn ? 'Note: ' : 'নোট: '}{row.deductionNote}
              </div>
            )}
            {customization.showTotalDeduction && (!customization.hideZeroRows || visibleDeductions > 0) && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-semibold text-rose-800 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(visibleDeductions, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 7. Net Payable & Amount in Words */}
      {customization.showNetPayable && (
        <div className="rounded border border-slate-800 bg-teal-50/70 px-2.5 py-1.5 print:bg-white">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-900">
              {hasHiddenAmountFields
                ? isEn
                  ? 'Visible Net Payable'
                  : 'দৃশ্যমান নিট প্রদেয়'
                : isEn
                  ? 'Net Payable'
                  : 'নিট প্রদেয় বেতন'}
            </span>
            <span className="font-mono-num text-[15px] font-bold text-teal-900 print:text-slate-950 shrink-0 whitespace-nowrap">
              {formatBDT(visibleNet, settings.currency)}
            </span>
          </div>
          {customization.showAmountInWords && (
            <div className="mt-1 border-t border-dashed border-slate-400 pt-1 text-[9.5px] leading-snug text-slate-800 break-words">
              <span className="font-semibold">{isEn ? 'In Words: ' : 'কথায়: '}</span>
              {formatAmountInWords(visibleNet, settings.currency, settings.language)}
            </div>
          )}
          {customization.showPaymentStatus && (
            <div className="mt-1 space-y-0.5 border-t border-slate-300/80 pt-1 text-[9.5px] text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 font-semibold">
                  {isPartialPaid ? (
                    <>
                      <Clock className="h-3 w-3 text-amber-600" />
                      <span className="text-amber-800 print:text-slate-900">
                        {isEn ? 'Status: Partial Paid' : 'অবস্থা: আংশিক পরিশোধিত'}
                      </span>
                    </>
                  ) : isPaidStatus ? (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-emerald-700" />
                      <span className="text-emerald-800 print:text-slate-900">
                        {isEn ? 'Status: Paid' : 'অবস্থা: পরিশোধিত'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3 w-3 text-amber-600" />
                      <span className="text-amber-800 print:text-slate-700">
                        {isEn ? 'Status: Unpaid' : 'অবস্থা: বাকি'}
                      </span>
                    </>
                  )}
                </span>
                {isPaidStatus && (
                  <span className="font-mono-num text-[9px] text-slate-600">
                    {disbursement.paymentDate}
                    {disbursement.referenceNo ? ` · ${isEn ? 'Ref' : 'রেফ'}: ${disbursement.referenceNo}` : ''}
                    {companyAccount ? ` · ${companyAccount.label}` : ''}
                  </span>
                )}
              </div>
              {isPartialPaid && (
                <div className="font-mono-num text-[9px] text-slate-700">
                  {isEn ? 'Paid:' : 'পরিশোধ:'} {formatBDT(paidAmt, settings.currency)} ·{' '}
                  <span className="font-semibold text-amber-800 print:text-slate-900">
                    {isEn ? 'Due:' : 'বাকি:'} {formatBDT(dueAmt, settings.currency)}
                  </span>
                </div>
              )}
              {customization.showDisbursementNote && disbursement?.note && (
                <div className="text-[9.5px] text-slate-600 break-words">
                  {isEn ? 'Payment Note: ' : 'পেমেন্ট মন্তব্য: '}{disbursement.note}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 7b. Balances & YTD Summary */}
      {hasBalancesBlock && (
        <div className="space-y-1 border-t border-dashed border-slate-400 pt-1.5 text-[9.5px] text-slate-700">
          {hasLeaveBalanceBlock && extras.leaveBalance && (() => {
            const compOff = extras.leaveBalance.customBalances?.find((cb) => cb.code === 'comp_off');
            const compNet = compOff ? (compOff.rawRemaining ?? compOff.remaining) : 0;
            return (
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-slate-600">
                  {isEn ? 'Leave Left (A/C/S)' : 'অবশিষ্ট ছুটি (বা/নৈ/অ)'}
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
          {hasLoanBalanceBlock && (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-slate-600">{isEn ? 'Loan Balance' : 'লোনের বাকি স্থিতি'}</span>
              <span className="font-mono-num font-semibold text-rose-800 print:text-slate-900">
                {formatBDT(extras.loanSummary.remainingBalance, settings.currency)}
                {extras.loanSummary.remainingInstallments > 0
                  ? ` (${extras.loanSummary.remainingInstallments} ${isEn ? 'inst' : 'কিস্তি'})`
                  : ''}
              </span>
            </div>
          )}
          {hasPfBalanceBlock && (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-slate-600">{isEn ? 'Total PF Balance' : 'মোট সঞ্চিত PF'}</span>
              <span className="font-mono-num font-semibold text-teal-800 print:text-slate-900">
                {formatBDT(extras.pfSummary.totalBalance, settings.currency)}
              </span>
            </div>
          )}
          {hasYtdBlock && (
            <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1 space-y-0.5 print:bg-white print:border-slate-500">
              <div className="font-semibold text-slate-800">
                {isEn ? `YTD Summary (${monthConfig.year})` : `বার্ষিক সারাংশ (${monthConfig.year})`}
              </div>
              {ytdSummary && (
                <>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-slate-600">{isEn ? 'YTD Gross' : 'মোট গ্রস আয়'}</span>
                    <span className="font-mono-num font-semibold">
                      {formatBDT(ytdSummary.totalGross, settings.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-slate-600">{isEn ? 'YTD TDS' : 'মোট TDS'}</span>
                    <span className="font-mono-num font-semibold">
                      {formatBDT(ytdSummary.totalTaxDeducted, settings.currency)}
                    </span>
                  </div>
                </>
              )}
              {extras.pfSummary.ytdTotal > 0 && (
                <div className="flex items-center justify-between gap-1">
                  <span className="text-slate-600">{isEn ? 'YTD PF' : 'মোট PF'}</span>
                  <span className="font-mono-num font-semibold">
                    {formatBDT(extras.pfSummary.ytdTotal, settings.currency)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Custom Text Note */}
      {customization.customText.trim() && (
        <div className="rounded border border-dashed border-slate-400 bg-slate-50 p-2 text-[10px] text-slate-700 break-words">
          <div className="font-semibold text-slate-900 mb-0.5">
            {isEn ? 'Special Note / Message:' : 'বিশেষ নোট / বার্তা:'}
          </div>
          <p className="whitespace-pre-wrap leading-tight">{customization.customText.trim()}</p>
        </div>
      )}

      {/* 8. Signatures */}
      {hasSignatures && (
        <div className="grid grid-cols-2 gap-3 pt-2 text-[9.5px] text-slate-700">
          {customization.showEmployeeSignature ? (
            <div className="min-w-0 text-center">
              <div className="border-t border-slate-400 pt-1 font-medium">
                {isEn ? 'Employee Signature' : 'শ্রমিকের স্বাক্ষর'}
              </div>
            </div>
          ) : (
            <div />
          )}
          {customization.showAuthorizedSignature ? (
            <div className="min-w-0 text-center">
              <div className="border-t border-slate-400 pt-1 font-medium">
                {isEn ? 'Authorized Signature' : 'অনুমোদিত স্বাক্ষর'}
              </div>
            </div>
          ) : (
            <div />
          )}
        </div>
      )}

      {/* 9. Verification QR & Footer Timestamp */}
      {hasFooterAudit && (
        <div className="flex items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-1.5 text-[9.5px] text-slate-500">
          <div className="min-w-0 space-y-0.5 break-words">
            {customization.showVerificationHash && (
              <div className="font-mono-num text-slate-700">
                {isEn ? 'Verify: ' : 'কোড: '}
                <span className="font-semibold">{verificationCode}</span>
              </div>
            )}
            {customization.showPrintTimestamp && printTimestamp && (
              <div>
                {isEn ? 'Printed: ' : 'প্রিন্ট: '}{printTimestamp}
              </div>
            )}
          </div>
          {customization.showQrCode && (
            <PayslipQrCode
              payload={qrPayload}
              sizeClass="h-14 w-14"
              alt={isEn ? 'Payslip verification QR code' : 'পে-স্লিপ যাচাই QR কোড'}
            />
          )}
        </div>
      )}
    </div>
  );
}

interface SingleEmployeePayslipPayload {
  row: CalculatedSalaryRow;
  disbursement: SalaryDisbursement | null;
  leaveBalance: EmployeeLeaveBalance | null;
  loans: EmployeeLoan[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
}

export default function SalarySlipView({
  settings,
  monthConfig,
  salaryRows,
  shifts = [],
  rosterEntries = [],
  paymentMethods = [],
  companyPaymentAccounts = [],
  disbursements = [],
  leaveBalances = [],
  loans = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  initialEmployeeId,
  revision = 0,
  onRequestPrintAllData,
  onOpenEmployeeProfile,
}: SalarySlipViewProps) {
  const disbByEmpId = useMemo(() => {
    const map = new Map<string, SalaryDisbursement>();
    for (const d of disbursements) map.set(d.employeeId, d);
    return map;
  }, [disbursements]);
  const accById = useMemo(() => {
    const map = new Map<number, CompanyPaymentAccount>();
    for (const a of companyPaymentAccounts) map.set(a.id, a);
    return map;
  }, [companyPaymentAccounts]);
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const conditionOptions = useMemo(
    () => (isEn ? getPayslipConditionOptionsEn(currSym) : getPayslipConditionOptionsBn(currSym)),
    [isEn, currSym]
  );

  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [selectedEmpId, setSelectedEmpId] = useState<string>(
    initialEmployeeId || salaryRows[0]?.employee.employeeId || ''
  );
  const [printAllMode, setPrintAllMode] = useState(false);
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [customization, setCustomization] = useState<PayslipCustomizationState>(loadSavedCustomization);
  const [ytdByEmpId, setYtdByEmpId] = useState<Map<string, PayslipYtdSummary>>(() => new Map());
  const [serverRows, setServerRows] = useState<CalculatedSalaryRow[] | null>(null);
  const [serverOverallTotal, setServerOverallTotal] = useState<number>(salaryRows.length);
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [serverSections, setServerSections] = useState<string[]>([]);
  const [serverDesignations, setServerDesignations] = useState<string[]>([]);
  const [singlePayslipData, setSinglePayslipData] = useState<SingleEmployeePayslipPayload | null>(null);

  const customizationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  useEffect(() => {
    try {
      localStorage.setItem(PAYSLIP_STORAGE_KEY, JSON.stringify(customization));
    } catch {}
  }, [customization]);

  useEffect(() => {
    if (!customization.showYtdSummary) return;
    let cancelled = false;
    const fromMonth = `${monthConfig.year}-01`;
    const toMonth = monthConfig.monthKey;
    apiFetch(`/api/reports/tds-ytd?fromMonth=${encodeURIComponent(fromMonth)}&toMonth=${encodeURIComponent(toMonth)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload || !Array.isArray(payload.employees)) return;
        const map = new Map<string, PayslipYtdSummary>();
        for (const emp of payload.employees) {
          map.set(emp.employeeId, {
            totalGross: Number(emp.totalGross) || 0,
            totalTaxDeducted: Number(emp.totalTaxDeducted) || 0,
          });
        }
        setYtdByEmpId(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customization.showYtdSummary, monthConfig.year, monthConfig.monthKey]);

  useEffect(() => {
    if (!customizationOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (customizationRef.current && !customizationRef.current.contains(e.target as Node)) {
        setCustomizationOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [customizationOpen]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({
      year: String(monthConfig.year),
      month: String(monthConfig.month),
      page: '1',
      pageSize: 'all',
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (filters.deptFilter !== 'ALL') params.set('department', filters.deptFilter);
    if (filters.sectionFilter !== 'ALL') params.set('section', filters.sectionFilter);
    if (filters.designationFilter !== 'ALL') params.set('designation', filters.designationFilter);
    if (filters.categoryFilter !== 'ALL') params.set('category', filters.categoryFilter);
    if (filters.shiftFilter !== 'ALL') params.set('shift', filters.shiftFilter);
    if (filters.conditionFilter !== 'ALL') params.set('condition', filters.conditionFilter);

    apiFetch(`/api/salary/paged?${params.toString()}`, {signal: controller.signal})
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          payload: {
            rows?: CalculatedSalaryRow[];
            overallTotal?: number;
            departments?: string[];
            sections?: string[];
            designations?: string[];
          } | null
        ) => {
          if (!active || !payload) return;
          setServerRows(Array.isArray(payload.rows) ? payload.rows : []);
          setServerOverallTotal(Number(payload.overallTotal) || 0);
          setServerDepartments(Array.isArray(payload.departments) ? payload.departments : []);
          setServerSections(Array.isArray(payload.sections) ? payload.sections : []);
          setServerDesignations(Array.isArray(payload.designations) ? payload.designations : []);
        }
      )
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    monthConfig.year,
    monthConfig.month,
    debouncedSearch,
    filters.deptFilter,
    filters.sectionFilter,
    filters.designationFilter,
    filters.categoryFilter,
    filters.shiftFilter,
    filters.conditionFilter,
    revision,
  ]);

  const printTimestamp = useMemo(
    () => formatPrintTimestamp(monthConfig.updatedAt, isEn),
    [monthConfig.updatedAt, isEn]
  );

  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);
  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);
  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const clientFilteredRows = useMemo(() => {
    if (salaryRows.length === 0) return [];
    return salaryRows.filter((r) => {
      if (!matchesWorkerFilters(r.employee, filters, rosterShiftMap)) return false;
      if (filters.conditionFilter === 'STATUS_PAID') {
        const d = disbByEmpId.get(r.employee.employeeId);
        if (d?.status !== 'paid') return false;
        const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
        return paidAmt >= r.netSalary - 0.01;
      }
      if (filters.conditionFilter === 'STATUS_PARTIAL') {
        const d = disbByEmpId.get(r.employee.employeeId);
        if (d?.status !== 'paid') return false;
        const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
        return paidAmt > 0.01 && paidAmt < r.netSalary - 0.01;
      }
      if (filters.conditionFilter === 'STATUS_UNPAID') {
        return disbByEmpId.get(r.employee.employeeId)?.status !== 'paid';
      }
      if (filters.conditionFilter === 'HAS_OT') return r.totalOtAmount > 0;
      if (filters.conditionFilter === 'HAS_BONUS') {
        return r.totalBonus > 0 || (r.recurringAllowance || 0) > 0 || (r.arrearAmount || 0) > 0;
      }
      if (filters.conditionFilter === 'HAS_DEDUCTION') return r.totalDeduction > 0;
      if (filters.conditionFilter === 'FULL_ATTENDANCE') {
        return r.absentDays === 0 && r.halfDays === 0;
      }
      if (filters.conditionFilter === 'PAYMENT_CASH') {
        return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category === 'cash';
      }
      if (filters.conditionFilter === 'PAYMENT_DIGITAL') {
        return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category !== 'cash';
      }
      return true;
    });
  }, [salaryRows, filters, rosterShiftMap, paymentMethods, disbByEmpId]);

  const filteredRows = serverRows !== null ? serverRows : clientFilteredRows;
  const effectiveOverallTotal =
    serverRows !== null ? serverOverallTotal : salaryRows.length;

  const payslipResetKey = `${monthConfig.monthKey}|${JSON.stringify(filters)}|${printAllMode ? 'all' : 'single'}`;
  const payslipPagination = usePagination(filteredRows, {
    resetKey: payslipResetKey,
  });

  useEffect(() => {
    if (initialEmployeeId) setSelectedEmpId(initialEmployeeId);
  }, [initialEmployeeId]);

  useEffect(() => {
    if (filteredRows.length === 0) return;
    if (!filteredRows.some((r) => r.employee.employeeId === selectedEmpId)) {
      setSelectedEmpId(filteredRows[0].employee.employeeId);
    }
  }, [filteredRows, selectedEmpId]);

  const currentIndex = Math.max(
    0,
    filteredRows.findIndex((r) => r.employee.employeeId === selectedEmpId)
  );
  const currentRow = filteredRows[currentIndex] || filteredRows[0];

  useEffect(() => {
    if (printAllMode) return;
    const empId = currentRow?.employee.employeeId;
    if (!empId) {
      setSinglePayslipData(null);
      return;
    }
    const controller = new AbortController();
    let active = true;
    apiFetch(
      `/api/payslip/${encodeURIComponent(empId)}?year=${monthConfig.year}&month=${monthConfig.month}`,
      {signal: controller.signal}
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: SingleEmployeePayslipPayload | null) => {
        if (!active || !payload || !payload.row) return;
        setSinglePayslipData(payload);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [printAllMode, currentRow?.employee.employeeId, monthConfig.year, monthConfig.month, revision]);

  const toggleField = (key: BoolFieldKey) => {
    setCustomization((prev) => ({...prev, [key]: !prev[key]}));
  };

  return (
    <div className="space-y-5 print:space-y-0">
      {/* Controls & Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Salary Slip / Payslip' : 'বেতন স্লিপ'}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn
                ? '80mm thermal printer friendly — print directly or choose "Save as PDF".'
                : '৮০ মিমি থার্মাল প্রিন্টার উপযোগী — সরাসরি প্রিন্ট করুন অথবা PDF হিসেবে সংরক্ষণ করুন।'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center shrink-0">
            {/* Customization Popover Toggle */}
            <div ref={customizationRef} className="relative order-1">
              <button
                type="button"
                onClick={() => setCustomizationOpen((v) => !v)}
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shadow-sm transition-colors"
              >
                <SlidersHorizontal className="h-4 w-4 text-teal-700 shrink-0" />
                <span>{isEn ? 'Print Fields' : 'প্রিন্ট ফিল্ড'}</span>
              </button>

              {customizationOpen && (
                <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-50 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-900">
                      {isEn ? 'Payslip Field Customization' : 'পে-স্লিপ ফিল্ড কাস্টমাইজেশন'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomizationOpen(false)}
                      aria-label={isEn ? 'Close customization panel' : 'কাস্টমাইজেশন প্যানেল বন্ধ করুন'}
                      className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Quick Presets & Hide Zero Rows */}
                  <div className="space-y-2 border-b border-slate-100 pb-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCustomization((prev) => ({
                            ...DEFAULT_CUSTOMIZATION,
                            customText: prev.customText,
                          }))
                        }
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          !customization.hideZeroRows && customization.showQrCode && customization.showFactoryAddress
                            ? 'border-teal-600 bg-teal-50 text-teal-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {isEn ? 'Full Details' : 'ফুল (সব তথ্য)'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomization((prev) => ({
                            ...COMPACT_THERMAL_CUSTOMIZATION,
                            customText: prev.customText,
                          }))
                        }
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          customization.hideZeroRows && !customization.showQrCode && !customization.showFactoryAddress
                            ? 'border-teal-600 bg-teal-50 text-teal-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {isEn ? 'Compact Thermal' : 'কমপ্যাক্ট থার্মাল'}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer rounded-lg bg-slate-50 hover:bg-slate-100 px-2 py-1.5 border border-slate-200/80">
                      <input
                        type="checkbox"
                        checked={customization.hideZeroRows}
                        onChange={() => toggleField('hideZeroRows')}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                      />
                      <span className="font-medium text-slate-800">
                        {isEn ? 'Hide zero-amount rows' : 'শূন্য টাকার খাত লুকান'}
                      </span>
                    </label>
                  </div>

                  <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                    {PRINT_FIELD_GROUPS.map((group, idx) => (
                      <div
                        key={group.titleEn}
                        className={`space-y-1.5 ${idx > 0 ? 'border-t border-slate-100 pt-2' : ''}`}
                      >
                        <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                          {isEn ? group.titleEn : group.titleBn}
                        </div>
                        {group.fields.map((f) => (
                          <label
                            key={f.key}
                            className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded"
                          >
                            <input
                              type="checkbox"
                              checked={customization[f.key]}
                              onChange={() => toggleField(f.key)}
                              className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                            />
                            <span className="text-slate-800">{isEn ? f.labelEn : f.labelBn}</span>
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 pt-2 space-y-1.5">
                    <label className="block font-semibold text-slate-700">
                      {isEn ? 'Custom Text / Note:' : 'কাস্টম নোট / বার্তা:'}
                    </label>
                    <textarea
                      value={customization.customText}
                      onChange={(e) =>
                        setCustomization((prev) => ({...prev, customText: e.target.value}))
                      }
                      placeholder={
                        isEn
                          ? 'Write a special note to show on payslips...'
                          : 'স্লিপে প্রদর্শনের জন্য বিশেষ বার্তা লিখুন...'
                      }
                      rows={2}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => setCustomization(DEFAULT_CUSTOMIZATION)}
                      className="text-[11px] font-medium text-rose-600 hover:underline"
                    >
                      {isEn ? 'Reset Default' : 'ডিফল্ট রিসেট'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomizationOpen(false)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      {isEn ? 'Done' : 'সম্পন্ন'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setPrintAllMode((v) => {
                  const next = !v;
                  if (next) {
                    void onRequestPrintAllData?.();
                  }
                  return next;
                });
              }}
              disabled={filteredRows.length === 0}
              className={`col-span-2 sm:col-span-1 order-3 sm:order-2 inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap disabled:opacity-50 ${
                printAllMode
                  ? 'border-teal-700 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              {printAllMode
                ? isEn
                  ? 'Single Payslip'
                  : 'একক স্লিপ দেখুন'
                : hasActiveFilters
                  ? isEn
                    ? `All Filtered Payslips (${filteredRows.length})`
                    : `ফিল্টারকৃত সব স্লিপ (${filteredRows.length}টি)`
                  : isEn
                    ? `All Staff Payslips (${filteredRows.length})`
                    : `সব শ্রমিকের স্লিপ (${filteredRows.length}টি)`}
            </button>

            <button
              type="button"
              onClick={triggerPrintPdf}
              disabled={filteredRows.length === 0}
              className="order-2 sm:order-3 inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 sm:px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              title={isEn ? 'Print or choose "Save as PDF" in the print dialog' : 'প্রিন্ট করুন অথবা প্রিন্ট ডায়ালগে "Save as PDF" নির্বাচন করুন'}
            >
              <Printer className="h-4 w-4 shrink-0" />
              {isEn ? 'Print / Save PDF' : 'প্রিন্ট / PDF সেভ'}
            </button>
          </div>
        </div>

        <WorkerFilterBar
          className="border-t border-slate-100 pt-4"
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          employees={allEmployees}
          departmentsList={serverDepartments}
          sectionsList={serverSections}
          designationsList={serverDesignations}
          shifts={shifts}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Salary & Payment Statuses' : 'সকল বেতন ও পেমেন্ট অবস্থা'}
          totalCount={effectiveOverallTotal}
          filteredCount={filteredRows.length}
          language={settings.language}
        />
      </div>

      {/* Payslip Preview */}
      {filteredRows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={() => setFilters(createDefaultWorkerFilters())}
            language={settings.language}
          />
        </div>
      ) : printAllMode ? (
        <>
          {filteredRows.length > payslipPagination.pagedItems.length && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-2 text-xs text-teal-900 no-print">
              {isEn
                ? `Showing ${payslipPagination.startIndex + 1}–${payslipPagination.endIndex} of ${filteredRows.length} payslips on screen for fast browsing. Clicking "Print / Save PDF" will include all ${filteredRows.length} filtered payslips.`
                : `দ্রুত দেখার জন্য পর্দায় ${payslipPagination.startIndex + 1}–${payslipPagination.endIndex}টি স্লিপ (মোট ${filteredRows.length}টি) দেখানো হচ্ছে। "প্রিন্ট / PDF সেভ" চাপলে ফিল্টার করা সব ${filteredRows.length}টি স্লিপই প্রিন্ট হবে।`}
            </div>
          )}
          <div className="flex flex-col gap-5 print:block print:space-y-0">
            {filteredRows.map((row, globalIdx) => {
              const onCurrentPage =
                globalIdx >= payslipPagination.startIndex && globalIdx < payslipPagination.endIndex;
              const d = disbByEmpId.get(row.employee.employeeId) || null;
              return (
                <div
                  key={row.employee.employeeId}
                  className={`${onCurrentPage ? '' : 'hidden print:block'} ${
                    globalIdx < filteredRows.length - 1 ? 'print-break-after' : ''
                  }`}
                >
                  <PayslipCard
                    row={row}
                    settings={settings}
                    monthConfig={monthConfig}
                    customization={customization}
                    paymentMethods={paymentMethods}
                    disbursement={d}
                    companyAccount={d?.companyAccountId ? accById.get(d.companyAccountId) || null : null}
                    leaveBalances={leaveBalances}
                    loans={loans}
                    recurringItems={recurringItems}
                    salaryArrears={salaryArrears}
                    pfLedger={pfLedger}
                    ytdSummary={ytdByEmpId.get(row.employee.employeeId) || null}
                    printTimestamp={printTimestamp}
                    onOpenEmployeeProfile={onOpenEmployeeProfile}
                  />
                </div>
              );
            })}
          </div>
          <TablePagination
            page={payslipPagination.page}
            pageSize={payslipPagination.pageSize}
            totalItems={payslipPagination.totalItems}
            totalPages={payslipPagination.totalPages}
            startIndex={payslipPagination.startIndex}
            endIndex={payslipPagination.endIndex}
            onPageChange={payslipPagination.setPage}
            onPageSizeChange={payslipPagination.setPageSize}
            isEn={isEn}
          />
        </>
      ) : (
        currentRow && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 no-print">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  disabled={currentIndex <= 0}
                  onClick={() => {
                    const prev = filteredRows[currentIndex - 1];
                    if (prev) setSelectedEmpId(prev.employee.employeeId);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">{isEn ? 'Previous' : 'পূর্ববর্তী'}</span>
                </button>

                <SearchableWorkerSelect
                  employees={filteredRows.map((row) => row.employee)}
                  value={currentRow.employee.employeeId}
                  onChange={(empId) => {
                    if (empId) setSelectedEmpId(empId);
                  }}
                  language={settings.language}
                  compact
                  className="min-w-0 flex-1 max-w-md"
                  ariaLabel={isEn ? 'Select employee payslip' : 'কর্মীর পে-স্লিপ নির্বাচন করুন'}
                />

                <button
                  type="button"
                  disabled={currentIndex >= filteredRows.length - 1}
                  onClick={() => {
                    const next = filteredRows[currentIndex + 1];
                    if (next) setSelectedEmpId(next.employee.employeeId);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <span className="hidden sm:inline">{isEn ? 'Next' : 'পরবর্তী'}</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="font-mono-num text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0">
                {currentIndex + 1} / {filteredRows.length}{' '}
                <span className="font-normal text-slate-400">
                  {isEn ? 'employees' : 'জন'}
                </span>
              </div>
            </div>

            {(() => {
              const singleMatch =
                singlePayslipData &&
                singlePayslipData.row.employee.employeeId === currentRow.employee.employeeId
                  ? singlePayslipData
                  : null;
              const activeRow = singleMatch ? singleMatch.row : currentRow;
              const d = singleMatch
                ? singleMatch.disbursement
                : disbByEmpId.get(currentRow.employee.employeeId) || null;
              return (
                <PayslipCard
                  row={activeRow}
                  settings={settings}
                  monthConfig={monthConfig}
                  customization={customization}
                  paymentMethods={paymentMethods}
                  disbursement={d}
                  companyAccount={d?.companyAccountId ? accById.get(d.companyAccountId) || null : null}
                  leaveBalances={
                    singleMatch
                      ? singleMatch.leaveBalance
                        ? [singleMatch.leaveBalance]
                        : []
                      : leaveBalances
                  }
                  loans={singleMatch ? singleMatch.loans : loans}
                  recurringItems={singleMatch ? singleMatch.recurringItems : recurringItems}
                  salaryArrears={singleMatch ? singleMatch.salaryArrears : salaryArrears}
                  pfLedger={singleMatch ? singleMatch.pfLedger : pfLedger}
                  ytdSummary={ytdByEmpId.get(currentRow.employee.employeeId) || null}
                  printTimestamp={printTimestamp}
                  onOpenEmployeeProfile={onOpenEmployeeProfile}
                />
              );
            })()}
          </div>
        )
      )}
    </div>
  );
}
