import {ArrowLeft, ArrowRight, CheckCircle2, Clock, Printer, Receipt, X} from 'lucide-react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {formatAmountInWords, formatBDT, formatMonthLabel} from '../shared/formatters';
import {
  resolveEmployeePaymentDisplay,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type PaymentMethodDefinition,
} from '../shared/payrollEngine';
import {triggerPrintPdf} from '../utils/exportUtils';

export interface HistoryPayslipDisbursement {
  status: 'paid' | 'unpaid';
  paidAmount?: number;
  paymentDate: string;
  referenceNo: string;
  companyAccountLabel?: string;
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
  onBack: () => void;
  onClose: () => void;
  onOpenPayslip?: (employeeId: string, year?: number, month?: number) => void;
}

export default function HistoryPayslipModal({
  employee,
  item: s,
  settings,
  paymentMethods = [],
  onBack,
  onClose,
  onOpenPayslip,
}: HistoryPayslipModalProps) {
  useEscapeKey(true, onClose);
  const isEn = settings.language === 'en';
  const resolvedPay = resolveEmployeePaymentDisplay(s.employee, paymentMethods);
  const paymentLabel = isEn ? resolvedPay.labelEn : resolvedPay.labelBn;
  const paymentDisplay =
    resolvedPay.category === 'cash' || !resolvedPay.accountNumber
      ? paymentLabel
      : `${resolvedPay.bankOrProvider || paymentLabel} · ${resolvedPay.accountNumber}`;

  const earnings: Array<{label: string; amount: number; hint?: string}> = [
    {label: isEn ? 'Basic Salary' : 'মূল বেতন', amount: s.employee.basicSalary},
    {label: isEn ? 'House Rent' : 'বাড়িভাড়া', amount: s.employee.houseRent},
    {label: isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা', amount: s.employee.medicalAllowance},
    {label: isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা', amount: s.employee.transportAllowance},
    {label: isEn ? 'Other Allowance' : 'অন্যান্য ভাতা', amount: s.employee.otherAllowance},
    ...(s.regularOtAmount > 0
      ? [
          {
            label: isEn ? 'Regular OT Pay' : 'নিয়মিত ওভারটাইম (OT)',
            amount: s.regularOtAmount,
            hint: `${s.totalRegularOtHours}h`,
          },
        ]
      : []),
    ...(s.holidayOtAmount > 0
      ? [
          {
            label: isEn ? 'Holiday OT Pay' : 'ছুটির দিনের OT',
            amount: s.holidayOtAmount,
            hint: `${s.totalHolidayOtHours}h`,
          },
        ]
      : []),
    ...(s.nightAllowance > 0
      ? [
          {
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
    ...(s.attendanceBonus > 0
      ? [{label: isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস', amount: s.attendanceBonus}]
      : []),
    ...(s.festivalBonus > 0
      ? [{label: isEn ? 'Festival Bonus' : 'উৎসব বোনাস', amount: s.festivalBonus}]
      : []),
    ...(s.productionBonus > 0
      ? [{label: isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস', amount: s.productionBonus}]
      : []),
    ...(s.otherBonus > 0
      ? [{label: isEn ? 'Other Bonus' : 'অন্যান্য বোনাস', amount: s.otherBonus}]
      : []),
    ...((s.recurringAllowance || 0) > 0
      ? [
          {
            label: isEn ? 'Recurring Allowances' : 'স্থায়ী মাসিক ভাতা',
            amount: s.recurringAllowance || 0,
          },
        ]
      : []),
    ...((s.arrearAmount || 0) > 0
      ? [
          {
            label: isEn ? 'Salary Arrears' : 'বকেয়া বেতন (Arrears)',
            amount: s.arrearAmount || 0,
          },
        ]
      : []),
  ];

  const deductions: Array<{label: string; amount: number; hint?: string}> = [
    ...(s.attendanceDeduction > 0
      ? [
          {
            label: isEn ? 'Absence Deduction' : 'অনুপস্থিতি কর্তন',
            amount: s.attendanceDeduction,
            hint: `${s.effectiveAbsentDays}d`,
          },
        ]
      : []),
    ...((s.latePenaltyAmount || 0) > 0
      ? [
          {
            label: isEn ? 'Late Penalty' : 'লেইট পেনাল্টি',
            amount: s.latePenaltyAmount || 0,
            hint: s.latePenaltyDays ? `${s.latePenaltyDays}d` : undefined,
          },
        ]
      : []),
    ...((s.loanDeduction || 0) > 0
      ? [{label: isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি (EMI)', amount: s.loanDeduction || 0}]
      : []),
    ...((s.taxDeduction || 0) > 0
      ? [{label: isEn ? 'Income Tax / TDS' : 'আয়কর (TDS)', amount: s.taxDeduction || 0}]
      : []),
    ...((s.pfEmployeeDeduction || 0) > 0
      ? [
          {
            label: isEn ? 'Provident Fund (Emp.)' : 'প্রভিডেন্ট ফান্ড (কর্মী অংশ)',
            amount: s.pfEmployeeDeduction || 0,
          },
        ]
      : []),
    ...((s.recurringDeduction || 0) > 0
      ? [
          {
            label: isEn ? 'Recurring Deductions' : 'স্থায়ী মাসিক কর্তন',
            amount: s.recurringDeduction || 0,
          },
        ]
      : []),
    ...(s.otherDeduction > 0
      ? [{label: isEn ? 'Other Deduction' : 'অন্যান্য কর্তন', amount: s.otherDeduction}]
      : []),
  ];

  const totalAdditions =
    s.totalBonus + s.totalOtAmount + (s.recurringAllowance || 0) + (s.arrearAmount || 0);
  const disb = s.disbursement || null;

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
              {isEn ? 'Monthly Payslip' : 'মাসিক বেতন স্লিপ (Payslip)'} —{' '}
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
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 text-xs print:overflow-visible">
          {/* Company Header */}
          <div className="border-b border-slate-200 pb-3 text-center">
            <div className="flex items-center justify-center gap-2.5">
              {settings.factoryLogo && (
                <img
                  src={settings.factoryLogo}
                  alt={settings.factoryName}
                  className="h-10 w-10 shrink-0 rounded border border-slate-200 object-contain"
                />
              )}
              <div className="min-w-0 text-left sm:text-center">
                <h4 className="text-base font-bold text-slate-900">
                  {settings.factoryName || (isEn ? 'Payroll Statement' : 'বেতন স্লিপ')}
                </h4>
                {settings.factoryAddress && (
                  <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                    {settings.factoryAddress}
                  </p>
                )}
              </div>
            </div>
            <p className="text-slate-600 font-medium mt-1.5">
              {isEn ? 'PAYSLIP — ' : 'বেতন স্লিপ — '}
              {formatMonthLabel(s.year, s.month, settings.language)}
              {s.isLocked ? (isEn ? ' · Finalized / Locked' : ' · চূড়ান্ত ও লককৃত') : ''}
            </p>
          </div>

          {/* Employee Info */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div>
              <span className="text-slate-500 block">{isEn ? 'Employee' : 'কর্মীর নাম'}</span>
              <span className="font-semibold text-slate-900">{employee.name}</span>
            </div>
            <div>
              <span className="text-slate-500 block">{isEn ? 'Employee ID' : 'কর্মী আইডি'}</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {employee.employeeId}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</span>
              <span className="font-semibold text-slate-900">{employee.department}</span>
            </div>
            <div>
              <span className="text-slate-500 block">{isEn ? 'Designation' : 'পদবি'}</span>
              <span className="font-semibold text-slate-900">{employee.designation}</span>
            </div>
            <div>
              <span className="text-slate-500 block">
                {isEn ? 'Present / Absent' : 'উপস্থিত / অনুপস্থিত'}
              </span>
              <span className="font-mono-num font-semibold text-slate-900">
                <span className="text-emerald-700">{s.effectivePresentDays}</span> /{' '}
                <span className="text-rose-700">{s.effectiveAbsentDays}</span>
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">
                {isEn ? 'Payment Account' : 'পেমেন্ট হিসাব'}
              </span>
              <span className="font-mono-num font-semibold text-slate-900 break-words block">
                {paymentDisplay}
              </span>
            </div>
            {(employee.tinNumber || employee.pfMemberId) && (
              <>
                {employee.tinNumber && (
                  <div>
                    <span className="text-slate-500 block">e-TIN</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {employee.tinNumber}
                    </span>
                  </div>
                )}
                {employee.pfMemberId && (
                  <div>
                    <span className="text-slate-500 block">
                      {isEn ? 'PF Member ID' : 'PF সদস্য আইডি'}
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {employee.pfMemberId}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Earnings & Deductions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 overflow-hidden flex flex-col">
              <div className="bg-slate-50 px-3 py-2 font-bold text-slate-800 border-b border-slate-200">
                {isEn ? 'Earnings & Additions' : 'আয় ও ভাতা'}
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {earnings.map((item) => (
                  <div key={item.label} className="flex items-center justify-between px-3 py-1.5 gap-2">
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
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-900">
                <span>{isEn ? 'Gross + Additions' : 'মোট আয়'}</span>
                <span className="font-mono-num">
                  {formatBDT(s.grossSalary + totalAdditions, settings.currency)}
                </span>
              </div>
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
                    <div key={item.label} className="flex items-center justify-between px-3 py-1.5 gap-2">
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
                  ))
                )}
                {s.deductionNote && (
                  <div className="px-3 py-1.5 text-[11px] text-slate-600 bg-slate-50/50 break-words">
                    <span className="font-semibold">{isEn ? 'Note:' : 'নোট:'}</span>{' '}
                    {s.deductionNote}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 font-bold text-rose-700">
                <span>{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
                <span className="font-mono-num">
                  -{formatBDT(s.totalDeduction, settings.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Net Payable, Amount in Words & Payment Status */}
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 space-y-2 print:border-slate-700 print:bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-bold text-teal-900 print:text-slate-900">
                  {isEn ? 'Net Payable Salary' : 'নিট প্রদেয় বেতন'}
                </span>
                {(s.pfEmployerContribution || 0) > 0 && (
                  <div className="text-[11px] text-teal-800 print:text-slate-700 mt-0.5">
                    {isEn ? 'Employer PF Contribution (info):' : 'কোম্পানির PF অংশ (তথ্য):'}{' '}
                    <span className="font-mono-num font-semibold">
                      {formatBDT(s.pfEmployerContribution || 0, settings.currency)}
                    </span>
                  </div>
                )}
              </div>
              <span className="font-mono-num text-xl font-bold text-teal-800 print:text-slate-950">
                {formatBDT(s.netSalary, settings.currency)}
              </span>
            </div>

            <div className="border-t border-teal-200/80 pt-1.5 text-[11px] text-slate-800 break-words print:border-slate-300">
              <span className="font-semibold">{isEn ? 'In Words: ' : 'কথায়: '}</span>
              {formatAmountInWords(s.netSalary, settings.currency, settings.language)}
            </div>

            {(() => {
              const isPaidStatus = disb?.status === 'paid';
              const rawPaidAmt = Number(disb?.paidAmount || 0);
              const paidAmt = isPaidStatus
                ? rawPaidAmt > 0
                  ? rawPaidAmt
                  : s.netSalary
                : 0;
              const dueAmt = Math.max(0, s.netSalary - paidAmt);
              const isPartialPaid = isPaidStatus && paidAmt > 0.01 && dueAmt > 0.01;
              return (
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
                            {isEn ? 'Payment Status: Paid' : 'অবস্থা: পরিশোধিত (Paid)'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                          <span className="text-amber-800 print:text-slate-700">
                            {isEn ? 'Payment Status: Unpaid' : 'অবস্থা: বাকি (Unpaid)'}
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
                </div>
              );
            })()}
          </div>

          {/* Signature Lines */}
          <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-slate-700">
            <div className="text-center">
              <div className="border-t border-slate-400 pt-1.5 font-medium">
                {isEn ? 'Employee Signature' : 'কর্মীর স্বাক্ষর'}
              </div>
            </div>
            <div className="text-center">
              <div className="border-t border-slate-400 pt-1.5 font-medium">
                {isEn ? 'Authorized Signature' : 'অনুমোদিত স্বাক্ষর'}
              </div>
            </div>
          </div>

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
