import {AlertTriangle, CheckCircle2, RefreshCw, Search, ShieldCheck, TrendingUp, X} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {formatBDT, getCurrencySymbol} from '../../shared/formatters';
import {
  calculateGrossSalary,
  round2,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type GradeSyncMode,
  type GradeSyncPreviewEmployee,
  type GradeSyncPreviewResponse,
  type SalaryBreakdownValues,
  type SalaryGrade,
} from '../../shared/payrollEngine';
import {apiFetch} from '../../utils/authClient';

interface GradeSyncPreviewModalProps {
  grade: SalaryGrade | null;
  settings: AppSettings;
  onClose: () => void;
  onSynced: (result: {updatedCount: number; skippedCount: number; mode: GradeSyncMode; gradeName: string}) => Promise<void> | void;
}

type PreviewFilter = 'all' | 'will_update' | 'protected';

function sumComponents(c: SalaryBreakdownValues): number {
  return round2(c.basicSalary + c.houseRent + c.medicalAllowance + c.transportAllowance + c.otherAllowance);
}

function componentsMatch(a: SalaryBreakdownValues, b: SalaryBreakdownValues): boolean {
  return (
    Math.abs(a.basicSalary - b.basicSalary) < 0.01 &&
    Math.abs(a.houseRent - b.houseRent) < 0.01 &&
    Math.abs(a.medicalAllowance - b.medicalAllowance) < 0.01 &&
    Math.abs(a.transportAllowance - b.transportAllowance) < 0.01 &&
    Math.abs(a.otherAllowance - b.otherAllowance) < 0.01
  );
}

