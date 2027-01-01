import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {usePagination, type PageSizeOption} from '../hooks/usePagination';
import {useEscapeKey} from '../hooks/useEscapeKey';
import TablePagination from './TablePagination';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';
import {formatBDT, formatMonthLabel} from '../shared/formatters';
import {
  maskAccountValue,
  numberToWordsForAdvice,
  resolveEmployeePaymentDisplay,
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type MonthConfig,
  type PaymentMethodDefinition,
  type ResolvedEmployeePayment,
  type SalaryDisbursement,
} from '../shared/payrollEngine';
import {exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import {type WorkerFilterState} from './WorkerFilterBar';

interface EnrichedDisbursementRow {
  row: CalculatedSalaryRow;
  payment: ResolvedEmployeePayment;
  disb: SalaryDisbursement | null;
  isPaid: boolean;
  isPartial: boolean;
  isFullyPaid: boolean;
  paidAmt: number;
  dueAmt: number;
}

interface ServerDisbursementSummary {
  totalPayable: number;
  paidAmount: number;
  paidCount: number;
  partialCount: number;
  unpaidAmount: number;
  unpaidCount: number;
  incompleteCount: number;
  byCode: Array<{
    code: string;
    count: number;
    amount: number;
    labelEn: string;
    labelBn: string;
  }>;
}

export interface DisbursementServerMeta {
  workerFilteredTotal: number;
  overallTotal: number;
  departments: string[];
  sections: string[];
  designations: string[];
}

interface BankDisbursementPanelProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  paymentMethods: PaymentMethodDefinition[];
  companyPaymentAccounts: CompanyPaymentAccount[];
  disbursements: SalaryDisbursement[];
  canManage: boolean;
  serverMode?: boolean;
  workerFilters?: WorkerFilterState;
  revision?: number;
  onServerMetaChange?: (meta: DisbursementServerMeta) => void;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (subTab: 'banking') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function BankDisbursementPanel({
  settings,
  monthConfig,
  salaryRows,
  paymentMethods,
  companyPaymentAccounts,
  disbursements,
  canManage,
  serverMode = false,
  workerFilters,
  revision = 0,
  onServerMetaChange,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: BankDisbursementPanelProps) {
  const isEn = settings.language === 'en';
  const monthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);

  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'paid' | 'partial' | 'unpaid'>('ALL');
  const [showAccounts, setShowAccounts] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [debouncedSearch, setDebouncedSearch] = useState<string>(
    () => workerFilters?.search?.trim() || ''
  );
  const [serverPage, setServerPage] = useState<number>(1);
  const [serverPageSize, setServerPageSize] = useState<PageSizeOption>(25);
  const [serverItems, setServerItems] = useState<EnrichedDisbursementRow[]>([]);
  const [serverSummaryData, setServerSummaryData] = useState<ServerDisbursementSummary | null>(null);
  const [serverFilteredTotalNet, setServerFilteredTotalNet] = useState<number>(0);
  const [serverTotal, setServerTotal] = useState<number>(0);
  const [serverWorkerFilteredTotal, setServerWorkerFilteredTotal] = useState<number>(0);
  const [serverTotalPages, setServerTotalPages] = useState<number>(1);
  const [serverLoading, setServerLoading] = useState<boolean>(false);
  const [localRefreshNonce, setLocalRefreshNonce] = useState<number>(0);
  const [adviceItemsOverride, setAdviceItemsOverride] = useState<EnrichedDisbursementRow[] | null>(
    null
  );
  const knownItemsByEmpIdRef = useRef<Map<string, EnrichedDisbursementRow>>(new Map());
  const serverMetaCallbackRef = useRef(onServerMetaChange);
  serverMetaCallbackRef.current = onServerMetaChange;

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payMode, setPayMode] = useState<'paid' | 'unpaid'>('paid');
  const [payTargetIds, setPayTargetIds] = useState<string[]>([]);
  const [customPaidAmount, setCustomPaidAmount] = useState<string>('');
  const defaultAccount =
    companyPaymentAccounts.find((a) => a.isDefault && a.isActive) ||
    companyPaymentAccounts.find((a) => a.isActive) ||
    null;
  const [sourceAccountId, setSourceAccountId] = useState<string>(
    defaultAccount ? String(defaultAccount.id) : ''
  );
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [actionError, setActionError] = useState('');

  // Bank Advice Letter modal state
  const [adviceOpen, setAdviceOpen] = useState(false);
  const [adviceDate, setAdviceDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [adviceRef, setAdviceRef] = useState<string>(`ADV/${monthConfig.monthKey}/001`);
  const [adviceSourceId, setAdviceSourceId] = useState<string>(
    defaultAccount ? String(defaultAccount.id) : ''
  );
  const [adviceSubject, setAdviceSubject] = useState<string>(
    settings.bankAdvice?.defaultSubject ||
      (isEn
        ? `Request for Salary Disbursement — ${monthLabel}`
        : `বেতন প্রদানের অনুরোধ — ${monthLabel}`)
  );
  const [adviceRecipient, setAdviceRecipient] = useState<string>('');
  const [adviceNote, setAdviceNote] = useState<string>(
    settings.bankAdvice?.defaultFooterNote ||
      (isEn
        ? 'Please debit our company account and credit the respective employee accounts as listed below.'
        : 'অনুগ্রহ করে আমাদের কোম্পানির হিসাব থেকে ডেবিট করে নিচের তালিকা অনুযায়ী কর্মীদের নিজ নিজ হিসাবে বেতন জমা দিন।')
  );

  useEscapeKey(payModalOpen && !submitting, () => {
    setPayModalOpen(false);
    setActionError('');
  });
  useEscapeKey(adviceOpen, () => setAdviceOpen(false));

  useEffect(() => {
    setSelectedIds(new Set());
    setAdviceRef(`ADV/${monthConfig.monthKey}/001`);
    setAdviceSubject(
      settings.bankAdvice?.defaultSubject ||
        (isEn
          ? `Request for Salary Disbursement — ${monthLabel}`
          : `বেতন প্রদানের অনুরোধ — ${monthLabel}`)
    );
    setAdviceNote(
      settings.bankAdvice?.defaultFooterNote ||
        (isEn
          ? 'Please debit our company account and credit the respective employee accounts as listed below.'
          : 'অনুগ্রহ করে আমাদের কোম্পানির হিসাব থেকে ডেবিট করে নিচের তালিকা অনুযায়ী কর্মীদের নিজ নিজ হিসাবে বেতন জমা দিন।')
    );
    setAdviceSourceId(defaultAccount ? String(defaultAccount.id) : '');
  }, [
    monthConfig.monthKey,
    monthLabel,
    isEn,
    settings.bankAdvice?.defaultSubject,
    settings.bankAdvice?.defaultFooterNote,
    defaultAccount,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch((workerFilters?.search || '').trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [workerFilters?.search]);

  const workerFilterResetKey = `${monthConfig.monthKey}|${channelFilter}|${statusFilter}|${debouncedSearch}|${workerFilters?.deptFilter || 'ALL'}|${workerFilters?.sectionFilter || 'ALL'}|${workerFilters?.designationFilter || 'ALL'}|${workerFilters?.categoryFilter || 'ALL'}|${workerFilters?.shiftFilter || 'ALL'}|${workerFilters?.conditionFilter || 'ALL'}`;
  const prevWorkerFilterResetKeyRef = useRef<string>(workerFilterResetKey);
  useEffect(() => {
    if (prevWorkerFilterResetKeyRef.current !== workerFilterResetKey) {
      prevWorkerFilterResetKeyRef.current = workerFilterResetKey;
      setServerPage(1);
    }
  }, [workerFilterResetKey]);

  const buildServerDisbursementParams = useCallback(
    (targetPage: number, targetPageSize: PageSizeOption) => {
      const params = new URLSearchParams({
        year: String(monthConfig.year),
        month: String(monthConfig.month),
        monthKey: monthConfig.monthKey,
        page: String(targetPage),
        pageSize: String(targetPageSize),
        channel: channelFilter,
        status: statusFilter,
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (workerFilters?.deptFilter && workerFilters.deptFilter !== 'ALL') {
        params.set('department', workerFilters.deptFilter);
      }
      if (workerFilters?.sectionFilter && workerFilters.sectionFilter !== 'ALL') {
        params.set('section', workerFilters.sectionFilter);
      }
      if (workerFilters?.designationFilter && workerFilters.designationFilter !== 'ALL') {
        params.set('designation', workerFilters.designationFilter);
      }
      if (workerFilters?.categoryFilter && workerFilters.categoryFilter !== 'ALL') {
        params.set('category', workerFilters.categoryFilter);
      }
      if (workerFilters?.shiftFilter && workerFilters.shiftFilter !== 'ALL') {
        params.set('shift', workerFilters.shiftFilter);
      }
      if (workerFilters?.conditionFilter && workerFilters.conditionFilter !== 'ALL') {
        params.set('condition', workerFilters.conditionFilter);
      }
      return params;
    },
    [
      monthConfig.year,
      monthConfig.month,
      monthConfig.monthKey,
      channelFilter,
      statusFilter,
      debouncedSearch,
      workerFilters?.deptFilter,
      workerFilters?.sectionFilter,
      workerFilters?.designationFilter,
      workerFilters?.categoryFilter,
      workerFilters?.shiftFilter,
      workerFilters?.conditionFilter,
    ]
  );

  useEffect(() => {
    if (!serverMode) return;
    knownItemsByEmpIdRef.current.clear();
  }, [serverMode, monthConfig.monthKey]);

  useEffect(() => {
    if (!serverMode) return;
    const controller = new AbortController();
    let active = true;
    setServerLoading(true);
    const params = buildServerDisbursementParams(serverPage, serverPageSize);
    apiFetch(`/api/disbursements/paged?${params.toString()}`, {signal: controller.signal})
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          payload: {
            items?: EnrichedDisbursementRow[];
            channelSummary?: ServerDisbursementSummary;
            filteredTotalNet?: number;
            total?: number;
            workerFilteredTotal?: number;
            overallTotal?: number;
            page?: number;
            totalPages?: number;
            departments?: string[];
            sections?: string[];
            designations?: string[];
          } | null
        ) => {
          if (!active || !payload) return;
          const items = Array.isArray(payload.items) ? payload.items : [];
          for (const item of items) {
            knownItemsByEmpIdRef.current.set(item.row.employee.employeeId, item);
          }
          setServerItems(items);
          setServerSummaryData(payload.channelSummary || null);
          setServerFilteredTotalNet(Number(payload.filteredTotalNet) || 0);
          setServerTotal(Number(payload.total) || 0);
          const wfTotal = Number(payload.workerFilteredTotal) || 0;
          setServerWorkerFilteredTotal(wfTotal);
          setServerTotalPages(Math.max(1, Number(payload.totalPages) || 1));
          if (typeof payload.page === 'number' && payload.page !== serverPage) {
            setServerPage(payload.page);
          }
          serverMetaCallbackRef.current?.({
            workerFilteredTotal: wfTotal,
            overallTotal: Number(payload.overallTotal) || 0,
            departments: Array.isArray(payload.departments) ? payload.departments : [],
            sections: Array.isArray(payload.sections) ? payload.sections : [],
            designations: Array.isArray(payload.designations) ? payload.designations : [],
          });
        }
      )
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (active) setServerLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [serverMode, buildServerDisbursementParams, serverPage, serverPageSize, revision, localRefreshNonce]);

  const fetchAllServerItems = useCallback(async (): Promise<EnrichedDisbursementRow[]> => {
    const params = buildServerDisbursementParams(1, 'all');
    const res = await apiFetch(`/api/disbursements/paged?${params.toString()}`);
    if (!res.ok) {
      throw new Error(isEn ? 'Failed to load disbursement rows.' : 'পেমেন্ট তালিকা লোড করা যায়নি।');
    }
    const payload = (await res.json()) as {items?: EnrichedDisbursementRow[]};
    const items = Array.isArray(payload.items) ? payload.items : [];
    for (const item of items) {
      knownItemsByEmpIdRef.current.set(item.row.employee.employeeId, item);
    }
    return items;
  }, [buildServerDisbursementParams, isEn]);

  const disbMap = useMemo(() => {
    const map = new Map<string, SalaryDisbursement>();
    for (const d of disbursements) map.set(d.employeeId, d);
    return map;
  }, [disbursements]);

  const accountMap = useMemo(() => {
    const map = new Map<number, CompanyPaymentAccount>();
    for (const a of companyPaymentAccounts) map.set(a.id, a);
    return map;
  }, [companyPaymentAccounts]);

  const enrichedRows = useMemo<EnrichedDisbursementRow[]>(() => {
    if (serverMode) return [];
    return salaryRows.map((row) => {
      const payment = resolveEmployeePaymentDisplay(row.employee, paymentMethods);
      const disb = disbMap.get(row.employee.employeeId) || null;
      const hasPaidStatus = disb?.status === 'paid';
      const paidAmt = hasPaidStatus
        ? round2((disb?.paidAmount ?? 0) > 0 ? disb!.paidAmount : row.netSalary)
        : 0;
      const dueAmt = round2(Math.max(0, row.netSalary - paidAmt));
      const isPaid = hasPaidStatus && paidAmt > 0.01;
      const isPartial = isPaid && dueAmt > 0.01;
      const isFullyPaid = isPaid && dueAmt <= 0.01;
      return {row, payment, disb, isPaid, isPartial, isFullyPaid, paidAmt, dueAmt};
    });
  }, [serverMode, salaryRows, paymentMethods, disbMap]);

  const clientChannelSummary = useMemo(() => {
    const byCode = new Map<string, {count: number; amount: number; labelEn: string; labelBn: string}>();
    let totalPayable = 0;
    let paidAmount = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidAmount = 0;
    let unpaidCount = 0;
    let incompleteCount = 0;
    if (serverMode) {
      return {
        totalPayable,
        paidAmount,
        paidCount,
        partialCount,
        unpaidAmount,
        unpaidCount,
        incompleteCount,
        byCode,
      };
    }

    for (const item of enrichedRows) {
      totalPayable = round2(totalPayable + item.row.netSalary);
      if (item.isPaid) {
        paidCount += 1;
        if (item.isPartial) partialCount += 1;
        paidAmount = round2(paidAmount + item.paidAmt);
        unpaidAmount = round2(unpaidAmount + item.dueAmt);
      } else {
        unpaidCount += 1;
        unpaidAmount = round2(unpaidAmount + item.row.netSalary);
      }
      if (!item.payment.isComplete) incompleteCount += 1;

      const cur = byCode.get(item.payment.methodCode) || {
        count: 0,
        amount: 0,
        labelEn: item.payment.labelEn,
        labelBn: item.payment.labelBn,
      };
      cur.count += 1;
      cur.amount = round2(cur.amount + item.row.netSalary);
      byCode.set(item.payment.methodCode, cur);
    }

    return {
      totalPayable,
      paidAmount,
      paidCount,
      partialCount,
      unpaidAmount,
      unpaidCount,
      incompleteCount,
      byCode,
    };
  }, [serverMode, enrichedRows]);

  const channelSummary = useMemo(() => {
    if (serverMode && serverSummaryData) {
      const byCode = new Map<
        string,
        {count: number; amount: number; labelEn: string; labelBn: string}
      >();
      for (const entry of serverSummaryData.byCode) {
        byCode.set(entry.code, {
          count: entry.count,
          amount: entry.amount,
          labelEn: entry.labelEn,
          labelBn: entry.labelBn,
        });
      }
      return {
        totalPayable: serverSummaryData.totalPayable,
        paidAmount: serverSummaryData.paidAmount,
        paidCount: serverSummaryData.paidCount,
        partialCount: serverSummaryData.partialCount,
        unpaidAmount: serverSummaryData.unpaidAmount,
        unpaidCount: serverSummaryData.unpaidCount,
        incompleteCount: serverSummaryData.incompleteCount,
        byCode,
      };
    }
    return clientChannelSummary;
  }, [serverMode, serverSummaryData, clientChannelSummary]);

  const filteredRows = useMemo(() => {
    if (serverMode) return [];
    return enrichedRows.filter((item) => {
      if (channelFilter === 'MFS') {
        if (!item.payment.isMfs) return false;
      } else if (channelFilter !== 'ALL') {
        if (item.payment.methodCode !== channelFilter) return false;
      }
      if (statusFilter === 'paid' && !item.isFullyPaid) return false;
      if (statusFilter === 'partial' && !item.isPartial) return false;
      if (statusFilter === 'unpaid' && item.isPaid) return false;
      return true;
    });
  }, [serverMode, enrichedRows, channelFilter, statusFilter]);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const bankResetKey = `${monthConfig.monthKey}|${channelFilter}|${statusFilter}`;
  const bankPagination = usePagination(filteredRows, {
    resetKey: bankResetKey,
    scrollContainerRef: tableScrollRef,
  });

  const displayedItems = serverMode ? serverItems : bankPagination.pagedItems;
  const activeTotalCount = serverMode ? serverTotal : filteredRows.length;
  const activeWorkerCount = serverMode ? serverWorkerFilteredTotal : enrichedRows.length;
  const activeFilteredTotalNet = useMemo(
    () =>
      serverMode
        ? serverFilteredTotalNet
        : round2(filteredRows.reduce((s, item) => s + item.row.netSalary, 0)),
    [serverMode, serverFilteredTotalNet, filteredRows]
  );

  const activePage = serverMode ? serverPage : bankPagination.page;
  const activePageSize = serverMode ? serverPageSize : bankPagination.pageSize;
  const activeTotalPages = serverMode ? serverTotalPages : bankPagination.totalPages;
  const activeStartIndex =
    activeTotalCount === 0
      ? 0
      : activePageSize === 'all'
        ? 0
        : (activePage - 1) * activePageSize;
  const activeEndIndex =
    activeTotalCount === 0
      ? 0
      : activePageSize === 'all'
        ? activeTotalCount
        : Math.min(activeStartIndex + displayedItems.length, activeTotalCount);

  const adviceRows = useMemo(() => {
    const source = serverMode ? adviceItemsOverride || serverItems : filteredRows;
    if (selectedIds.size > 0) {
      return source.filter((item) => selectedIds.has(item.row.employee.employeeId));
    }
    return source;
  }, [serverMode, adviceItemsOverride, serverItems, filteredRows, selectedIds]);

  const adviceTotal = useMemo(
    () => round2(adviceRows.reduce((s, item) => s + item.row.netSalary, 0)),
    [adviceRows]
  );
  const adviceIncompleteCount = useMemo(
    () => adviceRows.filter((item) => !item.payment.isComplete).length,
    [adviceRows]
  );
  const adviceSourceAccount =
    accountMap.get(Number(adviceSourceId)) || defaultAccount || null;

  const allVisibleSelected = serverMode
    ? displayedItems.length > 0 &&
      displayedItems.every((item) => selectedIds.has(item.row.employee.employeeId)) &&
      selectedIds.size >= serverTotal
    : filteredRows.length > 0 &&
      filteredRows.every((item) => selectedIds.has(item.row.employee.employeeId));

  const toggleSelectAll = async () => {
    if (serverMode) {
      if (allVisibleSelected) {
        if (serverTotal <= serverItems.length) {
          const next = new Set(selectedIds);
          for (const item of serverItems) next.delete(item.row.employee.employeeId);
          setSelectedIds(next);
        } else {
          try {
            const allItems = await fetchAllServerItems();
            const next = new Set(selectedIds);
            for (const item of allItems) next.delete(item.row.employee.employeeId);
            setSelectedIds(next);
          } catch {
            setSelectedIds(new Set());
          }
        }
      } else {
        const sourceItems =
          serverTotal <= serverItems.length ? serverItems : await fetchAllServerItems().catch(() => serverItems);
        const next = new Set(selectedIds);
        for (const item of sourceItems) next.add(item.row.employee.employeeId);
        setSelectedIds(next);
      }
      return;
    }
    if (allVisibleSelected) {
      const next = new Set(selectedIds);
      for (const item of filteredRows) next.delete(item.row.employee.employeeId);
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      for (const item of filteredRows) next.add(item.row.employee.employeeId);
      setSelectedIds(next);
    }
  };

  const toggleSelectRow = (empId: string) => {
    const next = new Set(selectedIds);
    if (next.has(empId)) next.delete(empId);
    else next.add(empId);
    setSelectedIds(next);
  };

  const openPayModal = (empIds: string[], mode: 'paid' | 'unpaid') => {
    setActionError('');
    setActionMsg('');
    setPayTargetIds(empIds);
    setPayMode(mode);
    if (mode === 'paid' && empIds.length === 1) {
      const targetItem = serverMode
        ? knownItemsByEmpIdRef.current.get(empIds[0]) ||
          serverItems.find((r) => r.row.employee.employeeId === empIds[0])
        : enrichedRows.find((r) => r.row.employee.employeeId === empIds[0]);
      setCustomPaidAmount(targetItem ? String(round2(targetItem.row.netSalary)) : '');
    } else {
      setCustomPaidAmount('');
    }
    setSourceAccountId(defaultAccount ? String(defaultAccount.id) : '');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setReferenceNo('');
    setPaymentNote('');
    setPayModalOpen(true);
  };

  const singlePayTarget =
    payMode === 'paid' && payTargetIds.length === 1
      ? (serverMode
          ? knownItemsByEmpIdRef.current.get(payTargetIds[0]) ||
            serverItems.find((item) => item.row.employee.employeeId === payTargetIds[0]) ||
            null
          : enrichedRows.find((item) => item.row.employee.employeeId === payTargetIds[0]) || null)
      : null;

  const handleConfirmDisbursement = async (e: FormEvent) => {
    e.preventDefault();
    if (payTargetIds.length === 0) return;

    const targetSet = new Set(payTargetIds);
    let matchedRows: EnrichedDisbursementRow[];
    if (serverMode) {
      matchedRows = payTargetIds
        .map((id) => knownItemsByEmpIdRef.current.get(id))
        .filter((it): it is EnrichedDisbursementRow => Boolean(it));
      if (matchedRows.length < targetSet.size) {
        try {
          const allItems = await fetchAllServerItems();
          matchedRows = allItems.filter((item) => targetSet.has(item.row.employee.employeeId));
        } catch (err) {
          setActionError(err instanceof Error ? err.message : 'Failed to load disbursement rows.');
          return;
        }
      }
    } else {
      matchedRows = enrichedRows.filter((item) => targetSet.has(item.row.employee.employeeId));
    }
    if (matchedRows.length === 0) return;

    let singlePaidAmt: number | null = null;
    if (payMode === 'paid' && matchedRows.length === 1) {
      const parsed = round2(Number(customPaidAmount));
      const maxNet = round2(matchedRows[0].row.netSalary);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setActionError(
          isEn
            ? 'Paid amount must be greater than zero.'
            : 'পরিশোধিত টাকার পরিমাণ শূন্যের বেশি হতে হবে।'
        );
        return;
      }
      if (parsed > maxNet + 0.01) {
        setActionError(
          isEn
            ? `Paid amount cannot exceed net payable (${formatBDT(maxNet, settings.currency)}).`
            : `পরিশোধিত টাকা নিট প্রদেয়ের (${formatBDT(maxNet, settings.currency)}) বেশি হতে পারবে না।`
        );
        return;
      }
      singlePaidAmt = Math.min(parsed, maxNet);
    }

    const verified = await ensureReauthenticated({
      actionLabel:
        payMode === 'paid'
          ? isEn
            ? 'Mark Salary Disbursement as Paid'
            : 'বেতন পরিশোধিত হিসেবে সংরক্ষণ'
          : isEn
            ? 'Revert Salary Disbursement Status'
            : 'বেতন পরিশোধ স্ট্যাটাস পরিবর্তন',
    });
    if (!verified) {
      setActionError(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }

    setSubmitting(true);
    setActionError('');
    try {
      const items = matchedRows.map((item) => ({
        employeeId: item.row.employee.employeeId,
        paidAmount:
          payMode === 'paid'
            ? singlePaidAmt !== null
              ? singlePaidAmt
              : item.row.netSalary
            : 0,
        paymentMethodId: item.payment.methodId,
      }));

      const res = await apiFetch('/api/disbursements/batch', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          status: payMode,
          companyAccountId: sourceAccountId ? Number(sourceAccountId) : null,
          paymentDate,
          referenceNo: referenceNo.trim(),
          note: paymentNote.trim(),
          items,
        }),
      });
      const data = (await res.json()) as {error?: string; updatedCount?: number};
      if (!res.ok) {
        setActionError(
          data.error || (isEn ? 'Failed to update payment status.' : 'পেমেন্ট স্ট্যাটাস আপডেট করা যায়নি।')
        );
        return;
      }
      setPayModalOpen(false);
      setSelectedIds(new Set());
      const isPartialSave =
        payMode === 'paid' &&
        singlePaidAmt !== null &&
        matchedRows[0] &&
        singlePaidAmt < matchedRows[0].row.netSalary - 0.01;
      setActionMsg(
        payMode === 'paid'
          ? isPartialSave
            ? isEn
              ? `Recorded partial payment of ${formatBDT(singlePaidAmt!, settings.currency)} for ${matchedRows[0].row.employee.name}.`
              : `${matchedRows[0].row.employee.name}-এর জন্য ${formatBDT(singlePaidAmt!, settings.currency)} আংশিক পরিশোধ সংরক্ষণ করা হয়েছে।`
            : isEn
              ? `Marked ${data.updatedCount || items.length} employee(s) as Paid.`
              : `${data.updatedCount || items.length} জন কর্মীর বেতন Paid চিহ্নিত করা হয়েছে।`
          : isEn
            ? `Reverted ${data.updatedCount || items.length} employee(s) to Unpaid.`
            : `${data.updatedCount || items.length} জন কর্মীকে Unpaid অবস্থায় ফেরানো হয়েছে।`
      );
      await onRefresh();
      if (serverMode) {
        setLocalRefreshNonce((n) => n + 1);
      }
    } catch {
      setActionError(isEn ? 'Network error while updating payment status.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportDisbursementExcel = async () => {
    let exportItems: EnrichedDisbursementRow[] = filteredRows;
    if (serverMode) {
      try {
        exportItems =
          serverTotal <= serverItems.length ? serverItems : await fetchAllServerItems();
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to load disbursement rows.'
              : 'পেমেন্ট তালিকা লোড করা যায়নি।'
        );
        return;
      }
    }
    const headers = [
      'SL',
      'Employee ID',
      'Employee Name',
      'Department',
      'Designation',
      'Payment Method',
      'Bank / Provider',
      'Branch',
      'Account Holder Name',
      'Account / Wallet Number',
      'Routing Number',
      'Net Payable',
      'Paid Amount',
      'Remaining Due',
      'Payment Status',
      'Payment Date',
      'Reference No.',
      'Company Source Account',
    ];
    const rows: (string | number)[][] = exportItems.map(
      ({row, payment, disb, isPartial, isFullyPaid, paidAmt, dueAmt}, idx) => {
        const srcAcc = disb?.companyAccountId ? accountMap.get(disb.companyAccountId) : undefined;
        return [
          idx + 1,
          row.employee.employeeId,
          row.employee.name,
          row.employee.department,
          row.employee.designation,
          payment.labelEn,
          payment.bankOrProvider,
          payment.branchName,
          payment.accountHolderName,
          payment.category === 'cash' ? 'Cash in Hand' : payment.accountNumber,
          payment.routingNumber,
          row.netSalary,
          paidAmt,
          dueAmt,
          isFullyPaid ? 'Paid' : isPartial ? 'Partial Paid' : 'Unpaid',
          disb?.paymentDate || '',
          disb?.referenceNo || '',
          srcAcc ? `${srcAcc.label} (${srcAcc.accountNumber})` : '',
        ];
      }
    );
    const totalNet = round2(exportItems.reduce((s, item) => s + item.row.netSalary, 0));
    const totalPaid = round2(exportItems.reduce((s, item) => s + item.paidAmt, 0));
    const totalDue = round2(exportItems.reduce((s, item) => s + item.dueAmt, 0));
    rows.push([
      '',
      'TOTAL',
      `${exportItems.length} employees`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      totalNet,
      totalPaid,
      totalDue,
      '',
      '',
      '',
      '',
    ]);
    exportToExcel(
      `Salary_Disbursement_${monthConfig.monthKey}_${channelFilter}.xlsx`,
      'Disbursement',
      headers,
      rows
    );
  };

  const openBankAdviceModal = async () => {
    setActionError('');
    const verified = await ensureReauthenticated({
      actionLabel: isEn
        ? 'Generate / Print Bank Advice Letter'
        : 'ব্যাংক অ্যাডভাইস লেটার তৈরি ও প্রিন্ট করা',
    });
    if (!verified) {
      setActionError(
        isEn
          ? 'Identity verification cancelled. Bank Advice preview was not opened.'
          : 'নিরাপত্তা যাচাই বাতিল করা হয়েছে। ব্যাংক অ্যাডভাইস খোলা হয়নি।'
      );
      return;
    }

    if (serverMode) {
      try {
        if (selectedIds.size > 0) {
          const allKnown = Array.from(selectedIds).every((id) =>
            knownItemsByEmpIdRef.current.has(id)
          );
          if (allKnown) {
            setAdviceItemsOverride(
              Array.from(selectedIds)
                .map((id) => knownItemsByEmpIdRef.current.get(id))
                .filter((it): it is EnrichedDisbursementRow => Boolean(it))
            );
          } else {
            const allItems = await fetchAllServerItems();
            setAdviceItemsOverride(allItems);
          }
        } else if (serverTotal <= serverItems.length) {
          setAdviceItemsOverride(serverItems);
        } else {
          const allItems = await fetchAllServerItems();
          setAdviceItemsOverride(allItems);
        }
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to load disbursement list.'
              : 'পেমেন্ট তালিকা লোড করা যায়নি।'
        );
        return;
      }
    } else {
      setAdviceItemsOverride(null);
    }

    const channelLabel =
      channelFilter === 'ALL'
        ? isEn
          ? 'Bank Transfer / MFS'
          : 'ব্যাংক ট্রান্সফার / MFS'
        : channelFilter === 'MFS'
          ? 'Mobile Banking (MFS)'
          : paymentMethods.find((m) => m.code === channelFilter)?.nameEn || channelFilter;
    const pickedSource =
      companyPaymentAccounts.find((a) => {
        const pm = paymentMethods.find((m) => m.id === a.paymentMethodId);
        return pm?.code === channelFilter && a.isActive;
      }) || defaultAccount;
    setAdviceSourceId(pickedSource ? String(pickedSource.id) : '');
    setAdviceRecipient(
      pickedSource
        ? isEn
          ? `The Manager, ${pickedSource.bankOrProviderName || channelLabel}${pickedSource.branchName ? `, ${pickedSource.branchName}` : ''}`
          : `ব্যবস্থাপক, ${pickedSource.bankOrProviderName || channelLabel}${pickedSource.branchName ? `, ${pickedSource.branchName}` : ''}`
        : isEn
          ? `The Manager / Corporate Team, ${channelLabel}`
          : `ব্যবস্থাপক / কর্পোরেট টিম, ${channelLabel}`
    );
    setAdviceSubject(
      settings.bankAdvice?.defaultSubject
        ? `${settings.bankAdvice.defaultSubject} (${monthLabel})`
        : isEn
          ? `Request for Salary Disbursement for ${monthLabel}`
          : `${monthLabel} মাসের বেতন প্রদানের অনুরোধ`
    );
    setAdviceOpen(true);
  };

  const activeMethodsList = paymentMethods.filter(
    (m) => m.isActive || channelSummary.byCode.has(m.code)
  );

  return (
    <div className="space-y-4">
      {/* Missing company account callout */}
      {companyPaymentAccounts.length === 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between no-print">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <span className="font-semibold">
                {isEn
                  ? 'No company payroll bank or MFS account configured yet.'
                  : 'এখনো কোম্পানির পেরোল ব্যাংক বা MFS অ্যাকাউন্ট যোগ করা হয়নি।'}
              </span>{' '}
              {isEn
                ? 'Add your source account in Settings so Bank Advice letters and payment logs auto-fill it.'
                : 'ব্যাংক অ্যাডভাইস লেটার ও পেমেন্ট লগে স্বয়ংক্রিয়ভাবে দেখাতে Settings থেকে কোম্পানির অ্যাকাউন্ট যোগ করুন।'}
            </div>
          </div>
          {onNavigateToSettings && (
            <button
              type="button"
              onClick={() => onNavigateToSettings('banking')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5" />
              {isEn ? 'Open Banking Settings' : 'ব্যাংকিং সেটিংস খুলুন'}
            </button>
          )}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 no-print">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isEn ? 'Total Payable' : 'মোট প্রদেয় বেতন'}</span>
            <Building2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
            {formatBDT(channelSummary.totalPayable, settings.currency)}
          </div>
          <div className="font-mono-num mt-0.5 text-xs text-slate-500">
            {activeWorkerCount} {isEn ? 'employees' : 'জন কর্মী'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isEn ? 'Paid' : 'পরিশোধিত (Paid)'}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="font-mono-num mt-1 text-lg font-bold text-emerald-800">
            {formatBDT(channelSummary.paidAmount, settings.currency)}
          </div>
          <div className="font-mono-num mt-0.5 text-xs text-slate-500">
            {channelSummary.paidCount} {isEn ? 'employees' : 'জন কর্মী'}
            {channelSummary.partialCount > 0
              ? isEn
                ? ` (${channelSummary.partialCount} partial)`
                : ` (${channelSummary.partialCount} আংশিক)`
              : ''}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isEn ? 'Unpaid / Remaining Due' : 'বাকি (Due)'}</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
            {formatBDT(channelSummary.unpaidAmount, settings.currency)}
          </div>
          <div className="font-mono-num mt-0.5 text-xs text-slate-500">
            {channelSummary.unpaidCount + channelSummary.partialCount}{' '}
            {isEn ? 'employees with due' : 'জন বাকি আছে'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isEn ? 'Incomplete Accounts' : 'অসম্পূর্ণ তথ্য'}</span>
            <AlertTriangle
              className={`h-4 w-4 ${channelSummary.incompleteCount > 0 ? 'text-amber-600' : 'text-slate-300'}`}
            />
          </div>
          <div
            className={`font-mono-num mt-1 text-lg font-bold ${
              channelSummary.incompleteCount > 0 ? 'text-amber-800' : 'text-slate-900'
            }`}
          >
            {channelSummary.incompleteCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {channelSummary.incompleteCount > 0
              ? isEn
                ? 'Missing account/wallet no.'
                : 'অ্যাকাউন্ট/ওয়ালেট নম্বর নেই'
              : isEn
                ? 'All accounts complete'
                : 'সব তথ্য সম্পূর্ণ'}
          </div>
        </div>
      </div>

      {/* Main Panel */}
      <div
        className={
          adviceOpen
            ? 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 print:hidden'
            : 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4'
        }
      >
        {/* Channel & Status Filter Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 no-print">
          <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 self-start">
            <button
              type="button"
              onClick={() => setChannelFilter('ALL')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                channelFilter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? `All (${activeWorkerCount})` : `সব মাধ্যম (${activeWorkerCount})`}
            </button>
            <button
              type="button"
              onClick={() => setChannelFilter('MFS')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                channelFilter === 'MFS'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? 'All MFS' : 'সব MFS'}
            </button>
            {activeMethodsList.map((m) => {
              const cnt = channelSummary.byCode.get(m.code)?.count || 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChannelFilter(m.code)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    channelFilter === m.code
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isEn ? m.nameEn : m.nameBn} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs">
                {(
                  [
                    {id: 'ALL', label: isEn ? 'All Status' : 'সব'},
                    {id: 'unpaid', label: isEn ? 'Unpaid' : 'বাকি'},
                    {id: 'partial', label: isEn ? 'Partial Paid' : 'আংশিক পরিশোধ'},
                    {id: 'paid', label: isEn ? 'Paid' : 'সম্পূর্ণ পরিশোধ'},
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={`rounded-md px-2.5 py-1 font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      statusFilter === s.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowAccounts((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {showAccounts ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showAccounts
                  ? isEn
                    ? 'Mask Acc No.'
                    : 'নম্বর লুকান'
                  : isEn
                    ? 'Show Acc No.'
                    : 'নম্বর দেখান'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManage && selectedIds.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => openPayModal(Array.from(selectedIds), 'paid')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {isEn ? `Mark Paid (${selectedIds.size})` : `Paid চিহ্নিত (${selectedIds.size})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPayModal(Array.from(selectedIds), 'unpaid')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    {isEn ? 'Revert Unpaid' : 'Unpaid করুন'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void openBankAdviceModal()}
                disabled={activeTotalCount === 0}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                {isEn ? 'Bank Advice (PDF)' : 'ব্যাংক অ্যাডভাইস (PDF)'}
              </button>
              <button
                type="button"
                onClick={() => void handleExportDisbursementExcel()}
                disabled={activeTotalCount === 0}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                {isEn ? 'Excel Export' : 'এক্সেল এক্সপোর্ট'}
              </button>
            </div>
          </div>
        </div>

        {actionMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800 no-print">
            {actionMsg}
          </div>
        )}
        {actionError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800 no-print">
            {actionError}
          </div>
        )}

        {/* Disbursement Table */}
        <div ref={tableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[360px] print:max-h-none print:overflow-visible rounded-lg border border-slate-200">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="bg-slate-50 font-semibold text-slate-700">
              <tr>
                {canManage && (
                  <th className="w-[40px] min-w-[40px] max-w-[40px] border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-center md:sticky md:left-0 lg:sticky lg:top-0 z-30 no-print">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={() => void toggleSelectAll()}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                  </th>
                )}
                <th
                  className={`w-[96px] min-w-[96px] max-w-[96px] border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap md:sticky ${
                    canManage ? 'md:left-[40px]' : 'md:left-0'
                  } lg:sticky lg:top-0 z-30`}
                >
                  {isEn ? 'ID' : 'আইডি'}
                </th>
                <th
                  className={`min-w-[175px] border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap md:sticky ${
                    canManage ? 'md:left-[136px]' : 'md:left-[96px]'
                  } md:border-r md:border-r-slate-200 lg:sticky lg:top-0 z-30`}
                >
                  {isEn ? 'Employee' : 'কর্মীর নাম'}
                </th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Method & Provider' : 'মাধ্যম ও ব্যাংক'}</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Account / Wallet No.' : 'অ্যাকাউন্ট / ওয়ালেট'}</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Branch / Routing' : 'শাখা / রাউটিং'}</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap">{isEn ? 'Net Payable' : 'নিট প্রদেয়'}</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Status & Ref' : 'স্ট্যাটাস ও রেফারেন্স'}</th>
                {canManage && (
                  <th className="md:sticky md:right-0 lg:top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap no-print">
                    {isEn ? 'Action' : 'অ্যাকশন'}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {serverMode && serverLoading && displayedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 9 : 7}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    {isEn ? 'Loading disbursement list...' : 'পেমেন্ট তালিকা লোড হচ্ছে...'}
                  </td>
                </tr>
              ) : activeTotalCount === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 9 : 7}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    {isEn
                      ? 'No employees match the selected payment filter.'
                      : 'নির্বাচিত ফিল্টারে কোনো কর্মী পাওয়া যায়নি।'}
                  </td>
                </tr>
              ) : (
                displayedItems.map(({row, payment, disb, isPaid, isPartial, paidAmt, dueAmt}) => {
                  const empId = row.employee.employeeId;
                  const checked = selectedIds.has(empId);
                  const srcAcc = disb?.companyAccountId ? accountMap.get(disb.companyAccountId) : undefined;
                  const rowBg = checked ? 'bg-teal-50' : 'bg-white';
                  return (
                    <tr
                      key={empId}
                      className={`group ${rowBg} hover:bg-slate-50`}
                    >
                      {canManage && (
                        <td
                          className={`w-[40px] min-w-[40px] max-w-[40px] border-b border-slate-100 group-last:border-b-0 ${rowBg} group-hover:bg-slate-50 px-3 py-2.5 text-center md:sticky md:left-0 z-10 no-print`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectRow(empId)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                          />
                        </td>
                      )}
                      <td
                        className={`w-[96px] min-w-[96px] max-w-[96px] border-b border-slate-100 group-last:border-b-0 ${rowBg} group-hover:bg-slate-50 px-3 py-2.5 whitespace-nowrap md:sticky ${
                          canManage ? 'md:left-[40px]' : 'md:left-0'
                        } z-10`}
                      >
                        <ClickableWorkerTrigger
                          employeeId={empId}
                          label={empId}
                          variant="id"
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                        />
                      </td>
                      <td
                        className={`min-w-[175px] border-b border-slate-100 group-last:border-b-0 ${rowBg} group-hover:bg-slate-50 px-3 py-2.5 md:sticky ${
                          canManage ? 'md:left-[136px]' : 'md:left-[96px]'
                        } md:border-r md:border-r-slate-200 z-10`}
                      >
                        <ClickableWorkerTrigger
                          employeeId={empId}
                          label={row.employee.name}
                          variant="name"
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                        />
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          {row.employee.department} · {row.employee.designation}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">
                          {isEn ? payment.labelEn : payment.labelBn}
                        </div>
                        {payment.bankOrProvider && payment.bankOrProvider !== payment.labelEn && (
                          <div className="text-[11px] text-slate-500">{payment.bankOrProvider}</div>
                        )}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 font-mono-num whitespace-nowrap">
                        {payment.category === 'cash' ? (
                          <span className="text-slate-500">
                            {isEn ? 'Cash in Hand' : 'হাতে নগদ'}
                          </span>
                        ) : payment.accountNumber ? (
                          <span className="font-medium text-slate-900">
                            {maskAccountValue(payment.accountNumber, showAccounts)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <AlertTriangle className="h-3 w-3" />
                            {isEn ? 'Missing' : 'অসম্পূর্ণ'}
                          </span>
                        )}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        <div>{payment.branchName || '—'}</div>
                        {payment.routingNumber && (
                          <div className="font-mono-num text-[11px] text-slate-400">
                            RT: {payment.routingNumber}
                          </div>
                        )}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {formatBDT(row.netSalary, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 whitespace-nowrap">
                        {isPartial ? (
                          <div>
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                              <Clock className="h-3.5 w-3.5" />
                              {isEn ? 'Partial Paid' : 'আংশিক পরিশোধিত'}
                            </span>
                            <div className="font-mono-num text-[11px] text-slate-600">
                              {isEn ? 'Paid:' : 'পরিশোধ:'} {formatBDT(paidAmt, settings.currency)} ·{' '}
                              <span className="font-semibold text-amber-700">
                                {isEn ? 'Due:' : 'বাকি:'} {formatBDT(dueAmt, settings.currency)}
                              </span>
                            </div>
                            <div className="font-mono-num text-[10.5px] text-slate-500">
                              {disb?.paymentDate || ''}
                              {disb?.referenceNo ? ` · Ref: ${disb.referenceNo}` : ''}
                            </div>
                            {srcAcc && (
                              <div className="text-[11px] text-slate-400">{srcAcc.label}</div>
                            )}
                          </div>
                        ) : isPaid ? (
                          <div>
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isEn ? 'Paid' : 'পরিশোধিত'}
                            </span>
                            <div className="font-mono-num text-[11px] text-slate-500">
                              {disb?.paymentDate || ''}
                              {disb?.referenceNo ? ` · Ref: ${disb.referenceNo}` : ''}
                            </div>
                            {srcAcc && (
                              <div className="text-[11px] text-slate-400">{srcAcc.label}</div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <Clock className="h-3.5 w-3.5" />
                            {isEn ? 'Unpaid' : 'বাকি'}
                          </span>
                        )}
                      </td>
                      {canManage && (
                        <td
                          className={`md:sticky md:right-0 z-10 border-b border-l border-b-slate-100 group-last:border-b-0 border-l-slate-200 px-3 py-2.5 text-right whitespace-nowrap no-print ${rowBg} group-hover:bg-slate-50`}
                        >
                          {isPartial ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openPayModal([empId], 'paid')}
                                className="rounded-md bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                              >
                                {isEn ? 'Pay Due' : 'বাকি দিন'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openPayModal([empId], 'unpaid')}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                              >
                                {isEn ? 'Revert' : 'Unpaid'}
                              </button>
                            </div>
                          ) : isPaid ? (
                            <button
                              type="button"
                              onClick={() => openPayModal([empId], 'unpaid')}
                              className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                            >
                              {isEn ? 'Revert' : 'Unpaid'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPayModal([empId], 'paid')}
                              className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              {isEn ? 'Mark Paid' : 'Paid করুন'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {activeTotalCount > 0 && (
              <tfoot>
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td colSpan={canManage ? 6 : 5} className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-right">
                    {isEn
                      ? `Total (${activeTotalCount} employees):`
                      : `সর্বমোট (${activeTotalCount} জন কর্মী):`}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-right font-mono-num whitespace-nowrap">
                    {formatBDT(activeFilteredTotalNet, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50" />
                  {canManage && (
                    <td className="md:sticky md:right-0 z-10 border-t-2 border-l border-t-slate-200 border-l-slate-200 bg-slate-50 no-print" />
                  )}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {activeTotalCount > 0 && (
          <TablePagination
            page={activePage}
            pageSize={activePageSize}
            totalItems={activeTotalCount}
            totalPages={activeTotalPages}
            startIndex={activeStartIndex}
            endIndex={activeEndIndex}
            onPageChange={(nextPage) => {
              if (serverMode) {
                setServerPage(nextPage);
                tableScrollRef.current?.scrollTo({top: 0, behavior: 'smooth'});
              } else {
                bankPagination.setPage(nextPage);
              }
            }}
            onPageSizeChange={(nextSize) => {
              if (serverMode) {
                setServerPageSize(nextSize);
                setServerPage(1);
                tableScrollRef.current?.scrollTo({top: 0, behavior: 'smooth'});
              } else {
                bankPagination.setPageSize(nextSize);
              }
            }}
            isEn={isEn}
          />
        )}
      </div>

      {/* Mark Paid / Revert Unpaid Modal */}
      {payModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDisbursement}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {payMode === 'paid'
                    ? isEn
                      ? `Mark ${payTargetIds.length} Employee(s) as Paid`
                      : `${payTargetIds.length} জন কর্মীর বেতন Paid চিহ্নিত করুন`
                    : isEn
                      ? `Revert ${payTargetIds.length} Employee(s) to Unpaid`
                      : `${payTargetIds.length} জন কর্মীকে Unpaid করুন`}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">{monthLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {payMode === 'paid' && (
              <>
                {singlePayTarget && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">
                        {singlePayTarget.row.employee.name} ({singlePayTarget.row.employee.employeeId})
                      </span>
                      <span className="font-mono-num text-slate-700">
                        {isEn ? 'Net:' : 'নিট:'}{' '}
                        <strong>{formatBDT(singlePayTarget.row.netSalary, settings.currency)}</strong>
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-semibold text-slate-700">
                          {isEn ? 'Paid Amount (Full or Partial) *' : 'পরিশোধিত টাকা (পূর্ণ বা আংশিক) *'}
                        </label>
                        {singlePayTarget.isPartial && (
                          <span className="font-mono-num text-[11px] text-amber-700">
                            {isEn ? 'Previously paid:' : 'পূর্বে পরিশোধ:'}{' '}
                            {formatBDT(singlePayTarget.paidAmt, settings.currency)}
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={singlePayTarget.row.netSalary}
                        required
                        value={customPaidAmount}
                        onChange={(e) => setCustomPaidAmount(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                      />
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">
                          {isEn ? 'Remaining Due after save:' : 'সংরক্ষণের পর বাকি থাকবে:'}
                        </span>
                        <span
                          className={`font-mono-num font-semibold ${
                            round2(
                              Math.max(
                                0,
                                singlePayTarget.row.netSalary - (Number(customPaidAmount) || 0)
                              )
                            ) > 0.01
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatBDT(
                            round2(
                              Math.max(
                                0,
                                singlePayTarget.row.netSalary - (Number(customPaidAmount) || 0)
                              )
                            ),
                            settings.currency
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Company Source Account' : 'কোম্পানির সোর্স অ্যাকাউন্ট'}
                  </label>
                  <select
                    value={sourceAccountId}
                    onChange={(e) => setSourceAccountId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">
                      {isEn ? '-- Optional / Cash --' : '-- ঐচ্ছিক / ক্যাশ --'}
                    </option>
                    {companyPaymentAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} ({a.accountNumber || a.bankOrProviderName})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Payment Date *' : 'পেমেন্ট তারিখ *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Transaction / Cheque / Batch Ref No.' : 'ট্রানজেকশন / চেক / ব্যাচ রেফারেন্স'}
                  </label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="e.g., BEFTN-202612-001 or bKash Batch #14"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Note (optional)' : 'নোট (ঐচ্ছিক)'}
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder={isEn ? 'Reason or remark...' : 'মন্তব্য বা কারণ...'}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            {actionError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {actionError}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Cancel' : 'বাতিল'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  payMode === 'paid'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                {submitting
                  ? isEn
                    ? 'Saving...'
                    : 'সংরক্ষণ হচ্ছে...'
                  : payMode === 'paid'
                    ? isEn
                      ? 'Confirm Paid'
                      : 'Paid নিশ্চিত করুন'
                    : isEn
                      ? 'Confirm Revert'
                      : 'Unpaid নিশ্চিত করুন'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Official Bank Advice Letter Modal (A4 Print / PDF) */}
      {adviceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            {/* Toolbar (Hidden on print) */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileText className="h-4 w-4 text-teal-700" />
                <span>{isEn ? 'Bank Advice Letter Preview' : 'ব্যাংক অ্যাডভাইস লেটার প্রিভিউ'}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {isEn ? 'Print / Save PDF' : 'প্রিন্ট / PDF সেভ'}
                </button>
                <button
                  type="button"
                  onClick={() => setAdviceOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Editable Letter Metadata (Hidden on print) */}
            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white px-5 py-3 sm:grid-cols-2 lg:grid-cols-4 no-print">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {isEn ? 'Company Source Account' : 'কোম্পানি অ্যাকাউন্ট'}
                </label>
                <select
                  value={adviceSourceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setAdviceSourceId(nextId);
                    const acc = accountMap.get(Number(nextId));
                    if (acc) {
                      setAdviceRecipient(
                        `The Manager, ${acc.bankOrProviderName}${acc.branchName ? `, ${acc.branchName}` : ''}`
                      );
                    }
                  }}
                  className="mt-1 w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="">{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                  {companyPaymentAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {isEn ? 'Advice Date' : 'চিঠির তারিখ'}
                </label>
                <input
                  type="date"
                  value={adviceDate}
                  onChange={(e) => setAdviceDate(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {isEn ? 'Reference No.' : 'স্মারক / রেফ নং'}
                </label>
                <input
                  type="text"
                  value={adviceRef}
                  onChange={(e) => setAdviceRef(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-200 px-2.5 py-1.5 font-mono-num text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {isEn ? 'To (Recipient)' : 'প্রাপক'}
                </label>
                <input
                  type="text"
                  value={adviceRecipient}
                  onChange={(e) => setAdviceRecipient(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            {adviceIncompleteCount > 0 && (
              <div className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 no-print">
                <AlertTriangle className="inline h-3.5 w-3.5 mr-1 text-amber-600" />
                {isEn
                  ? `Warning: ${adviceIncompleteCount} employee(s) in this list are missing bank account or wallet numbers.`
                  : `সতর্কতা: এই তালিকার ${adviceIncompleteCount} জন কর্মীর ব্যাংক বা ওয়ালেট নম্বর অসম্পূর্ণ রয়েছে।`}
              </div>
            )}

            {/* Printable A4 Letter Body */}
            <div className="p-6 sm:p-10 space-y-5 text-slate-900 text-xs">
              {/* Letterhead */}
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-4">
                <div className="flex items-start gap-3">
                  {settings.factoryLogo && (
                    <img
                      src={settings.factoryLogo}
                      alt={settings.factoryName}
                      className="h-12 w-12 object-contain"
                    />
                  )}
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-slate-900">
                      {settings.factoryName}
                    </h2>
                    {settings.factoryAddress && (
                      <p className="mt-0.5 text-xs text-slate-600">{settings.factoryAddress}</p>
                    )}
                  </div>
                </div>
                <div className="text-right font-mono-num text-[11px] text-slate-600 shrink-0">
                  <div>
                    <span className="font-semibold text-slate-800">Date:</span> {adviceDate}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Ref:</span> {adviceRef}
                  </div>
                </div>
              </div>

              {/* Recipient & Subject */}
              <div className="space-y-1.5 leading-relaxed">
                <div className="font-semibold">To,</div>
                <div>{adviceRecipient}</div>
                <div className="pt-2 font-bold underline">Subject: {adviceSubject}</div>
              </div>

              {/* Body */}
              <div className="space-y-2 leading-relaxed">
                <p>Dear Sir / Madam,</p>
                <p>
                  {adviceNote}{' '}
                  {adviceSourceAccount ? (
                    <>
                      Please debit our account{' '}
                      <span className="font-mono-num font-bold">
                        {adviceSourceAccount.accountName || settings.factoryName}
                      </span>{' '}
                      (A/C No.:{' '}
                      <span className="font-mono-num font-bold">
                        {adviceSourceAccount.accountNumber}
                      </span>
                      {adviceSourceAccount.branchName ? `, ${adviceSourceAccount.branchName}` : ''}
                      {adviceSourceAccount.routingNumber
                        ? `, Routing: ${adviceSourceAccount.routingNumber}`
                        : ''}
                      ) for the total amount of{' '}
                      <span className="font-mono-num font-bold">
                        {formatBDT(adviceTotal, settings.currency)}
                      </span>{' '}
                      towards salary payment for <strong>{monthLabel}</strong>.
                    </>
                  ) : (
                    <>
                      The total disbursement amount for <strong>{monthLabel}</strong> is{' '}
                      <span className="font-mono-num font-bold">
                        {formatBDT(adviceTotal, settings.currency)}
                      </span>
                      .
                    </>
                  )}
                </p>
              </div>

              {/* Schedule Table */}
              <table className="w-full border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-300 px-2 py-1.5 text-center">SL</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">ID</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Account Holder / Name</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Method / Bank & Branch</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Account / Wallet No.</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Routing No.</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {adviceRows.map(({row, payment}, idx) => (
                    <tr key={row.employee.employeeId}>
                      <td className="border border-slate-300 px-2 py-1 text-center font-mono-num">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono-num whitespace-nowrap">
                        {row.employee.employeeId}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">
                        {payment.accountHolderName || row.employee.name}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">
                        {payment.bankOrProvider || payment.labelEn}
                        {payment.branchName ? `, ${payment.branchName}` : ''}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono-num whitespace-nowrap">
                        {payment.category === 'cash' ? 'Cash in Hand' : payment.accountNumber || '—'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono-num whitespace-nowrap">
                        {payment.routingNumber || '—'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono-num font-semibold whitespace-nowrap">
                        {formatBDT(row.netSalary, settings.currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold">
                    <td colSpan={6} className="border border-slate-300 px-2 py-1.5 text-right">
                      Grand Total ({adviceRows.length} Employee{adviceRows.length === 1 ? '' : 's'}):
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-mono-num">
                      {formatBDT(adviceTotal, settings.currency)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <p className="text-[11px]">
                <strong>In Words:</strong> {numberToWordsForAdvice(adviceTotal, settings.currency)}
              </p>

              {/* Signatories */}
              <div className="grid grid-cols-3 gap-8 pt-16 text-center text-[11px]">
                <div>
                  <div className="border-t border-slate-500 pt-1.5">
                    {settings.bankAdvice?.preparedByName && (
                      <div className="font-semibold text-slate-900">
                        {settings.bankAdvice.preparedByName}
                      </div>
                    )}
                    <div className="text-slate-600">
                      {settings.bankAdvice?.preparedByTitle || 'Prepared By'}
                    </div>
                  </div>
                </div>
                <div>
                  <div className="border-t border-slate-500 pt-1.5">
                    {settings.bankAdvice?.checkedByName && (
                      <div className="font-semibold text-slate-900">
                        {settings.bankAdvice.checkedByName}
                      </div>
                    )}
                    <div className="text-slate-600">
                      {settings.bankAdvice?.checkedByTitle || 'Checked By'}
                    </div>
                  </div>
                </div>
                <div>
                  <div className="border-t border-slate-500 pt-1.5">
                    {settings.bankAdvice?.authorizedByName && (
                      <div className="font-semibold text-slate-900">
                        {settings.bankAdvice.authorizedByName}
                      </div>
                    )}
                    <div className="text-slate-600">
                      {settings.bankAdvice?.authorizedByTitle || 'Authorized Signatory'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
