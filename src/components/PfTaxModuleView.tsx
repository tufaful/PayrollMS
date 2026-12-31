import {
  AlertCircle,
  Award,
  Landmark,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {formatBDT, formatMonthLabel} from '../shared/formatters';
import {
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type MonthConfig,
  type PfLedgerEntry,
  type SalaryArrear,
  type TdsChallan,
  type TdsYtdEmployeeSummary,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import {triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import PayrollCompliancePanel from './PayrollCompliancePanel';

type PfTaxSubTab = 'pf-ledger' | 'tds-challans' | 'tds-ytd';

interface PfTaxModuleViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  employees: Employee[];
  salaryRows: CalculatedSalaryRow[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  tdsChallans: TdsChallan[];
  settlements: EmployeeSettlement[];
  canManagePayroll: boolean;
  canManageTdsChallans: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function PfTaxModuleView({
  settings,
  monthConfig,
  employees,
  salaryRows,
  recurringItems,
  salaryArrears,
  pfLedger,
  tdsChallans,
  settlements,
  canManagePayroll,
  canManageTdsChallans,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: PfTaxModuleViewProps) {
  const isEn = settings.language === 'en';
  const [subTab, setSubTab] = useState<PfTaxSubTab>('pf-ledger');

  // YTD Income Tax & Certificates state
  const [ytdSearch, setYtdSearch] = useState('');
  const [ytdFilter, setYtdFilter] = useState<'ALL' | 'TAXABLE' | 'MISSING_TIN'>('ALL');
  const [tdsFromMonth, setTdsFromMonth] = useState(() => {
    const fyStartYear = monthConfig.month >= 7 ? monthConfig.year : monthConfig.year - 1;
    return `${fyStartYear}-07`;
  });
  const [tdsToMonth, setTdsToMonth] = useState(() => {
    const fyStartYear = monthConfig.month >= 7 ? monthConfig.year : monthConfig.year - 1;
    return `${fyStartYear + 1}-06`;
  });
  const [tdsYtdData, setTdsYtdData] = useState<{
    fromMonth: string;
    toMonth: string;
    monthsIncluded: string[];
    employees: TdsYtdEmployeeSummary[];
    challans: TdsChallan[];
  } | null>(null);
  const [tdsYtdLoading, setTdsYtdLoading] = useState(false);
  const [tdsYtdError, setTdsYtdError] = useState('');
  const [tdsCertEmpId, setTdsCertEmpId] = useState<string | null>(null);

  useEscapeKey(Boolean(tdsCertEmpId), () => setTdsCertEmpId(null));

  const loadTdsYtd = useCallback(
    async (fromM = tdsFromMonth, toM = tdsToMonth) => {
      if (!fromM || !toM || fromM > toM) {
        setTdsYtdError(
          isEn
            ? 'Start month cannot be later than end month.'
            : 'শুরুর মাস শেষের মাসের চেয়ে বড় হতে পারবে না।'
        );
        return;
      }
      setTdsYtdLoading(true);
      setTdsYtdError('');
      try {
        const params = new URLSearchParams({fromMonth: fromM, toMonth: toM});
        const res = await apiFetch(`/api/reports/tds-ytd?${params.toString()}`);
        const data = (await res.json()) as {
          fromMonth?: string;
          toMonth?: string;
          monthsIncluded?: string[];
          employees?: TdsYtdEmployeeSummary[];
          challans?: TdsChallan[];
          error?: string;
        };
        if (!res.ok) {
          setTdsYtdError(
            data.error ||
              (isEn ? 'Could not load YTD tax summary.' : 'বাৎসরিক ট্যাক্স (TDS) হিসাব লোড করা যায়নি।')
          );
          return;
        }
        setTdsYtdData({
          fromMonth: data.fromMonth || fromM,
          toMonth: data.toMonth || toM,
          monthsIncluded: data.monthsIncluded || [],
          employees: data.employees || [],
          challans: data.challans || [],
        });
      } catch {
        setTdsYtdError(
          isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
        );
      } finally {
        setTdsYtdLoading(false);
      }
    },
    [tdsFromMonth, tdsToMonth, isEn]
  );

  useEffect(() => {
    if (subTab === 'tds-ytd' || tdsCertEmpId !== null) {
      loadTdsYtd(tdsFromMonth, tdsToMonth);
    }
  }, [subTab, tdsCertEmpId, tdsFromMonth, tdsToMonth, loadTdsYtd]);

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'pf-tax') return;
    if (deepLink.subTab === 'tds-challans') {
      setSubTab('tds-challans');
    } else if (deepLink.subTab === 'tds-ytd' || deepLink.subTab === 'tds-tax') {
      setSubTab('tds-ytd');
      if (deepLink.employeeId) {
        setYtdSearch(deepLink.employeeId);
        if (deepLink.openModal) {
          setTdsCertEmpId(deepLink.employeeId);
        }
      }
    } else {
      setSubTab('pf-ledger');
    }
  }, [deepLink]);

  const employeeById = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const e of employees) map.set(e.employeeId, e);
    return map;
  }, [employees]);

  const filteredYtdEmployees = useMemo(() => {
    const list = tdsYtdData?.employees || [];
    const q = ytdSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (ytdFilter === 'TAXABLE' && item.totalTaxDeducted <= 0) return false;
      if (ytdFilter === 'MISSING_TIN' && Boolean(item.tinNumber && item.tinNumber.trim())) return false;
      if (!q) return true;
      return (
        item.employeeId.toLowerCase().includes(q) ||
        item.employeeName.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        item.designation.toLowerCase().includes(q) ||
        (item.tinNumber || '').toLowerCase().includes(q)
      );
    });
  }, [tdsYtdData, ytdSearch, ytdFilter]);

  const ytdTotals = useMemo(() => {
    const list = tdsYtdData?.employees || [];
    let collected = 0;
    let payrollTds = 0;
    let settlementTds = 0;
    for (const e of list) {
      collected = round2(collected + e.totalTaxDeducted);
      payrollTds = round2(payrollTds + e.payrollTaxTotal);
      settlementTds = round2(settlementTds + e.settlementTaxTotal);
    }
    const deposited = round2(
      (tdsYtdData?.challans || [])
        .filter((c) => c.status === 'deposited')
        .reduce((s, c) => s + (c.amount || 0), 0)
    );
    const pendingChallan = round2(
      (tdsYtdData?.challans || [])
        .filter((c) => c.status !== 'deposited')
        .reduce((s, c) => s + (c.amount || 0), 0)
    );
    const remainingDue = round2(Math.max(0, collected - deposited));
    return {collected, payrollTds, settlementTds, deposited, pendingChallan, remainingDue};
  }, [tdsYtdData]);

  const tdsCertSummary = useMemo(() => {
    if (!tdsCertEmpId) return null;
    const ytdEmp = tdsYtdData?.employees.find((e) => e.employeeId === tdsCertEmpId) || null;
    const fallbackEmp = employeeById.get(tdsCertEmpId) || null;
    const depositedChallans = (tdsYtdData?.challans || []).filter((c) => c.status === 'deposited');
    return {
      employeeId: tdsCertEmpId,
      employeeName: ytdEmp?.employeeName || fallbackEmp?.name || tdsCertEmpId,
      designation: ytdEmp?.designation || fallbackEmp?.designation || '—',
      department: ytdEmp?.department || fallbackEmp?.department || '—',
      tinNumber: ytdEmp?.tinNumber || fallbackEmp?.tinNumber || '',
      taxZone: ytdEmp?.taxZone || fallbackEmp?.taxZone || '',
      ytdEmp,
      depositedChallans,
    };
  }, [tdsCertEmpId, tdsYtdData, employeeById]);

  const tabs: Array<{id: PfTaxSubTab; en: string; bn: string; Icon: typeof ShieldCheck}> = [
    {id: 'pf-ledger', en: 'PF Ledger & Passbooks', bn: 'PF লেজার ও পাসবুক', Icon: ShieldCheck},
    {id: 'tds-challans', en: 'TDS Treasury Challans', bn: 'TDS চালান ও জমা', Icon: Landmark},
    {id: 'tds-ytd', en: 'YTD Tax & Certificates', bn: 'বাৎসরিক ট্যাক্স ও সনদ', Icon: Award},
  ];

  return (
    <div className="space-y-5">
      {/* Header & Single-Line Segmented Switch */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Provident Fund (PF) & Income Tax (TDS)' : 'প্রভিডেন্ট ফান্ড (PF) ও আয়কর (TDS) কমপ্লায়েন্স'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isEn
                ? `Manage member PF balances, profit distribution, withdrawals, treasury TDS challans & annual tax certificates — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`
                : `কর্মীদের PF জমা, লভ্যাংশ বণ্টন, উত্তোলন, পাসবুক এবং সরকারি TDS চালান ও বাৎসরিক কর সনদ পরিচালনা করুন — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`}
            </p>
          </div>
          <div
            role="tablist"
            aria-label={isEn ? 'PF and Tax Sections' : 'PF ও আয়কর বিভাগ'}
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 self-start"
          >
            {tabs.map(({id, en, bn, Icon}) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={subTab === id}
                onClick={() => setSubTab(id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                  subTab === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${subTab === id ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
                <span>{isEn ? en : bn}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {subTab !== 'tds-ytd' ? (
        <PayrollCompliancePanel
          activeTab={subTab}
          settings={settings}
          monthConfig={monthConfig}
          employees={employees}
          salaryRows={salaryRows}
          recurringItems={recurringItems}
          salaryArrears={salaryArrears}
          pfLedger={pfLedger}
          tdsChallans={tdsChallans}
          settlements={settlements}
          canManage={canManagePayroll}
          canManageTdsChallans={canManageTdsChallans}
          initialSearch={
            deepLink?.tab === 'pf-tax' && subTab !== 'tds-challans'
              ? deepLink.employeeId
              : undefined
          }
          deepLinkNonce={deepLink?.tab === 'pf-tax' ? deepLink.nonce : undefined}
          initialPassbookEmpId={
            deepLink?.tab === 'pf-tax' &&
            subTab === 'pf-ledger' &&
            deepLink.openModal
              ? deepLink.employeeId
              : null
          }
          passbookNonce={
            deepLink?.tab === 'pf-tax' &&
            subTab === 'pf-ledger' &&
            deepLink.openModal
              ? deepLink.nonce
              : undefined
          }
          onRefresh={onRefresh}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
        <div className="space-y-4 no-print">
          {/* YTD Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">{isEn ? 'YTD TDS Collected' : 'মোট কর্তিত TDS (YTD)'}</div>
              <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-slate-900">
                {formatBDT(ytdTotals.collected, settings.currency)}
              </div>
              <div className="mt-1 font-mono-num text-xs text-slate-500">
                {isEn ? 'Payroll' : 'বেতন'}: {formatBDT(ytdTotals.payrollTds, settings.currency)} · F&F: {formatBDT(ytdTotals.settlementTds, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">{isEn ? 'Deposited in Challans' : 'চালানে জমাকৃত TDS'}</div>
              <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-emerald-700">
                {formatBDT(ytdTotals.deposited, settings.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">{isEn ? 'Treasury verified' : 'চালানে জমা'}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">{isEn ? 'Unremitted Treasury Due' : 'সরকারি কোষাগারে জমা বাকি'}</div>
              <div className={`font-mono-num tabular-nums mt-1 text-xl font-bold ${ytdTotals.remainingDue > 0 ? 'text-amber-700' : 'text-teal-800'}`}>
                {formatBDT(ytdTotals.remainingDue, settings.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {ytdTotals.remainingDue > 0 ? (isEn ? 'Balance payable' : 'জমা বাকি') : isEn ? 'Up to date' : 'হালনাগাদ'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">{isEn ? 'Coverage Period' : 'অন্তর্ভুক্ত মাস'}</div>
              <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-slate-900">
                {tdsYtdData?.monthsIncluded.length || 0} {isEn ? 'Months' : 'মাস'}
              </div>
              <div className="mt-1 font-mono-num text-xs text-slate-500">
                {tdsYtdData?.fromMonth || tdsFromMonth} → {tdsYtdData?.toMonth || tdsToMonth}
              </div>
            </div>
          </div>

          {tdsYtdError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{tdsYtdError}</span>
            </div>
          )}

          {/* YTD Controls & Range Presets */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="font-semibold text-slate-600 whitespace-nowrap">{isEn ? 'From:' : 'শুরু:'}</label>
                <input
                  type="month"
                  value={tdsFromMonth}
                  onChange={(e) => setTdsFromMonth(e.target.value)}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
                />
                <label className="font-semibold text-slate-600 whitespace-nowrap">{isEn ? 'To:' : 'শেষ:'}</label>
                <input
                  type="month"
                  value={tdsToMonth}
                  onChange={(e) => setTdsToMonth(e.target.value)}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const fyStartYear =
                      monthConfig.month >= 7 ? monthConfig.year : monthConfig.year - 1;
                    setTdsFromMonth(`${fyStartYear}-07`);
                    setTdsToMonth(`${fyStartYear + 1}-06`);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {isEn ? 'FY (Jul–Jun)' : 'অর্থবছর (জুলাই–জুন)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTdsFromMonth(`${monthConfig.year}-01`);
                    setTdsToMonth(`${monthConfig.year}-12`);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {isEn ? `Calendar ${monthConfig.year}` : `বছর ${monthConfig.year}`}
                </button>
              </div>
              <button
                type="button"
                onClick={() => loadTdsYtd(tdsFromMonth, tdsToMonth)}
                disabled={tdsYtdLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${tdsYtdLoading ? 'animate-spin' : ''}`} />
                {isEn ? 'Refresh' : 'রিফ্রেশ'}
              </button>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={ytdSearch}
                  onChange={(e) => setYtdSearch(e.target.value)}
                  placeholder={isEn ? 'Search by ID, name, dept, or e-TIN...' : 'আইডি, নাম, ডিপার্টমেন্ট বা e-TIN খুঁজুন...'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1">
                {(
                  [
                    {key: 'ALL', label: isEn ? 'All Staff' : 'সকল কর্মী'},
                    {key: 'TAXABLE', label: isEn ? 'With TDS Deducted' : 'TDS কর্তনকৃত'},
                    {key: 'MISSING_TIN', label: isEn ? 'Missing e-TIN' : 'e-TIN নেই'},
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setYtdFilter(opt.key)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      ytdFilter === opt.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* YTD Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'e-TIN / Zone' : 'e-TIN ও জোন'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'YTD Gross' : 'মোট গ্রস আয়'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Payroll TDS' : 'বেতন TDS'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'F&F TDS' : 'F&F TDS'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Total TDS' : 'মোট TDS'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Certificate' : 'সার্টিফিকেট'}</th>
                </tr>
              </thead>
              <tbody>
                {tdsYtdLoading && !tdsYtdData ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'Loading YTD tax summary...' : 'বাৎসরিক ট্যাক্স হিসাব লোড হচ্ছে...'}
                    </td>
                  </tr>
                ) : filteredYtdEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No employee TDS records found for this period.' : 'এই সময়কালে কোনো কর্মীর TDS রেকর্ড পাওয়া যায়নি।'}
                    </td>
                  </tr>
                ) : (
                  filteredYtdEmployees.map((emp) => (
                    <tr key={emp.employeeId} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <ClickableWorkerTrigger
                          employeeId={emp.employeeId}
                          label={emp.employeeName}
                          language={settings.language}
                          onOpenProfile={onOpenEmployeeProfile}
                          className="font-semibold text-teal-800 hover:underline"
                        />
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {emp.employeeId} · {emp.designation}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{emp.department}</td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-700">
                        <div>{emp.tinNumber || '—'}</div>
                        {emp.taxZone && <div className="text-[11px] text-slate-500">{emp.taxZone}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num tabular-nums text-slate-800">
                        {formatBDT(emp.totalGross, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num tabular-nums text-slate-700">
                        {formatBDT(emp.payrollTaxTotal, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num tabular-nums text-slate-700">
                        {formatBDT(emp.settlementTaxTotal, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num tabular-nums font-bold text-teal-800">
                        {formatBDT(emp.totalTaxDeducted, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setTdsCertEmpId(emp.employeeId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
                        >
                          <Award className="h-3 w-3" />
                          <span>{isEn ? 'Tax Cert' : 'ট্যাক্স সনদ'}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Printable TDS Certificate Modal */}
      {tdsCertSummary && (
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
                  aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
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
      )}
    </div>
  );
}