export default function GradeSyncPreviewModal({
  grade,
  settings,
  onClose,
  onSynced,
}: GradeSyncPreviewModalProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<GradeSyncPreviewResponse | null>(null);

  const [mode, setMode] = useState<GradeSyncMode>('protect_higher');
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<PreviewFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [deltaInputs, setDeltaInputs] = useState({
    basicSalary: '0',
    houseRent: '0',
    medicalAllowance: '0',
    transportAllowance: '0',
    otherAllowance: '0',
  });

  useEffect(() => {
    if (!grade) {
      setPreview(null);
      setError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    setMode('protect_higher');
    setSearch('');
    setFilterTab('all');

    apiFetch(`/api/salary-grades/${grade.id}/sync-preview`)
      .then(async (res) => {
        const data = (await res.json()) as GradeSyncPreviewResponse & {error?: string};
        if (cancelled) return;
        if (!res.ok) {
          setError(
            data.error ||
              (isEn ? 'Could not load grade sync preview.' : 'গ্রেড সিঙ্ক প্রিভিউ লোড করা যায়নি।')
          );
          setLoading(false);
          return;
        }
        setPreview(data);
        setDeltaInputs({
          basicSalary: String(data.gradeDelta.basicSalary),
          houseRent: String(data.gradeDelta.houseRent),
          medicalAllowance: String(data.gradeDelta.medicalAllowance),
          transportAllowance: String(data.gradeDelta.transportAllowance),
          otherAllowance: String(data.gradeDelta.otherAllowance),
        });
        // Default selection for 'protect_higher': only employees below/equal to grade whose structure differs
        const initialIds = new Set<string>();
        for (const emp of data.employees) {
          if (!emp.isAboveGrade && !emp.isExactGradeMatch) {
            initialIds.add(emp.employeeId);
          }
        }
        setSelectedIds(initialIds);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(
          isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [grade?.id, isEn]);

  const parsedDelta: SalaryBreakdownValues = useMemo(
    () => ({
      basicSalary: round2(Number(deltaInputs.basicSalary) || 0),
      houseRent: round2(Number(deltaInputs.houseRent) || 0),
      medicalAllowance: round2(Number(deltaInputs.medicalAllowance) || 0),
      transportAllowance: round2(Number(deltaInputs.transportAllowance) || 0),
      otherAllowance: round2(Number(deltaInputs.otherAllowance) || 0),
    }),
    [deltaInputs]
  );

  const deltaGrossTotal = useMemo(() => sumComponents(parsedDelta), [parsedDelta]);

  const selectEligibleForMode = (nextMode: GradeSyncMode, data: GradeSyncPreviewResponse | null) => {
    if (!data) return;
    const nextSet = new Set<string>();
    for (const emp of data.employees) {
      if (nextMode === 'protect_higher') {
        if (!emp.isAboveGrade && !emp.isExactGradeMatch) {
          nextSet.add(emp.employeeId);
        }
      } else if (nextMode === 'apply_delta') {
        nextSet.add(emp.employeeId);
      } else {
        if (!emp.isExactGradeMatch) {
          nextSet.add(emp.employeeId);
        }
      }
    }
    setSelectedIds(nextSet);
  };

  const handleModeChange = (nextMode: GradeSyncMode) => {
    setMode(nextMode);
    setError('');
    selectEligibleForMode(nextMode, preview);
  };

  const activeGrade = preview?.grade || grade;

  const computedRows = useMemo(() => {
    if (!preview || !activeGrade) return [];
    const targetGradeComponents: SalaryBreakdownValues = {
      basicSalary: activeGrade.basicSalary,
      houseRent: activeGrade.houseRent,
      medicalAllowance: activeGrade.medicalAllowance,
      transportAllowance: activeGrade.transportAllowance,
      otherAllowance: activeGrade.otherAllowance,
    };
    const gradeGross = calculateGrossSalary(activeGrade);

    return preview.employees.map((emp: GradeSyncPreviewEmployee) => {
      const nextComponents: SalaryBreakdownValues =
        mode === 'apply_delta'
          ? {
              basicSalary: Math.max(0, round2(emp.current.basicSalary + parsedDelta.basicSalary)),
              houseRent: Math.max(0, round2(emp.current.houseRent + parsedDelta.houseRent)),
              medicalAllowance: Math.max(0, round2(emp.current.medicalAllowance + parsedDelta.medicalAllowance)),
              transportAllowance: Math.max(
                0,
                round2(emp.current.transportAllowance + parsedDelta.transportAllowance)
              ),
              otherAllowance: Math.max(0, round2(emp.current.otherAllowance + parsedDelta.otherAllowance)),
            }
          : targetGradeComponents;

      const proposedGross = mode === 'apply_delta' ? sumComponents(nextComponents) : gradeGross;
      const changeAmount = round2(proposedGross - emp.currentGross);
      const alreadyMatchesTarget = componentsMatch(emp.current, nextComponents);
      const isSelected = selectedIds.has(emp.employeeId);
      const effectiveChange = isSelected && !alreadyMatchesTarget;
      const effectiveDiff = effectiveChange ? changeAmount : 0;

      return {
        ...emp,
        nextComponents,
        proposedGross,
        changeAmount,
        alreadyMatchesTarget,
        isSelected,
        effectiveChange,
        effectiveDiff,
      };
    });
  }, [preview, activeGrade, mode, parsedDelta, selectedIds]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedRows.filter((row) => {
      if (filterTab === 'will_update' && !row.effectiveChange) return false;
      if (filterTab === 'protected' && !(row.isAboveGrade && !row.isSelected)) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.employeeId.toLowerCase().includes(q) ||
        row.department.toLowerCase().includes(q) ||
        row.designation.toLowerCase().includes(q)
      );
    });
  }, [computedRows, filterTab, search]);

  const summary = useMemo(() => {
    let updateCount = 0;
    let protectedHigherCount = 0;
    let skippedCount = 0;
    let decreaseCount = 0;
    let netMonthlyDiff = 0;
    let scheduledConflictCount = 0;

    for (const row of computedRows) {
      if (row.effectiveChange) {
        updateCount += 1;
        netMonthlyDiff = round2(netMonthlyDiff + row.changeAmount);
        if (row.changeAmount < -0.01) decreaseCount += 1;
        if (row.hasScheduledIncrement) scheduledConflictCount += 1;
      } else {
        skippedCount += 1;
        if (row.isAboveGrade && !row.isSelected) protectedHigherCount += 1;
      }
    }

    return {
      total: computedRows.length,
      updateCount,
      protectedHigherCount,
      skippedCount,
      decreaseCount,
      netMonthlyDiff,
      scheduledConflictCount,
    };
  }, [computedRows]);

  if (!grade) return null;

  const toggleEmployee = (employeeId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  };

  const handleConfirmSync = async () => {
    if (mode === 'apply_delta' && Math.abs(deltaGrossTotal) < 0.01 &&
      Math.abs(parsedDelta.basicSalary) < 0.01 &&
      Math.abs(parsedDelta.houseRent) < 0.01 &&
      Math.abs(parsedDelta.medicalAllowance) < 0.01 &&
      Math.abs(parsedDelta.transportAllowance) < 0.01 &&
      Math.abs(parsedDelta.otherAllowance) < 0.01
    ) {
      setError(
        isEn
          ? 'Enter a non-zero raise amount in the Delta fields or switch to another sync mode.'
          : 'পার্থক্য (Delta) ঘরে বাড়তি টাকার পরিমাণ লিখুন অথবা অন্য সিঙ্ক মোড নির্বাচন করুন।'
      );
      return;
    }

    const idsToSync = computedRows.filter((r) => r.isSelected).map((r) => r.employeeId);
    if (idsToSync.length === 0) {
      setError(
        isEn
          ? 'No employees are selected to update. Select at least one employee or cancel.'
          : 'আপডেটের জন্য কোনো কর্মী নির্বাচিত নেই। অন্তত একজন কর্মী নির্বাচন করুন অথবা বাতিল করুন।'
      );
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch(`/api/salary-grades/${grade.id}/sync-employees`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          mode,
          employeeIds: idsToSync,
          customDelta: mode === 'apply_delta' ? parsedDelta : undefined,
        }),
      });
      const data = (await res.json()) as {
        updatedCount?: number;
        skippedCount?: number;
        mode?: GradeSyncMode;
        error?: string;
      };
      if (!res.ok) {
        setError(
          data.error ||
            (isEn ? 'Could not sync salaries for linked employees.' : 'যুক্ত কর্মীদের বেতন আপডেট করা যায়নি।')
        );
        return;
      }
      await onSynced({
        updatedCount: data.updatedCount ?? 0,
        skippedCount: data.skippedCount ?? 0,
        mode: data.mode ?? mode,
        gradeName: grade.gradeName,
      });
    } catch {
      setError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const catLabel = isEn
    ? STAFF_CATEGORY_LABELS[grade.category].en
    : STAFF_CATEGORY_LABELS[grade.category].bn;
  const gradeGrossDisplay = formatBDT(calculateGrossSalary(activeGrade || grade), settings.currency);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="grade-sync-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h3 id="grade-sync-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              {isEn ? 'Sync Grade Salaries — Preview & Mode' : 'গ্রেড বেতন সিঙ্ক — প্রিভিউ ও মোড নির্বাচন'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              <span className="font-semibold text-slate-800">{grade.gradeName}</span>
              <span aria-hidden="true"> · </span>
              <span>{catLabel}</span>
              <span aria-hidden="true"> · </span>
              <span>
                {isEn ? 'Grade Gross:' : 'গ্রেডের মোট বেতন:'}{' '}
                <strong className="font-mono tabular-nums text-teal-700">{gradeGrossDisplay}</strong>
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Mode Selector */}
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">
              {isEn ? 'Select How Incremented / Higher-Paid Staff Are Handled' : 'ইনক্রিমেন্টপ্রাপ্ত / বেশি বেতন পাওয়া কর্মীদের ক্ষেত্রে নিয়ম নির্বাচন করুন'}
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {/* Mode 1: Protect Higher */}
              <button
                type="button"
                onClick={() => handleModeChange('protect_higher')}
                className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                  mode === 'protect_higher'
                    ? 'border-teal-600 bg-teal-50/40 ring-1 ring-teal-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <ShieldCheck className={`h-4 w-4 ${mode === 'protect_higher' ? 'text-teal-700' : 'text-slate-400'}`} />
                    {isEn ? 'Protect Higher Salaries' : 'সুরক্ষিত আপডেট (প্রস্তাবিত)'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {isEn
                    ? 'Updates staff earning below grade. Automatically skips anyone earning above grade.'
                    : 'গ্রেডের চেয়ে কম বেতন পাওয়া কর্মীদের বেতন বাড়াবে; ইনক্রিমেন্ট/বেশি বেতনধারীরা নিরাপদ থাকবে।'}
                </p>
              </button>

              {/* Mode 2: Apply Delta */}
              <button
                type="button"
                onClick={() => handleModeChange('apply_delta')}
                className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                  mode === 'apply_delta'
                    ? 'border-teal-600 bg-teal-50/40 ring-1 ring-teal-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <TrendingUp className={`h-4 w-4 ${mode === 'apply_delta' ? 'text-teal-700' : 'text-slate-400'}`} />
                    {isEn ? 'Add Grade Raise Delta' : 'গ্রেডের বাড়তি অংশ যোগ'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {isEn
                    ? 'Adds the grade increase amount on top of each staff salary, preserving prior increments.'
                    : 'সবার বর্তমান বেতনের সাথে কেবল গ্রেডের বাড়তি অংশটুকু যোগ হবে—পূর্বের ইনক্রিমেন্ট অক্ষুণ্ণ থাকবে।'}
                </p>
              </button>

              {/* Mode 3: Overwrite All */}
              <button
                type="button"
                onClick={() => handleModeChange('overwrite_all')}
                className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                  mode === 'overwrite_all'
                    ? 'border-rose-600 bg-rose-50/40 ring-1 ring-rose-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <RefreshCw className={`h-4 w-4 ${mode === 'overwrite_all' ? 'text-rose-700' : 'text-slate-400'}`} />
                    {isEn ? 'Reset All to Exact Grade' : 'সবার বেতন গ্রেডের সমান করুন'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {isEn
                    ? 'Overwrites all assigned profiles to match the grade exactly (may reduce higher salaries).'
                    : 'যুক্ত সবার বেতন গ্রেডের ঠিক সমান হবে (গ্রেডের চেয়ে বেশি বেতন থাকলে কমে যেতে পারে)।'}
                </p>
              </button>
            </div>
          </div>

          {/* Delta Editor when Apply Delta mode is active */}
          {mode === 'apply_delta' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  {isEn
                    ? 'Component-wise Raise Amount (Added to Existing Salaries)'
                    : 'গ্রেডের বাড়তি পার্থক্য (প্রতিটি কর্মীর বর্তমান বেতনের সাথে যোগ হবে)'}
                </div>
                <div className="text-xs text-slate-600">
                  {isEn ? 'Total Raise:' : 'মোট বাড়তি:'}{' '}
                  <span className="font-mono tabular-nums font-bold text-teal-700">
                    {deltaGrossTotal >= 0 ? '+' : ''}
                    {formatBDT(deltaGrossTotal, settings.currency)}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    {isEn ? `Basic (${currSym})` : `মূল বেতন (${currSym})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={deltaInputs.basicSalary}
                    onChange={(e) => setDeltaInputs({...deltaInputs, basicSalary: e.target.value})}
                    className="font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    {isEn ? `House (${currSym})` : `বাড়িভাড়া (${currSym})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={deltaInputs.houseRent}
                    onChange={(e) => setDeltaInputs({...deltaInputs, houseRent: e.target.value})}
                    className="font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    {isEn ? `Medical (${currSym})` : `চিকিৎসা (${currSym})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={deltaInputs.medicalAllowance}
                    onChange={(e) => setDeltaInputs({...deltaInputs, medicalAllowance: e.target.value})}
                    className="font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    {isEn ? `Transport (${currSym})` : `যাতায়াত (${currSym})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={deltaInputs.transportAllowance}
                    onChange={(e) => setDeltaInputs({...deltaInputs, transportAllowance: e.target.value})}
                    className="font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-medium text-slate-600">
                    {isEn ? `Other (${currSym})` : `অন্যান্য (${currSym})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={deltaInputs.otherAllowance}
                    onChange={(e) => setDeltaInputs({...deltaInputs, otherAllowance: e.target.value})}
                    className="font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Warnings */}
          {summary.decreaseCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>
                {isEn
                  ? `Caution: ${summary.decreaseCount} selected employee(s) currently earn more than the grade and will receive a salary reduction under this selection.`
                  : `সতর্কতা: নির্বাচিত কর্মীদের মধ্যে ${summary.decreaseCount} জনের বর্তমান বেতন গ্রেডের চেয়ে বেশি—এই মোডে তাদের বেতন কমে যাবে।`}
              </span>
            </div>
          )}

          {summary.scheduledConflictCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                {isEn
                  ? `Note: ${summary.scheduledConflictCount} selected employee(s) have a future scheduled increment queued.`
                  : `দ্রষ্টব্য: নির্বাচিত ${summary.scheduledConflictCount} জন কর্মীর ভবিষ্যৎ তারিখের শিডিউলড ইনক্রিমেন্ট অপেক্ষমাণ রয়েছে।`}
              </span>
            </div>
          )}

          {/* Impact Summary Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Assigned Staff' : 'মোট যুক্ত কর্মী'}
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                {summary.total}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Will Be Updated' : 'আপডেট হবে'}
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-teal-700">
                {summary.updateCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Protected / Skipped' : 'সুরক্ষিত / অপরিবর্তিত'}
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-amber-700">
                {summary.skippedCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Monthly Net Impact' : 'মাসিক নেট পরিবর্তন'}
              </div>
              <div
                className={`font-mono tabular-nums text-sm font-bold ${
                  summary.netMonthlyDiff > 0.01
                    ? 'text-emerald-700'
                    : summary.netMonthlyDiff < -0.01
                      ? 'text-rose-700'
                      : 'text-slate-700'
                }`}
              >
                {summary.netMonthlyDiff > 0.01 ? '+' : ''}
                {formatBDT(summary.netMonthlyDiff, settings.currency)}
              </div>
            </div>
          </div>

          {/* Search, Filter & Quick Select Toolbar */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[180px] sm:max-w-[230px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isEn ? 'Search employee...' : 'নাম বা আইডি খুঁজুন...'}
                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div
                role="tablist"
                className="inline-flex w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
              >
                {(
                  [
                    {id: 'all', label: isEn ? `All (${summary.total})` : `সব (${summary.total})`},
                    {id: 'will_update', label: isEn ? `Updating (${summary.updateCount})` : `আপডেট (${summary.updateCount})`},
                    {id: 'protected', label: isEn ? `Protected (${summary.protectedHigherCount})` : `সুরক্ষিত (${summary.protectedHigherCount})`},
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filterTab === tab.id}
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      filterTab === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 text-[11px]">
              <button
                type="button"
                onClick={() => selectEligibleForMode(mode, preview)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {isEn ? 'Auto-Select' : 'স্বয়ংক্রিয় নির্বাচন'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(new Set((preview?.employees || []).map((e) => e.employeeId)))
                }
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {isEn ? 'Select All' : 'সব'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                {isEn ? 'Clear' : 'খালি'}
              </button>
            </div>
          </div>

          {/* Preview Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            {loading ? (
              <div className="p-6 space-y-2.5">
                <div className="h-9 w-full animate-pulse rounded bg-slate-100" />
                <div className="h-9 w-full animate-pulse rounded bg-slate-100" />
                <div className="h-9 w-full animate-pulse rounded bg-slate-100" />
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                {preview?.employees.length === 0
                  ? isEn
                    ? 'No employees are currently assigned to this grade.'
                    : 'এই গ্রেডে কোনো কর্মী যুক্ত নেই।'
                  : isEn
                    ? 'No employees match the current filter.'
                    : 'বর্তমান ফিল্টারে কোনো কর্মী পাওয়া যায়নি।'}
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 w-9 text-center">✓</th>
                    <th className="px-3 py-2.5">{isEn ? 'Employee' : 'কর্মী'}</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      {isEn ? 'Current Gross' : 'বর্তমান বেতন'}
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      {isEn ? 'New Gross' : 'নতুন বেতন'}
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      {isEn ? 'Difference' : 'পার্থক্য'}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">{isEn ? 'Action / Status' : 'অবস্থা'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRows.map((row) => {
                    let statusText = '';
                    let statusTone = 'text-slate-600';
                    if (row.alreadyMatchesTarget) {
                      statusText = isEn ? 'Already matches' : 'আগেই মিল আছে';
                      statusTone = 'text-slate-500';
                    } else if (row.isSelected) {
                      if (row.changeAmount > 0.01) {
                        statusText = isEn ? 'Will increase' : 'বেতন বাড়বে';
                        statusTone = 'text-emerald-700 font-semibold';
                      } else if (row.changeAmount < -0.01) {
                        statusText = isEn ? 'Will decrease!' : 'বেতন কমবে!';
                        statusTone = 'text-rose-700 font-bold';
                      } else {
                        statusText = isEn ? 'Restructure components' : 'উপাদান সমন্বয়';
                        statusTone = 'text-teal-700 font-semibold';
                      }
                    } else if (row.isAboveGrade) {
                      statusText = isEn ? 'Protected · Above grade' : 'সুরক্ষিত · গ্রেডের বেশি';
                      statusTone = 'text-amber-700 font-semibold';
                    } else {
                      statusText = isEn ? 'Excluded manually' : 'বাদ দেওয়া হয়েছে';
                      statusTone = 'text-slate-500';
                    }

                    return (
                      <tr
                        key={row.employeeId}
                        className={`transition-colors ${
                          row.effectiveChange ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/40 hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={row.isSelected}
                            onChange={() => toggleEmployee(row.employeeId)}
                            aria-label={`${row.employeeId} ${row.name}`}
                            className="h-4 w-4 rounded border-slate-300 accent-teal-700 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{row.name}</div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">{row.employeeId}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{row.department}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{row.designation}</span>
                            {row.hasAppliedIncrement && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-medium text-amber-700">
                                  {isEn
                                    ? `Incremented (${row.lastIncrementDate})`
                                    : `ইনক্রিমেন্ট (${row.lastIncrementDate})`}
                                </span>
                              </>
                            )}
                            {row.hasScheduledIncrement && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-medium text-teal-700">
                                  {isEn
                                    ? `Scheduled ${row.nextScheduledDate}`
                                    : `আসন্ন ${row.nextScheduledDate}`}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatBDT(row.currentGross, settings.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {row.isSelected && !row.alreadyMatchesTarget
                            ? formatBDT(row.proposedGross, settings.currency)
                            : formatBDT(row.currentGross, settings.currency)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            !row.effectiveChange
                              ? 'text-slate-400'
                              : row.changeAmount > 0.01
                                ? 'text-emerald-700'
                                : row.changeAmount < -0.01
                                  ? 'text-rose-700'
                                  : 'text-slate-600'
                          }`}
                        >
                          {!row.effectiveChange
                            ? '—'
                            : `${row.changeAmount > 0.01 ? '+' : ''}${formatBDT(row.changeAmount, settings.currency)}`}
                        </td>
                        <td className={`px-3 py-2.5 text-[11px] whitespace-nowrap ${statusTone}`}>
                          {statusText}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
            <span>
              {isEn
                ? `${summary.updateCount} profile(s) will update; ${summary.protectedHigherCount} higher-paid profile(s) remain protected.`
                : `${summary.updateCount} জনের বেতন আপডেট হবে এবং ${summary.protectedHigherCount} জন বেশি বেতনধারী সুরক্ষিত থাকবে।`}
            </span>
          </div>
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {isEn ? 'Cancel' : 'বাতিল'}
            </button>
            <button
              type="button"
              disabled={loading || submitting || summary.updateCount === 0}
              onClick={handleConfirmSync}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap ${
                summary.decreaseCount > 0 ? 'bg-rose-700 hover:bg-rose-800' : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <RefreshCw className={`h-4 w-4 ${submitting ? 'animate-spin' : ''}`} />
              {submitting
                ? isEn
                  ? 'Applying...'
                  : 'আপডেট হচ্ছে...'
                : isEn
                  ? `Apply Sync (${summary.updateCount})`
                  : `সিঙ্ক প্রয়োগ করুন (${summary.updateCount} জন)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
