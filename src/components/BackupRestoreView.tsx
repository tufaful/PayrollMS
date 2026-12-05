import {
  AlertTriangle,
  Database,
  Download,
  Info,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {apiFetch} from '../utils/authClient';
import type {AppSettings, AuditLog} from '../shared/payrollEngine';
import ConfirmDialog from './ConfirmDialog';

interface BackupRestoreViewProps {
  settings: AppSettings;
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

interface ResetCategoriesState {
  attendance: boolean;
  adjustments: boolean;
  employees: boolean;
  orgStructure: boolean;
  settings: boolean;
  auditAndLocks: boolean;
}

interface ResetSummaryResponse {
  counts: {
    employees: number;
    attendance: number;
    rosterEntries: number;
    adjustments: number;
    departments: number;
    designations: number;
    shifts: number;
    salaryGrades: number;
    monthConfigs: number;
    lockedMonths: number;
    auditLogs: number;
  };
  availableMonths: Array<{
    monthKey: string;
    isLocked: boolean;
    attendanceCount: number;
    adjustmentCount: number;
  }>;
}

const INITIAL_RESET_CATEGORIES: ResetCategoriesState = {
  attendance: false,
  adjustments: false,
  employees: false,
  orgStructure: false,
  settings: false,
  auditAndLocks: false,
};

function triggerJsonDownload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function BackupRestoreView({
  settings,
  auditLogs,
  onRefresh,
}: BackupRestoreViewProps) {
  const isEn = settings.language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingPayload, setPendingPayload] = useState<unknown>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Custom Data Reset state
  const [resetSummary, setResetSummary] = useState<ResetSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [selectedCats, setSelectedCats] = useState<ResetCategoriesState>(INITIAL_RESET_CATEGORIES);
  const [scopeMonthKey, setScopeMonthKey] = useState<string>('ALL');
  const [customConfirmOpen, setCustomConfirmOpen] = useState(false);
  const [customResetting, setCustomResetting] = useState(false);

  const loadResetSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const res = await apiFetch('/api/system/reset-summary');
      if (res.ok) {
        const data = (await res.json()) as ResetSummaryResponse;
        setResetSummary(data);
      }
    } catch {
      // Non-blocking: counts remain hidden if offline
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadResetSummary();
  }, [loadResetSummary]);

  const hasGlobalCategory =
    selectedCats.employees || selectedCats.orgStructure || selectedCats.settings;

  // Enforce employee cascade in UI state
  const effectiveCats: ResetCategoriesState = useMemo(
    () => ({
      ...selectedCats,
      attendance: selectedCats.attendance || selectedCats.employees,
      adjustments: selectedCats.adjustments || selectedCats.employees,
    }),
    [selectedCats]
  );

  const effectiveMonthKey = !hasGlobalCategory && scopeMonthKey !== 'ALL' ? scopeMonthKey : null;

  const selectedCount = useMemo(
    () => Object.values(effectiveCats).filter(Boolean).length,
    [effectiveCats]
  );

  const selectedMonthStats = useMemo(() => {
    if (!effectiveMonthKey || !resetSummary) return null;
    return resetSummary.availableMonths.find((m) => m.monthKey === effectiveMonthKey) || null;
  }, [effectiveMonthKey, resetSummary]);

  const toggleCategory = (key: keyof ResetCategoriesState) => {
    setSelectedCats((prev) => {
      const next = {...prev, [key]: !prev[key]};
      if (key === 'employees' && next.employees) {
        next.attendance = true;
        next.adjustments = true;
      }
      return next;
    });
  };

  const handleConfirmFactoryReset = async () => {
    setResetting(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await apiFetch('/api/system/reset-all', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
      });
      const data = (await res.json()) as {error?: string; message?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn ? 'Failed to restore sample factory defaults.' : 'স্যাম্পল ডাটা রিস্টোর করতে ব্যর্থ হয়েছে।')
        );
        setResetConfirmOpen(false);
        return;
      }
      setResetConfirmOpen(false);
      setMessage(
        data.message ||
          (isEn
            ? 'All application data has been restored to default sample state!'
            : 'অ্যাপ্লিকেশনের সকল ডাটা সফলভাবে ডিফল্ট স্যাম্পল অবস্থায় আনা হয়েছে!')
      );
      await Promise.all([onRefresh(), loadResetSummary()]);
    } catch {
      setErrorMsg(
        isEn
          ? 'Server error occurred while resetting data.'
          : 'সার্ভারে ডাটা রিসেট করতে সমস্যা হয়েছে।'
      );
      setResetConfirmOpen(false);
    } finally {
      setResetting(false);
    }
  };

  const handleExecuteCustomReset = async () => {
    if (selectedCount === 0) return;
    setCustomResetting(true);
    setErrorMsg('');
    setMessage('');

    try {
      // 1. Auto-download full JSON backup before deleting anything
      const backupRes = await apiFetch('/api/backup');
      if (!backupRes.ok) {
        setErrorMsg(
          isEn
            ? 'Could not download automatic pre-reset backup. Reset was cancelled safely with no data lost.'
            : 'রিসেটের আগে স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড করা যায়নি। নিরাপত্তার জন্য রিসেট বাতিল করা হয়েছে।'
        );
        setCustomConfirmOpen(false);
        return;
      }
      const backupData = await backupRes.json();
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
      triggerJsonDownload(backupData, `corporate_payroll_pre_reset_backup_${stamp}.json`);

      // Allow browser download stream to initiate cleanly
      await new Promise((resolve) => setTimeout(resolve, 150));

      // 2. Execute selective zero-record reset
      const resetRes = await apiFetch('/api/system/custom-reset', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          categories: effectiveCats,
          monthKey: effectiveMonthKey,
        }),
      });
      const resetData = (await resetRes.json()) as {
        error?: string;
        message?: string;
        summary?: ResetSummaryResponse;
      };
      if (!resetRes.ok) {
        setErrorMsg(
          resetData.error ||
            (isEn ? 'Failed to perform custom data reset.' : 'কাস্টম ডাটা রিসেট ব্যর্থ হয়েছে।')
        );
        setCustomConfirmOpen(false);
        return;
      }

      setCustomConfirmOpen(false);
      setSelectedCats(INITIAL_RESET_CATEGORIES);
      setScopeMonthKey('ALL');
      if (resetData.summary) {
        setResetSummary(resetData.summary);
      }
      setMessage(
        isEn
          ? 'Pre-reset JSON backup downloaded and selected categories wiped to zero records!'
          : 'রিসেট-পূর্ববর্তী JSON ব্যাকআপ ডাউনলোড হয়েছে এবং নির্বাচিত ডাটা সফলভাবে শূন্যে রিসেট হয়েছে!'
      );
      await Promise.all([onRefresh(), loadResetSummary()]);
    } catch {
      setErrorMsg(
        isEn
          ? 'Server connection error during custom reset.'
          : 'কাস্টম রিসেট করার সময় সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
      );
      setCustomConfirmOpen(false);
    } finally {
      setCustomResetting(false);
    }
  };

  const handleDownloadBackup = async () => {
    setErrorMsg('');
    setMessage('');
    try {
      const res = await apiFetch('/api/backup');
      if (!res.ok) {
        setErrorMsg(isEn ? 'Could not download backup.' : 'ব্যাকআপ ডাউনলোড করা যায়নি।');
        return;
      }
      const data = await res.json();
      triggerJsonDownload(
        data,
        `corporate_payroll_backup_${new Date().toISOString().slice(0, 10)}.json`
      );
      setMessage(
        isEn
          ? 'Full database backup file (.json) downloaded successfully.'
          : 'সম্পূর্ণ ডাটাবেস ব্যাকআপ ফাইল (.json) ডাউনলোড করা হয়েছে।'
      );
    } catch {
      setErrorMsg(isEn ? 'Failed to generate backup file.' : 'ব্যাকআপ তৈরিতে সমস্যা হয়েছে।');
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setMessage('');
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed?.data || !Array.isArray(parsed.data.employees)) {
          setErrorMsg(
            isEn
              ? 'Invalid backup file! Please select a valid Corporate Payroll JSON backup file.'
              : 'অবৈধ ব্যাকআপ ফাইল! সঠিক Garments Payroll JSON ব্যাকআপ নির্বাচন করুন।'
          );
          return;
        }
        setPendingPayload(parsed);
        setConfirmOpen(true);
      } catch {
        setErrorMsg(
          isEn
            ? 'Could not parse JSON file. Please verify the file format.'
            : 'JSON ফাইল পড়া যায়নি। ফাইলটি সঠিক কিনা যাচাই করুন।'
        );
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload) return;
    setRestoring(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/restore', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(pendingPayload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Data restore failed.' : 'ডাটা রিস্টোর ব্যর্থ হয়েছে।'));
        setConfirmOpen(false);
        return;
      }
      setConfirmOpen(false);
      setPendingPayload(null);
      setMessage(
        isEn
          ? 'All employee, attendance, overtime, and payroll data restored successfully!'
          : 'ব্যাকআপ থেকে সকল শ্রমিক, হাজিরা, ওভারটাইম ও বেতন ডাটা সফলভাবে রিস্টোর হয়েছে!'
      );
      await Promise.all([onRefresh(), loadResetSummary()]);
    } catch {
      setErrorMsg(
        isEn ? 'Server error occurred during restore.' : 'রিস্টোর করার সময় সার্ভার ত্রুটি হয়েছে।'
      );
      setConfirmOpen(false);
    } finally {
      setRestoring(false);
    }
  };

  const counts = resetSummary?.counts;

  const categoryItems: Array<{
    key: keyof ResetCategoriesState;
    title: string;
    description: string;
    countLabel: string;
    lockedByEmployees?: boolean;
  }> = [
    {
      key: 'attendance',
      title: isEn ? 'Attendance Logs & Shift Rosters' : 'দৈনিক হাজিরা ও শিফট রোস্টার',
      description: isEn
        ? 'Clears daily check-in/out logs, OT hours, late minutes, and shift roster assignments.'
        : 'দৈনিক ইন/আউট, OT ঘণ্টা, বিলম্ব এবং মাসিক শিফট রোস্টার এন্ট্রি শূন্য করে।',
      countLabel: summaryLoading
        ? '...'
        : selectedMonthStats
          ? isEn
            ? `${selectedMonthStats.attendanceCount} attendance rows in ${effectiveMonthKey}`
            : `${effectiveMonthKey} মাসে ${selectedMonthStats.attendanceCount}টি হাজিরা`
          : isEn
            ? `${counts?.attendance ?? 0} attendance · ${counts?.rosterEntries ?? 0} roster entries`
            : `${counts?.attendance ?? 0}টি হাজিরা · ${counts?.rosterEntries ?? 0}টি রোস্টার`,
      lockedByEmployees: effectiveCats.employees,
    },
    {
      key: 'adjustments',
      title: isEn ? 'OT, Bonus & Deduction Adjustments' : 'OT, বোনাস ও কর্তন সমন্বয়',
      description: isEn
        ? 'Clears extra OT hours, festival/attendance/production bonuses, night allowance, and deductions.'
        : 'অতিরিক্ত OT, উৎসব/হাজিরা/প্রোডাকশন বোনাস, নাইট ভাতা এবং অন্যান্য কর্তন মুছে ফেলে।',
      countLabel: summaryLoading
        ? '...'
        : selectedMonthStats
          ? isEn
            ? `${selectedMonthStats.adjustmentCount} records in ${effectiveMonthKey}`
            : `${effectiveMonthKey} মাসে ${selectedMonthStats.adjustmentCount}টি রেকর্ড`
          : isEn
            ? `${counts?.adjustments ?? 0} adjustment records`
            : `${counts?.adjustments ?? 0}টি সমন্বয় রেকর্ড`,
      lockedByEmployees: effectiveCats.employees,
    },
    {
      key: 'employees',
      title: isEn ? 'Employee Profiles & Records' : 'কর্মীদের প্রোফাইল ও সম্পূর্ণ তালিকা',
      description: isEn
        ? 'Removes all workers, staff & officers (automatically clears linked attendance & adjustments).'
        : 'সকল কর্মী, স্টাফ ও অফিসার প্রোফাইল মুছে ফেলে (হাজিরা ও সমন্বয়সহ)।',
      countLabel: summaryLoading
        ? '...'
        : isEn
          ? `${counts?.employees ?? 0} employees`
          : `${counts?.employees ?? 0} জন কর্মী`,
    },
    {
      key: 'orgStructure',
      title: isEn
        ? 'Departments, Designations, Shifts & Grades'
        : 'ডিপার্টমেন্ট, পদবি, শিফট ও বেতন গ্রেড',
      description: isEn
        ? 'Wipes all organization setup lists to zero records; detaches shift/grade links on kept employees.'
        : 'সংগঠনের সকল তালিকা শূন্য করে দেয়; কর্মী থাকলে তাদের শিফট/গ্রেড সংযোগ মুক্ত করে।',
      countLabel: summaryLoading
        ? '...'
        : isEn
          ? `${counts?.departments ?? 0} depts · ${counts?.designations ?? 0} roles · ${counts?.shifts ?? 0} shifts · ${counts?.salaryGrades ?? 0} grades`
          : `${counts?.departments ?? 0} ডিপার্টমেন্ট · ${counts?.designations ?? 0} পদবি · ${counts?.shifts ?? 0} শিফট · ${counts?.salaryGrades ?? 0} গ্রেড`,
    },
    {
      key: 'settings',
      title: isEn ? 'Company Settings & Payroll Defaults' : 'প্রতিষ্ঠানের তথ্য ও ডিফল্ট পেরোল নিয়ম',
      description: isEn
        ? 'Clears address & logo and restores company name, currency, and payroll defaults to clean baseline.'
        : 'ঠিকানা ও লোগো মুছে প্রতিষ্ঠানের নাম, মুদ্রা ও ডিফল্ট পেরোল নিয়ম প্রাথমিক অবস্থায় আনে।',
      countLabel: `${settings.factoryName} · ${settings.currency}`,
    },
    {
      key: 'auditAndLocks',
      title: isEn ? 'Audit Logs & Month Lock Configs' : 'অডিট লগ ও মাসের লক/সেটিংস ইতিহাস',
      description: isEn
        ? 'Clears monthly payroll lock protection, integrity hashes, and recorded change history.'
        : 'মাসিক বেতন লক সুরক্ষা, ডাটা হ্যাশ এবং সকল পরিবর্তন লগ মুছে ফেলে।',
      countLabel: summaryLoading
        ? '...'
        : effectiveMonthKey
          ? isEn
            ? `Scoped to ${effectiveMonthKey}`
            : `শুধুমাত্র ${effectiveMonthKey} মাস`
          : isEn
            ? `${counts?.monthConfigs ?? 0} months (${counts?.lockedMonths ?? 0} locked) · ${counts?.auditLogs ?? 0} logs`
            : `${counts?.monthConfigs ?? 0} মাস (${counts?.lockedMonths ?? 0} লক) · ${counts?.auditLogs ?? 0} লগ`,
    },
  ];

  const selectedLabels = categoryItems
    .filter((item) => effectiveCats[item.key])
    .map((item) => item.title);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn ? 'Data Storage, Backup & Restore' : 'ডাটা সংরক্ষণ, ব্যাকআপ ও রিস্টোর'}
          </h2>
          <p className="text-sm text-slate-500">
            {isEn
              ? 'Your records remain safely stored in the server database across page refreshes and browser restarts.'
              : 'পেজ রিফ্রেশ বা ব্রাউজার বন্ধ করলেও আপনার সকল ডাটা সার্ভার ডাটাবেসে নিরাপদে সংরক্ষিত থাকে।'}
          </p>
        </div>

        {message && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {/* Backup Export */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Download className="h-5 w-5 text-teal-700" />
              {isEn ? 'Backup Data Export' : 'ব্যাকআপ ডাউনলোড'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Export all employee profiles, monthly attendance calendars, overtime, bonuses, deductions, and company settings into a single JSON file.'
                : 'সকল কর্মীর তথ্য, প্রতি মাসের হাজিরা ক্যালেন্ডার, ওভারটাইম, বোনাস, কর্তন, এবং প্রতিষ্ঠানের সেটিংস একটি JSON ফাইলে সংরক্ষণ করে রাখুন।'}
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              {isEn ? 'Download Full Backup (.json)' : 'সম্পূর্ণ ব্যাকআপ ডাউনলোড (.json)'}
            </button>
          </div>

          {/* Restore Import */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Upload className="h-5 w-5 text-slate-800" />
              {isEn ? 'Restore Data Import' : 'ব্যাকআপ রিস্টোর'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Upload a previously exported JSON backup file to restore records. Confirmation is requested before overwriting.'
                : 'পূর্বে সংরক্ষিত JSON ব্যাকআপ ফাইল আপলোড করে ডাটা পুনরুদ্ধার করুন। রিস্টোরের পূর্বে নিশ্চিতকরণ চাওয়া হবে।'}
            </p>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap">
              <Upload className="h-4 w-4" />
              {isEn ? 'Select Backup File (.json)' : 'ব্যাকআপ ফাইল নির্বাচন করুন (.json)'}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Restore Sample Demo State */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <RotateCcw className="h-5 w-5 text-slate-700" />
              {isEn ? 'Restore Sample Data' : 'স্যাম্পল ডাটা রিস্টোর'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Re-seed the database with default departments, salary grades, shifts, and sample employees for demonstration or testing.'
                : 'পরীক্ষা বা ডেমোর জন্য ডিফল্ট ডিপার্টমেন্ট, বেতন গ্রেড, শিফট এবং স্যাম্পল কর্মীসহ ডাটাবেস পুনরায় সেট করুন।'}
            </p>
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              {isEn ? 'Load Sample Defaults' : 'স্যাম্পল ডিফল্ট লোড করুন'}
            </button>
          </div>
        </div>
      </div>

      {/* Custom Data Reset Workbench */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-rose-600" />
              <h3 className="text-lg font-bold text-slate-900">
                {isEn ? 'Custom Data Reset' : 'কাস্টমাইজড ডাটা রিসেট'}
              </h3>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {isEn
                ? 'Choose the exact modules you want to wipe to zero records. A full JSON backup automatically downloads before any deletion.'
                : 'প্রয়োজন অনুযায়ী নির্দিষ্ট ডাটা বিভাগ বেছে নিয়ে শূন্যে রিসেট করুন। রিসেটের আগে স্বয়ংক্রিয়ভাবে পূর্ণ ব্যাকআপ ডাউনলোড হবে।'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setSelectedCats({
                  attendance: true,
                  adjustments: true,
                  employees: false,
                  orgStructure: false,
                  settings: false,
                  auditAndLocks: false,
                })
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {isEn ? 'Monthly Transactions Only' : 'শুধু মাসিক লেনদেন'}
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedCats({
                  attendance: true,
                  adjustments: true,
                  employees: true,
                  orgStructure: true,
                  settings: true,
                  auditAndLocks: true,
                })
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {isEn ? 'Select All' : 'সব নির্বাচন করুন'}
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => {
                setSelectedCats(INITIAL_RESET_CATEGORIES);
                setScopeMonthKey('ALL');
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              {isEn ? 'Clear Selection' : 'বাতিল করুন'}
            </button>
          </div>
        </div>

        {/* Optional Month Scope Selector */}
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-700">
            <span className="font-semibold text-slate-900">
              {isEn ? 'Reset Scope: ' : 'রিসেটের পরিসর: '}
            </span>
            {hasGlobalCategory ? (
              <span className="text-slate-600">
                {isEn
                  ? 'All Months (global master records selected)'
                  : 'সকল মাস (গ্লোবাল মাস্টার ডাটা নির্বাচিত থাকায়)'}
              </span>
            ) : (
              <span className="text-slate-600">
                {isEn
                  ? 'Wipe across all months or target one specific month.'
                  : 'সকল মাসের ডাটা মুছুন অথবা নির্দিষ্ট একটি মাস বেছে নিন।'}
              </span>
            )}
          </div>
          <select
            disabled={hasGlobalCategory}
            value={hasGlobalCategory ? 'ALL' : scopeMonthKey}
            onChange={(e) => setScopeMonthKey(e.target.value)}
            className="font-mono-num rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="ALL">
              {isEn ? 'All Months (Complete Wipe)' : 'সকল মাস (সম্পূর্ণ পরিষ্কার)'}
            </option>
            {(resetSummary?.availableMonths ?? []).map((m) => (
              <option key={m.monthKey} value={m.monthKey}>
                {m.monthKey} · {m.attendanceCount} {isEn ? 'att' : 'হাজিরা'} · {m.adjustmentCount}{' '}
                {isEn ? 'adj' : 'সমন্বয়'}
                {m.isLocked ? (isEn ? ' (Locked)' : ' (লক করা)') : ''}
              </option>
            ))}
          </select>
        </div>

        {/* 6 Selectable Category Checkboxes */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {categoryItems.map((item) => {
            const checked = effectiveCats[item.key];
            const disabled = Boolean(item.lockedByEmployees);
            return (
              <label
                key={item.key}
                className={`flex items-start gap-3 rounded-lg border p-4 transition-colors ${
                  disabled ? 'cursor-not-allowed' : 'cursor-pointer'
                } ${
                  checked
                    ? 'border-rose-300 bg-rose-50/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleCategory(item.key)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-60"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                    <span className="font-mono-num text-xs text-slate-500">{item.countLabel}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">{item.description}</p>
                  {disabled && (
                    <p className="text-[11px] font-medium text-rose-700">
                      {isEn
                        ? 'Included automatically because Employee Profiles are selected.'
                        : 'কর্মীদের প্রোফাইল নির্বাচিত থাকায় এটি স্বয়ংক্রিয়ভাবে যুক্ত হয়েছে।'}
                    </p>
                  )}
                </div>
              </label>
            );
          })}
        </div>

        {/* Auto-backup reassurance + Action Button */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-teal-800">
            <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700" />
            <span>
              {isEn
                ? 'Safety guarantee: Full JSON backup downloads automatically before clearing selected records.'
                : 'নিরাপত্তা নিশ্চয়তা: ডাটা মুছে ফেলার ঠিক আগে স্বয়ংক্রিয়ভাবে একটি JSON ব্যাকআপ ডাউনলোড হবে।'}
            </span>
          </div>

          <button
            type="button"
            disabled={selectedCount === 0 || customResetting}
            onClick={() => setCustomConfirmOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <AlertTriangle className="h-4 w-4" />
            <span className="font-mono-num">
              {isEn
                ? `Backup & Reset Selected (${selectedCount})`
                : `ব্যাকআপ নিয়ে রিসেট করুন (${selectedCount})`}
            </span>
          </button>
        </div>
      </div>

      {/* Database vs Local Storage Transparency Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Database className="h-5 w-5 text-teal-700" />
          {isEn
            ? 'Server Database Storage vs. Browser Local Storage'
            : 'ডাটাবেস সংরক্ষণ ও Local Storage-এর সীমাবদ্ধতা'}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs leading-relaxed text-slate-600">
          <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-teal-900">
              <ShieldCheck className="h-4 w-4" />
              {isEn
                ? 'Current System: Server-Side SQLite Database (payroll.db)'
                : 'বর্তমান সিস্টেম: সার্ভার-সাইড SQLite ডাটাবেস (payroll.db)'}
            </div>
            <p>
              {isEn
                ? 'This application uses a persistent server-side SQLite database so your records stay intact even after refreshing, clearing browser cache, or switching tabs.'
                : 'এই অ্যাপ্লিকেশনে স্থায়ী ডাটা সংরক্ষণের জন্য সার্ভার-সাইড SQLite ডাটাবেস ব্যবহার করা হয়েছে। ফলে পেজ রিফ্রেশ করলে, ব্রাউজার ক্যাশ মুছলে বা অন্য ব্রাউজার ট্যাব থেকে খুললেও ডাটা নষ্ট হয় না।'}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Info className="h-4 w-4 text-amber-600" />
              {isEn
                ? 'Why Browser-Only Local Storage Is Limited'
                : 'শুধু Browser Local Storage ব্যবহারের সীমাবদ্ধতা'}
            </div>
            <p>
              {isEn
                ? 'Browser-only Local Storage is wiped if site data is cleared, cannot be shared across devices, and is capped around 5 MB. We still recommend downloading regular JSON backups for archival safety.'
                : 'শুধু Local Storage ব্যবহার করলে ব্রাউজার ক্যাশ/ডাটা ক্লিয়ার করলে সব তথ্য মুছে যায়, এক কম্পিউটারের ডাটা অন্য ডিভাইসে পাওয়া যায় না এবং ৫ মেগাবাইট ধারণক্ষমতার সীমাবদ্ধতা থাকে। তাই নিয়মিত JSON ব্যাকআপ ডাউনলোড করে নিরাপদ স্থানে সংরক্ষণ করার পরামর্শ দেওয়া হচ্ছে।'}
            </p>
          </div>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h3 className="text-base font-bold text-slate-900 mb-3">
          {isEn
            ? 'Recent System & Audit Logs'
            : 'সাম্প্রতিক সিস্টেম ও নিরীক্ষা লগ (Audit Logs)'}
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">
            {isEn ? 'No audit logs recorded yet.' : 'এখনো কোনো লগ নেই।'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <tr>
                  <th className="px-3 py-2.5">{isEn ? 'Month' : 'মাস'}</th>
                  <th className="px-3 py-2.5">{isEn ? 'Action' : 'কার্যক্রম'}</th>
                  <th className="px-3 py-2.5">{isEn ? 'Details' : 'বিস্তারিত'}</th>
                  <th className="px-3 py-2.5 text-right">{isEn ? 'Timestamp' : 'সময়'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="font-mono-num px-3 py-2 font-medium">{log.monthKey}</td>
                    <td className="font-mono-num px-3 py-2 text-slate-600">{log.action}</td>
                    <td className="px-3 py-2 text-slate-800">{log.details}</td>
                    <td className="font-mono-num px-3 py-2 text-right text-slate-400">
                      {new Date(log.createdAt).toLocaleString('en-GB')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        language={settings.language}
        title={isEn ? 'Restore Data from Backup?' : 'ব্যাকআপ থেকে ডাটা রিস্টোর করবেন?'}
        message={
          isEn
            ? 'Warning: Restoring from a backup file will replace all current database records. Are you sure you want to proceed?'
            : 'সতর্কতা: ব্যাকআপ ফাইল রিস্টোর করলে বর্তমান ডাটাবেসের তথ্য প্রতিস্থাপিত হবে। আপনি কি নিশ্চিতভাবে রিস্টোর করতে চান?'
        }
        confirmLabel={isEn ? 'Yes, Restore Data' : 'হ্যাঁ, রিস্টোর করুন'}
        danger={false}
        loading={restoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => {
          setConfirmOpen(false);
          setPendingPayload(null);
        }}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        language={settings.language}
        title={isEn ? 'Load Sample Factory Defaults?' : 'স্যাম্পল ডিফল্ট ডাটা লোড করবেন?'}
        message={
          isEn
            ? 'Warning: This replaces current records with default sample departments, salary grades, shifts, and demo employees. Are you sure?'
            : 'সতর্কতা: এটি বর্তমান ডাটা সরিয়ে ডিফল্ট ডিপার্টমেন্ট, বেতন গ্রেড, শিফট ও ডেমো কর্মী লোড করবে। আপনি কি নিশ্চিত?'
        }
        confirmLabel={isEn ? 'Yes, Load Sample Defaults' : 'হ্যাঁ, স্যাম্পল লোড করুন'}
        danger={true}
        loading={resetting}
        onConfirm={handleConfirmFactoryReset}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        open={customConfirmOpen}
        language={settings.language}
        title={
          isEn
            ? 'Auto-Backup & Reset Selected Data?'
            : 'স্বয়ংক্রিয় ব্যাকআপ নিয়ে নির্বাচিত ডাটা রিসেট করবেন?'
        }
        message={
          isEn
            ? `A full JSON backup will download automatically first, then the following categories will be wiped to zero (${
                effectiveMonthKey ? `Month: ${effectiveMonthKey}` : 'All Months'
              }): ${selectedLabels.join(', ')}.`
            : `প্রথমে একটি পূর্ণ JSON ব্যাকআপ স্বয়ংক্রিয়ভাবে ডাউনলোড হবে, তারপর নিচের বিভাগগুলো শূন্যে রিসেট করা হবে (${
                effectiveMonthKey ? `মাস: ${effectiveMonthKey}` : 'সকল মাস'
              }): ${selectedLabels.join(', ')}।`
        }
        confirmLabel={
          isEn ? 'Download Backup & Wipe Selected' : 'ব্যাকআপ ডাউনলোড ও রিসেট করুন'
        }
        danger={true}
        loading={customResetting}
        onConfirm={handleExecuteCustomReset}
        onCancel={() => setCustomConfirmOpen(false)}
      />
    </div>
  );
}
