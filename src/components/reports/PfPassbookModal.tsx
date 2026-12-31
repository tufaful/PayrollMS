import {BookOpen, Printer, X} from 'lucide-react';
import {formatBDT} from '../../shared/formatters';
import type {AppSettings, Employee, PfLedgerEntry} from '../../shared/payrollEngine';
import {triggerPrintPdf} from '../../utils/exportUtils';

export interface PfPassbookData {
  emp: Employee | null;
  employeeId: string;
  employeeName: string;
  rows: Array<{
    entry: PfLedgerEntry;
    entryTotal: number;
    runningTotal: number;
  }>;
  totalContributions: number;
  totalProfit: number;
  totalWithdrawals: number;
  closingEmp: number;
  closingEr: number;
  closingBalance: number;
}

interface PfPassbookModalProps {
  passbookData: PfPassbookData | null;
  settings: AppSettings;
  isEn: boolean;
  onClose: () => void;
}

export default function PfPassbookModal({
  passbookData,
  settings,
  isEn,
  onClose,
}: PfPassbookModalProps) {
  if (!passbookData) return null;
  const setPassbookEmpId = (_id: string | null) => onClose();
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BookOpen className="h-4 w-4 text-teal-700" />
                <span>
                  {isEn
                    ? `Provident Fund Member Passbook — ${passbookData.employeeName}`
                    : `প্রভিডেন্ট ফান্ড সদস্য পাসবুক — ${passbookData.employeeName}`}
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
                  onClick={() => setPassbookEmpId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5 text-xs print:overflow-visible">
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{settings.factoryName}</h3>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                    {isEn ? 'PF Member Passbook' : 'PF সদস্য পাসবুক'}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-600">
                    {isEn ? 'Generated:' : 'তারিখ:'} {new Date().toISOString().slice(0, 10)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Employee' : 'কর্মী'}</div>
                  <div className="font-semibold text-slate-900">{passbookData.employeeName}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'ID / Dept' : 'আইডি ও বিভাগ'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.employeeId}
                    {passbookData.emp?.department ? ` · ${passbookData.emp.department}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'PF Member ID' : 'PF মেম্বার আইডি'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.emp?.pfMemberId || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Closing Balance' : 'বর্তমান ব্যালেন্স'}</div>
                  <div className="font-mono-num font-bold text-teal-800 text-sm">
                    {formatBDT(passbookData.closingBalance, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Contributions' : 'মোট জমা'}</div>
                  <div className="font-mono-num font-bold text-slate-900">
                    {formatBDT(passbookData.totalContributions, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
                  <div className="text-[11px] text-emerald-800">{isEn ? 'Profit / Interest' : 'মুনাফা / সুদ'}</div>
                  <div className="font-mono-num font-bold text-emerald-800">
                    +{formatBDT(passbookData.totalProfit, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
                  <div className="text-[11px] text-amber-800">{isEn ? 'Withdrawals / F&F' : 'উত্তোলন / নিষ্পত্তি'}</div>
                  <div className="font-mono-num font-bold text-amber-800">
                    -{formatBDT(passbookData.totalWithdrawals, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
                  <div className="text-[11px] text-teal-800">{isEn ? 'Emp / Er Split' : 'কর্মী / প্রতিষ্ঠান অংশ'}</div>
                  <div className="font-mono-num text-[11px] font-semibold text-teal-900">
                    {formatBDT(passbookData.closingEmp, settings.currency)} /{' '}
                    {formatBDT(passbookData.closingEr, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-semibold">
                    <tr>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Month' : 'মাস'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Type' : 'ধরন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Emp Share' : 'কর্মী অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Er Share' : 'কোম্পানি অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Net Entry' : 'নিট পরিবর্তন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Running Balance' : 'চলমান ব্যালেন্স'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Note' : 'নোট'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passbookData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                          {isEn ? 'No PF transactions recorded for this employee.' : 'এই কর্মীর কোনো PF লেনদেন নেই।'}
                        </td>
                      </tr>
                    ) : (
                      passbookData.rows.map(({entry, entryTotal, runningTotal}) => (
                        <tr key={entry.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="px-3 py-2 font-mono-num text-slate-700">{entry.monthKey}</td>
                          <td className="px-3 py-2 text-slate-700 font-medium">{entry.source}</td>
                          <td className={`px-3 py-2 text-right font-mono-num ${entry.employeeShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                            {formatBDT(entry.employeeShare, settings.currency)}
                          </td>
                          <td className={`px-3 py-2 text-right font-mono-num ${entry.employerShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                            {formatBDT(entry.employerShare, settings.currency)}
                          </td>
                          <td className={`px-3 py-2 text-right font-mono-num font-semibold ${entryTotal < 0 ? 'text-rose-700' : 'text-teal-800'}`}>
                            {entryTotal >= 0 ? `+${formatBDT(entryTotal, settings.currency)}` : formatBDT(entryTotal, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">
                            {formatBDT(runningTotal, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{entry.note || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
  );
}
