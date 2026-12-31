import {Award, Printer, X} from 'lucide-react';
import {formatBDT} from '../../shared/formatters';
import type {AppSettings, Employee, TdsChallan, TdsYtdEmployeeSummary} from '../../shared/payrollEngine';
import {triggerPrintPdf} from '../../utils/exportUtils';

export interface TdsCertSummary {
  ytdEmp: TdsYtdEmployeeSummary | null;
  emp: Employee | null;
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  joiningDate: string;
  tinNumber: string;
  taxZone: string;
  depositedChallans: TdsChallan[];
}

interface TdsCertificateModalProps {
  tdsCertSummary: TdsCertSummary | null;
  tdsYtdLoading: boolean;
  tdsFromMonth: string;
  tdsToMonth: string;
  settings: AppSettings;
  isEn: boolean;
  onClose: () => void;
}

export default function TdsCertificateModal({
  tdsCertSummary,
  tdsYtdLoading,
  tdsFromMonth,
  tdsToMonth,
  settings,
  isEn,
  onClose,
}: TdsCertificateModalProps) {
  if (!tdsCertSummary) return null;
  const setTdsCertEmpId = (_id: string | null) => onClose();
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Award className="h-4 w-4 text-teal-700" />
                <span>
                  {isEn
                    ? `Salary & TDS Certificate — ${tdsCertSummary.employeeName}`
                    : `বেতন ও আয়কর (TDS) কর্তন সার্টিফিকেট — ${tdsCertSummary.employeeName}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTdsCertEmpId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-5 text-xs print:overflow-visible">
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{settings.factoryName}</h3>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                    {isEn ? 'Certificate of Tax Deduction (TDS)' : 'উৎসে আয়কর (TDS) কর্তন সার্টিফিকেট'}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-600">
                    {isEn ? 'Period:' : 'সময়কাল:'} {tdsFromMonth} → {tdsToMonth}
                  </div>
                </div>
              </div>

              {tdsYtdLoading && !tdsCertSummary.ytdEmp ? (
                <div className="py-8 text-center text-slate-500">
                  {isEn ? 'Loading employee TDS records...' : 'কর্মীর TDS তথ্য লোড হচ্ছে...'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Employee Name & ID' : 'কর্মীর নাম ও আইডি'}</div>
                      <div className="font-semibold text-slate-900">
                        {tdsCertSummary.employeeName} ({tdsCertSummary.employeeId})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Designation & Dept' : 'পদবি ও ডিপার্টমেন্ট'}</div>
                      <div className="text-slate-800">
                        {tdsCertSummary.designation} · {tdsCertSummary.department}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'e-TIN / Tax Zone' : 'e-TIN ও ট্যাক্স জোন'}</div>
                      <div className="font-mono-num font-semibold text-slate-900">
                        {tdsCertSummary.tinNumber || '—'}
                        {tdsCertSummary.taxZone ? ` · ${tdsCertSummary.taxZone}` : ''}
                      </div>
                    </div>
                  </div>

                  <p className="leading-relaxed text-slate-700">
                    {isEn
                      ? `This is to certify that during the period ${tdsFromMonth} to ${tdsToMonth}, total gross remuneration of ${formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)} was credited and Income Tax (TDS) totaling ${formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)} was deducted at source as detailed below:`
                      : `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${tdsFromMonth} থেকে ${tdsToMonth} সময়কালে উক্ত কর্মীর মোট গ্রস আয় ${formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)} হতে সর্বমোট ${formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)} উৎসে আয়কর (TDS) কর্তন করা হয়েছে:`}
                  </p>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-700 font-semibold">
                        <tr>
                          <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Month' : 'মাস'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Source' : 'উৎস'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Gross Remuneration' : 'গ্রস বেতন'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'TDS Deducted' : 'কর্তিত TDS'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(tdsCertSummary.ytdEmp?.months || []).length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                              {isEn ? 'No payroll or F&F TDS records in selected period.' : 'নির্বাচিত সময়কালে কোনো বেতন বা F&F TDS রেকর্ড নেই।'}
                            </td>
                          </tr>
                        ) : (
                          tdsCertSummary.ytdEmp!.months.map((m, idx) => (
                            <tr key={`${m.monthKey}-${m.source}-${idx}`} className="border-b border-slate-100 last:border-b-0">
                              <td className="px-3 py-2 font-mono-num text-slate-800">{m.monthKey}</td>
                              <td className="px-3 py-2 text-slate-600">
                                {m.source === 'settlement'
                                  ? isEn
                                    ? 'Full & Final Settlement'
                                    : 'চূড়ান্ত হিসাব (F&F)'
                                  : isEn
                                    ? 'Monthly Payroll'
                                    : 'মাসিক বেতন'}
                                {m.isSnapshotFrozen ? ' · Snapshot' : ''}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                                {formatBDT(m.grossAmount, settings.currency)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num font-semibold text-teal-800">
                                {formatBDT(m.taxDeduction, settings.currency)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                          <td colSpan={2} className="px-3 py-2">
                            {isEn ? 'Total for Period' : 'সর্বমোট'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num">
                            {formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-teal-900">
                            {formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {tdsCertSummary.depositedChallans.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-800">
                        {isEn ? 'Treasury / NBR e-Challan Deposit References:' : 'সরকারি কোষাগারে জমাকৃত চালান বিবরণী:'}
                      </div>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-[11px]">
                          <thead className="bg-slate-50 text-slate-600">
                            <tr>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Month' : 'মাস'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Challan No.' : 'চালান নং'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Deposit Date' : 'জমার তারিখ'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Bank' : 'ব্যাংক'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-right">{isEn ? 'Challan Amount' : 'মোট চালান'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tdsCertSummary.depositedChallans.map((tc) => (
                              <tr key={tc.id} className="border-b border-slate-100 last:border-b-0">
                                <td className="px-2.5 py-1.5 font-mono-num">{tc.monthKey}</td>
                                <td className="px-2.5 py-1.5 font-mono-num font-semibold">{tc.challanNumber || '—'}</td>
                                <td className="px-2.5 py-1.5 font-mono-num">{tc.depositDate || '—'}</td>
                                <td className="px-2.5 py-1.5">{tc.bankName || '—'}</td>
                                <td className="px-2.5 py-1.5 text-right font-mono-num">
                                  {formatBDT(tc.amount, settings.currency)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-8 pt-10 text-center text-[11px] text-slate-700">
                    <div>
                      <div className="border-t border-slate-400 pt-1.5 font-medium">
                        {isEn ? 'Accounts / Payroll Officer' : 'হিসাব / পেরোল কর্মকর্তা'}
                      </div>
                    </div>
                    <div>
                      <div className="border-t border-slate-400 pt-1.5 font-medium">
                        {isEn ? 'Authorized Signatory & Seal' : 'অনুমোদিত স্বাক্ষর ও সীল'}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
  );
}
