import {
  AlertTriangle,
  Database,
  Download,
  Info,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';
import type {AppSettings, AuditLog} from '../shared/payrollEngine';
import {usePagination} from '../hooks/usePagination';
import ConfirmDialog from './ConfirmDialog';
import TablePagination from './TablePagination';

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
  demoDbAvailable?: boolean;
  onboardingStatus?: string;
  counts: {
    employees: number;
    attendance: number;
    rosterEntries: number;
    adjustments: number;
    disbursements?: number;
    companyAccounts?: number;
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

type RestoreMode = 'replace' | 'merge';

type PendingRestoreSource =
  | {kind: 'db'; fileName: string; buffer: ArrayBuffer}
  | {kind: 'json'; fileName: string; payload: Record<string, unknown>};

const SQLITE_HEADER_PREFIX = 'SQLite format 3\0';

function triggerBlobDownload(blob: Blob, filename: string): void {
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

function triggerJsonDownload(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
  triggerBlobDownload(blob, filename);
}

async function isValidSqliteBlob(blob: Blob): Promise<boolean> {
  if (blob.size < 100) return false;
  const headerBytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const headerText = new TextDecoder().decode(headerBytes);
  return headerText === SQLITE_HEADER_PREFIX;
}

export default function BackupRestoreView({
  settings,
  auditLogs,
  onRefresh,
}: BackupRestoreViewProps) {
  const isEn = settings.language === 'en';
  const auditPagination = usePagination(auditLogs, {initialPageSize: 25});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreSource | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('replace');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<'db' | 'json' | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [demoConfirmOpen, setDemoConfirmOpen] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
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
    const verified = await ensureReauthenticated({
      freshRequired: true,
      actionLabel: isEn ? 'Factory Reset All Data' : 'সম্পূর্ণ ডাটা ফ্যাক্টরি রিসেট',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      setResetConfirmOpen(false);
      return;
    }
    setResetting(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await apiFetch('/api/system/reset-all', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
      });
      const data = (await res.json()) as {
        error?: string;
        message?: string;
        summary?: ResetSummaryResponse;
      };
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn ? 'Failed to restore clean factory defaults.' : 'ক্লিন ডিফল্ট রিস্টোর করতে ব্যর্থ হয়েছে।')
        );
        setResetConfirmOpen(false);
        return;
      }
      setResetConfirmOpen(false);
      if (data.summary) {
        setResetSummary(data.summary);
      }
      setMessage(
        data.message ||
          (isEn
            ? 'All application data has been reset cleanly to zero operational records!'
            : 'অ্যাপ্লিকেশনের সকল ডাটা সফলভাবে পরিষ্কার ডিফল্ট অবস্থায় আনা হয়েছে!')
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

  const handleConfirmLoadDemo = async () => {
    const verified = await ensureReauthenticated({
      freshRequired: true,
      actionLabel: isEn ? 'Load Demo Showcase Data' : 'ডেমো ডাটাবেস লোড',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      setDemoConfirmOpen(false);
      return;
    }
    setLoadingDemo(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await apiFetch('/api/system/onboarding/load-demo', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        error?: string;
        message?: string;
        summary?: ResetSummaryResponse;
      };
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Failed to load demo showcase from demo.db.'
              : 'demo.db থেকে ডেমো ডাটা লোড করা যায়নি।')
        );
        setDemoConfirmOpen(false);
        return;
      }
      setDemoConfirmOpen(false);
      if (data.summary) {
        setResetSummary(data.summary);
      }
      setMessage(
        data.message ||
          (isEn
            ? 'Loaded 100-employee full demo showcase from demo.db (user accounts preserved)!'
            : 'demo.db থেকে ১০০ এমপ্লয়ি ও সম্পূর্ণ ডেমো ডাটা সফলভাবে লোড হয়েছে (ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)!')
      );
      await Promise.all([onRefresh(), loadResetSummary()]);
    } catch {
      setErrorMsg(
        isEn
          ? 'Server error while loading demo.db showcase.'
          : 'demo.db লোড করার সময় সার্ভার ত্রুটি হয়েছে।'
      );
      setDemoConfirmOpen(false);
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleExecuteCustomReset = async () => {
    if (selectedCount === 0) return;
    const verified = await ensureReauthenticated({
      freshRequired: true,
      actionLabel: isEn ? 'Execute Selective Data Reset' : 'সিলেক্টিভ ডাটা রিসেট',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      setCustomConfirmOpen(false);
      return;
    }
    setCustomResetting(true);
    setErrorMsg('');
    setMessage('');

    try {
      // 1. Auto-download full SQLite (.db) snapshot backup before deleting anything
      const backupRes = await apiFetch('/api/backup/db');
      if (!backupRes.ok) {
        setErrorMsg(
          isEn
            ? 'Could not download automatic pre-reset database backup (.db). Reset was cancelled safely with no data lost.'
            : 'রিসেটের আগে স্বয়ংক্রিয় ডাটাবেস ব্যাকআপ (.db) ডাউনলোড করা যায়নি। নিরাপত্তার জন্য রিসেট বাতিল করা হয়েছে।'
        );
        setCustomConfirmOpen(false);
        return;
      }
      const backupBlob = await backupRes.blob();
      if (!(await isValidSqliteBlob(backupBlob))) {
        setErrorMsg(
          isEn
            ? 'Pre-reset database backup verification failed. Reset was cancelled safely with no data lost.'
            : 'রিসেট-পূর্ববর্তী ডাটাবেস ব্যাকআপ যাচাই করা যায়নি। নিরাপত্তার জন্য রিসেট বাতিল করা হয়েছে।'
        );
        setCustomConfirmOpen(false);
        return;
      }
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
      triggerBlobDownload(backupBlob, `corporate_payroll_pre_reset_backup_${stamp}.db`);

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
          ? 'Pre-reset SQLite (.db) backup downloaded and selected categories wiped to zero records!'
          : 'রিসেট-পূর্ববর্তী ডাটাবেস ব্যাকআপ (.db) ডাউনলোড হয়েছে এবং নির্বাচিত ডাটা সফলভাবে শূন্যে রিসেট হয়েছে!'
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

  const handleDownloadDbBackup = async () => {
    setErrorMsg('');
    setMessage('');
    const verified = await ensureReauthenticated({
      actionLabel: isEn ? 'Download SQLite (.db) Backup' : 'ডাটাবেস ব্যাকআপ (.db) ডাউনলোড',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }
    setDownloadingFormat('db');
    try {
      const res = await apiFetch('/api/backup/db');
      if (!res.ok) {
        setErrorMsg(
          isEn
            ? 'Could not download SQLite (.db) backup.'
            : 'ডাটাবেস ব্যাকআপ (.db) ডাউনলোড করা যায়নি।'
        );
        return;
      }
      const blob = await res.blob();
      if (!(await isValidSqliteBlob(blob))) {
        setErrorMsg(
          isEn
            ? 'Downloaded database file failed integrity verification.'
            : 'ডাউনলোড করা ডাটাবেস ফাইলের ফরম্যাট সঠিক নয়।'
        );
        return;
      }
      triggerBlobDownload(
        blob,
        `corporate_payroll_backup_${new Date().toISOString().slice(0, 10)}.db`
      );
      setMessage(
        isEn
          ? 'SQLite database backup (.db) downloaded successfully.'
          : 'সম্পূর্ণ ডাটাবেস ব্যাকআপ ফাইল (.db) ডাউনলোড করা হয়েছে।'
      );
    } catch {
      setErrorMsg(
        isEn
          ? 'Failed to generate SQLite (.db) backup.'
          : 'ডাটাবেস ব্যাকআপ (.db) তৈরিতে সমস্যা হয়েছে।'
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleDownloadJsonBackup = async () => {
    setErrorMsg('');
    setMessage('');
    const verified = await ensureReauthenticated({
      actionLabel: isEn ? 'Download JSON Backup' : 'JSON ব্যাকআপ ডাউনলোড',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }
    setDownloadingFormat('json');
    try {
      const res = await apiFetch('/api/backup');
      if (!res.ok) {
        setErrorMsg(isEn ? 'Could not download JSON backup.' : 'JSON ব্যাকআপ ডাউনলোড করা যায়নি।');
        return;
      }
      const data = await res.json();
      triggerJsonDownload(
        data,
        `corporate_payroll_backup_${new Date().toISOString().slice(0, 10)}.json`
      );
      setMessage(
        isEn
          ? 'JSON backup file (.json) downloaded successfully.'
          : 'পোর্টেবল JSON ব্যাকআপ ফাইল (.json) ডাউনলোড করা হয়েছে।'
      );
    } catch {
      setErrorMsg(isEn ? 'Failed to generate JSON backup.' : 'JSON ব্যাকআপ তৈরিতে সমস্যা হয়েছে।');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setMessage('');
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const lowerName = file.name.toLowerCase();
      const looksLikeDb =
        lowerName.endsWith('.db') ||
        lowerName.endsWith('.sqlite') ||
        lowerName.endsWith('.sqlite3');

      if (looksLikeDb) {
        const buffer = await file.arrayBuffer();
        const headerBytes = new Uint8Array(buffer.slice(0, 16));
        const headerText = new TextDecoder().decode(headerBytes);
        if (buffer.byteLength < 100 || headerText !== SQLITE_HEADER_PREFIX) {
          setErrorMsg(
            isEn
              ? 'Invalid SQLite database file! Please select a valid .db backup file.'
              : 'অবৈধ SQLite ডাটাবেস ফাইল! অনুগ্রহ করে সঠিক .db ব্যাকআপ নির্বাচন করুন।'
          );
          return;
        }
        setPendingRestore({kind: 'db', fileName: file.name, buffer});
        setRestoreMode('replace');
        setConfirmOpen(true);
        return;
      }

      if (lowerName.endsWith('.json') || file.type === 'application/json') {
        const text = await file.text();
        const parsed = JSON.parse(text) as {data?: {employees?: unknown}};
        if (!parsed?.data || !Array.isArray(parsed.data.employees)) {
          setErrorMsg(
            isEn
              ? 'Invalid JSON backup file! Please select a valid Corporate Payroll JSON backup.'
              : 'অবৈধ JSON ব্যাকআপ ফাইল! সঠিক Corporate Payroll JSON ব্যাকআপ নির্বাচন করুন।'
          );
          return;
        }
        setPendingRestore({
          kind: 'json',
          fileName: file.name,
          payload: parsed as Record<string, unknown>,
        });
        setRestoreMode('replace');
        setConfirmOpen(true);
        return;
      }

      // Sniff binary header if extension was omitted/renamed
      const buffer = await file.arrayBuffer();
      const headerText = new TextDecoder().decode(new Uint8Array(buffer.slice(0, 16)));
      if (buffer.byteLength >= 100 && headerText === SQLITE_HEADER_PREFIX) {
        setPendingRestore({kind: 'db', fileName: file.name, buffer});
        setRestoreMode('replace');
        setConfirmOpen(true);
        return;
      }

      const text = new TextDecoder().decode(buffer);
      const parsed = JSON.parse(text) as {data?: {employees?: unknown}};
      if (!parsed?.data || !Array.isArray(parsed.data.employees)) {
        throw new Error('Invalid backup structure');
      }
      setPendingRestore({
        kind: 'json',
        fileName: file.name,
        payload: parsed as Record<string, unknown>,
      });
      setRestoreMode('replace');
      setConfirmOpen(true);
    } catch {
      setErrorMsg(
        isEn
          ? 'Unsupported or corrupted backup file. Please upload a valid .db or .json backup.'
          : 'অবৈধ বা ত্রুটিপূর্ণ ব্যাকআপ ফাইল। অনুগ্রহ করে সঠিক .db অথবা .json ফাইল দিন।'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    const verified = await ensureReauthenticated({
      freshRequired: true,
      actionLabel: isEn ? 'Restore Payroll Backup' : 'পেরোল ব্যাকআপ রিস্টোর',
    });
    if (!verified) {
      setErrorMsg(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      setConfirmOpen(false);
      return;
    }
    setRestoring(true);
    setErrorMsg('');
    try {
      const res =
        pendingRestore.kind === 'db'
          ? await apiFetch(`/api/restore/db?mode=${encodeURIComponent(restoreMode)}`, {
              method: 'POST',
              headers: {'Content-Type': 'application/octet-stream'},
              body: pendingRestore.buffer,
            })
          : await apiFetch('/api/restore', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                ...pendingRestore.payload,
                mode: restoreMode,
              }),
            });

      const data = (await res.json()) as {error?: string; message?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Data restore failed.' : 'ডাটা রিস্টোর ব্যর্থ হয়েছে।'));
        setConfirmOpen(false);
        return;
      }
      setConfirmOpen(false);
      setPendingRestore(null);
      setMessage(
        data.message ||
          (isEn
            ? 'Payroll data restored successfully (current user accounts preserved)!'
            : 'ব্যাকআপ থেকে পেরোল ডাটা সফলভাবে রিস্টোর হয়েছে (বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)!')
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

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Backup Export */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Download className="h-5 w-5 text-teal-700" />
              {isEn ? 'Database & JSON Backup' : 'ডাটাবেস ও ব্যাকআপ ডাউনলোড'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Download a live SQLite database snapshot (.db) for exact server backups, or export a portable JSON backup file.'
                : 'সার্ভারের সরাসরি SQLite ডাটাবেস ফাইল (.db) ডাউনলোড করুন অথবা পোর্টেবল JSON ব্যাকআপ সংরক্ষণ করুন।'}
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 pt-0.5">
              <button
                type="button"
                disabled={downloadingFormat !== null}
                onClick={handleDownloadDbBackup}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Database className="h-4 w-4 shrink-0" />
                {downloadingFormat === 'db'
                  ? isEn
                    ? 'Preparing (.db)...'
                    : 'প্রস্তুত হচ্ছে (.db)...'
                  : isEn
                    ? 'Download Database (.db)'
                    : 'ডাটাবেস ডাউনলোড (.db)'}
              </button>
              <button
                type="button"
                disabled={downloadingFormat !== null}
                onClick={handleDownloadJsonBackup}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                {downloadingFormat === 'json'
                  ? isEn
                    ? 'Exporting...'
                    : 'এক্সপোর্ট হচ্ছে...'
                  : isEn
                    ? 'Export JSON (.json)'
                    : 'JSON ব্যাকআপ (.json)'}
              </button>
            </div>
          </div>

          {/* Restore Import */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Upload className="h-5 w-5 text-slate-800" />
              {isEn ? 'Restore Backup (.db / .json)' : 'ব্যাকআপ রিস্টোর (.db / .json)'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Upload a SQLite (.db) or JSON (.json) backup. Choose Full Replace or Replace & Merge before restoring—current user accounts stay untouched.'
                : 'SQLite (.db) বা JSON ব্যাকআপ আপলোড করুন। রিস্টোরের আগে রিপ্লেস অথবা মার্জ মোড বেছে নিতে পারবেন—বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত থাকবে।'}
            </p>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap">
              <Upload className="h-4 w-4" />
              {isEn ? 'Select Backup (.db / .json)' : 'ব্যাকআপ নির্বাচন (.db / .json)'}
              <input
                ref={fileInputRef}
                type="file"
                accept=".db,.sqlite,.sqlite3,.json,application/json,application/octet-stream,application/vnd.sqlite3,application/x-sqlite3"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Load Standalone demo.db Showcase */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/45 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Sparkles className="h-5 w-5 text-teal-700" />
                {isEn ? 'Load Demo Showcase (demo.db)' : 'ডেমো ডাটা লোড (demo.db)'}
              </div>
              <span className="font-mono-num text-xs font-semibold text-teal-800">100 EMP</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Import the full 100-employee multi-month demonstration dataset from standalone demo.db (branding, logo, signatories, 3 accounts, Nov Paid & Dec partial Paid).'
                : 'আলাদা demo.db ফাইল থেকে ১০০ জন কর্মী, কোম্পানি লোগো, ব্যাংক অ্যাকাউন্ট, নভেম্বর পেইড (লকড) ও ডিসেম্বর আংশিক বেতনের সম্পূর্ণ ডেমো লোড করুন।'}
            </p>
            <button
              type="button"
              disabled={resetSummary?.demoDbAvailable === false || loadingDemo}
              onClick={() => setDemoConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition whitespace-nowrap"
            >
              <Database className="h-4 w-4" />
              {loadingDemo
                ? isEn
                  ? 'Loading demo.db...'
                  : 'demo.db লোড হচ্ছে...'
                : isEn
                  ? 'Load Demo Data (demo.db)'
                  : 'ডেমো ডাটা লোড করুন (demo.db)'}
            </button>
          </div>

          {/* Factory Reset to Clean Defaults */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <RotateCcw className="h-5 w-5 text-slate-700" />
              {isEn ? 'Reset to Clean Defaults' : 'ক্লিন ডিফল্টে রিসেট'}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Clear all employees, attendance, bank accounts, and payroll records cleanly to zero—restoring default departments, salary grades, shifts, and settings.'
                : 'সকল কর্মী, হাজিরা, ব্যাংক অ্যাকাউন্ট ও বেতন রেকর্ড শূন্যে নামিয়ে পরিষ্কার ডিফল্ট ডিপার্টমেন্ট, বেতন গ্রেড ও শিফট পুনরায় সেট করুন।'}
            </p>
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              {isEn ? 'Reset to Clean Defaults' : 'ক্লিন ডিফল্টে রিসেট করুন'}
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
                ? 'Choose the exact modules you want to wipe to zero records. A full SQLite (.db) backup automatically downloads before any deletion.'
                : 'প্রয়োজন অনুযায়ী নির্দিষ্ট ডাটা বিভাগ বেছে নিয়ে শূন্যে রিসেট করুন। রিসেটের আগে স্বয়ংক্রিয়ভাবে পূর্ণ ডাটাবেস ব্যাকআপ (.db) ডাউনলোড হবে।'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center shrink-0">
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
              className="col-span-2 sm:col-span-1 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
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
                ? 'Safety guarantee: Full SQLite (.db) database backup downloads automatically before clearing selected records.'
                : 'নিরাপত্তা নিশ্চয়তা: ডাটা মুছে ফেলার ঠিক আগে স্বয়ংক্রিয়ভাবে পূর্ণ ডাটাবেস ব্যাকআপ (.db) ডাউনলোড হবে।'}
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
                ? 'Browser-only Local Storage is wiped if site data is cleared, cannot be shared across devices, and is capped around 5 MB. We still recommend downloading regular .db or .json backups for archival safety.'
                : 'শুধু Local Storage ব্যবহার করলে ব্রাউজার ক্যাশ/ডাটা ক্লিয়ার করলে সব তথ্য মুছে যায়, এক কম্পিউটারের ডাটা অন্য ডিভাইসে পাওয়া যায় না এবং ৫ মেগাবাইট ধারণক্ষমতার সীমাবদ্ধতা থাকে। তাই নিয়মিত .db অথবা .json ব্যাকআপ ডাউনলোড করে নিরাপদ স্থানে সংরক্ষণ করার পরামর্শ দেওয়া হচ্ছে।'}
            </p>
          </div>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {isEn
              ? 'System & Audit Logs'
              : 'সিস্টেম ও নিরীক্ষা লগ (Audit Logs)'}
          </h3>
          <span className="text-[11px] text-slate-500">
            {isEn
              ? 'Showing latest 200 · Backups include all stored logs (up to 10,000 payroll / 5,000 security)'
              : 'সর্বশেষ ২০০টি প্রদর্শিত · ব্যাকআপে সব সংরক্ষিত লগ থাকে (পেরোল ১০,০০০ / সিকিউরিটি ৫,০০০ পর্যন্ত)'}
          </span>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">
            {isEn ? 'No audit logs recorded yet.' : 'এখনো কোনো লগ নেই।'}
          </p>
        ) : (
          <>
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
                  {auditPagination.pagedItems.map((log) => (
                    <tr key={log.id}>
                      <td className="font-mono-num px-3 py-2 font-medium">{log.monthKey}</td>
                      <td className="font-mono-num px-3 py-2 text-slate-600">{log.action}</td>
                      <td className="px-3 py-2 text-slate-800">{log.details}</td>
                      <td className="font-mono-num px-3 py-2 text-right text-slate-400">
                        {new Date(log.createdAt).toLocaleString(isEn ? 'en-US' : 'bn-BD')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={auditPagination.page}
              pageSize={auditPagination.pageSize}
              totalItems={auditPagination.totalItems}
              totalPages={auditPagination.totalPages}
              startIndex={auditPagination.startIndex}
              endIndex={auditPagination.endIndex}
              onPageChange={auditPagination.setPage}
              onPageSizeChange={auditPagination.setPageSize}
              isEn={isEn}
            />
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        language={settings.language}
        title={isEn ? 'Choose Restore Mode & Confirm' : 'রিস্টোর মোড নির্বাচন ও নিশ্চিত করুন'}
        message={
          isEn
            ? 'Payroll, attendance, shift, and organizational records will be restored from this backup. Current user accounts, passwords, and roles remain untouched.'
            : 'এই ব্যাকআপ থেকে পেরোল, হাজিরা, শিফট ও প্রতিষ্ঠানের ডাটা রিস্টোর হবে। বর্তমান ইউজার অ্যাকাউন্ট, পাসওয়ার্ড ও রোল অপরিবর্তিত থাকবে।'
        }
        confirmLabel={
          restoreMode === 'merge'
            ? isEn
              ? 'Restore & Merge Data'
              : 'মার্জ ও রিস্টোর করুন'
            : isEn
              ? 'Replace & Restore Data'
              : 'রিপ্লেস ও রিস্টোর করুন'
        }
        danger={restoreMode === 'replace'}
        loading={restoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => {
          setConfirmOpen(false);
          setPendingRestore(null);
        }}
      >
        <div className="space-y-3">
          {pendingRestore && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">
                {isEn ? 'Selected File: ' : 'নির্বাচিত ফাইল: '}
              </span>
              <span className="font-mono-num break-all">{pendingRestore.fileName}</span>{' '}
              <span className="text-slate-500">
                ({pendingRestore.kind === 'db' ? 'SQLite .db' : 'JSON'})
              </span>
            </div>
          )}

          <div className="space-y-2">
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                restoreMode === 'replace'
                  ? 'border-teal-600 bg-teal-50/60'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="restoreMode"
                value="replace"
                checked={restoreMode === 'replace'}
                onChange={() => setRestoreMode('replace')}
                className="mt-1 h-4 w-4 border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold text-slate-900">
                  {isEn
                    ? 'Full Replace (Recommended)'
                    : 'সম্পূর্ণ রিপ্লেস (প্রস্তাবিত)'}
                </div>
                <p className="mt-0.5 text-slate-600">
                  {isEn
                    ? 'Clears current payroll, attendance, and employee records, then loads the exact backup snapshot cleanly.'
                    : 'বর্তমান সকল পেরোল, হাজিরা ও কর্মীর ডাটা মুছে ব্যাকআপ ফাইলের সম্পূর্ণ ডাটা হুবহু রিস্টোর করবে।'}
                </p>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                restoreMode === 'merge'
                  ? 'border-teal-600 bg-teal-50/60'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="restoreMode"
                value="merge"
                checked={restoreMode === 'merge'}
                onChange={() => setRestoreMode('merge')}
                className="mt-1 h-4 w-4 border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold text-slate-900">
                  {isEn
                    ? 'Replace & Merge (Keep Newer Records)'
                    : 'রিপ্লেস ও মার্জ (নতুন ডাটা সংরক্ষণ)'}
                </div>
                <p className="mt-0.5 text-slate-600">
                  {isEn
                    ? 'Updates matching employees, attendance, and months from the backup while keeping newer records not present in the backup.'
                    : 'ব্যাকআপের সাথে মিলে যাওয়া কর্মী, হাজিরা ও মাসের ডাটা আপডেট করবে এবং ব্যাকআপের পর যোগ হওয়া নতুন ডাটা অক্ষত রাখবে।'}
                </p>
              </div>
            </label>
          </div>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={resetConfirmOpen}
        language={settings.language}
        title={isEn ? 'Reset Database to Factory Defaults?' : 'ডাটাবেজ ফ্যাক্টরি ডিফল্টে রিসেট করবেন?'}
        message={
          isEn
            ? 'Warning: This permanently clears all employees, attendance, adjustments, and settings, restoring clean default departments, salary grades, and shifts (zero records). Are you sure?'
            : 'সতর্কতা: এটি সকল কর্মী, হাজিরা ও বেতন রেকর্ড মুছে পরিষ্কার ডিফল্ট ডিপার্টমেন্ট, বেতন গ্রেড ও শিফট সেট করবে। আপনি কি নিশ্চিত?'
        }
        confirmLabel={isEn ? 'Yes, Reset Everything' : 'হ্যাঁ, সম্পূর্ণ রিসেট করুন'}
        danger={true}
        loading={resetting}
        onConfirm={handleConfirmFactoryReset}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        open={demoConfirmOpen}
        language={settings.language}
        title={isEn ? 'Load Demo Showcase from demo.db?' : 'demo.db থেকে ডেমো ডাটা লোড করবেন?'}
        message={
          isEn
            ? 'This replaces current operational payroll, employee, attendance, and company settings with the 100-employee demo.db snapshot. Current login accounts, passwords, and active sessions remain untouched.'
            : 'এটি বর্তমান কর্মী, হাজিরা, বেতন ও কোম্পানি সেটিংস প্রতিস্থাপন করে demo.db থেকে ১০০ এমপ্লয়ির সম্পূর্ণ ডেমো লোড করবে। আপনার বর্তমান ইউজার অ্যাকাউন্ট, পাসওয়ার্ড ও সেশন অপরিবর্তিত থাকবে।'
        }
        confirmLabel={isEn ? 'Load demo.db Showcase' : 'demo.db লোড করুন'}
        danger={false}
        loading={loadingDemo}
        onConfirm={handleConfirmLoadDemo}
        onCancel={() => setDemoConfirmOpen(false)}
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
            ? `A full SQLite (.db) database backup will download automatically first, then the following categories will be wiped to zero (${
                effectiveMonthKey ? `Month: ${effectiveMonthKey}` : 'All Months'
              }): ${selectedLabels.join(', ')}.`
            : `প্রথমে একটি পূর্ণ ডাটাবেস ব্যাকআপ (.db) স্বয়ংক্রিয়ভাবে ডাউনলোড হবে, তারপর নিচের বিভাগগুলো শূন্যে রিসেট করা হবে (${
                effectiveMonthKey ? `মাস: ${effectiveMonthKey}` : 'সকল মাস'
              }): ${selectedLabels.join(', ')}।`
        }
        confirmLabel={
          isEn ? 'Download .db Backup & Wipe Selected' : '.db ব্যাকআপ নিয়ে রিসেট করুন'
        }
        danger={true}
        loading={customResetting}
        onConfirm={handleExecuteCustomReset}
        onCancel={() => setCustomConfirmOpen(false)}
      />
    </div>
  );
}
