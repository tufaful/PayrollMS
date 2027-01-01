import {
  Banknote,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Clock,
  Database,
  FileCheck2,
  FileSpreadsheet,
  Gift,
  Landmark,
  Layers,
  LayoutDashboard,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import AppErrorBoundary from './components/AppErrorBoundary';
import AuthGateView from './components/AuthGateView';
import {type NavTab} from './components/DashboardView';
import {type ProfileOverlaySubView} from './components/GlobalEmployeeProfileOverlay';
import {type SettingsTab} from './components/SettingsView';
import {useToast} from './components/ToastProvider';
import AppHeader from './components/layout/AppHeader';
import AppSidebar from './components/layout/AppSidebar';
import SessionTimeoutModal from './components/layout/SessionTimeoutModal';
import {useGlobalModalFocusTrap} from './hooks/useGlobalModalFocusTrap';

const ChangePasswordModal = lazy(() => import('./components/ChangePasswordModal'));
const CleanInstallOnboardingModal = lazy(() => import('./components/CleanInstallOnboardingModal'));
const GlobalEmployeeProfileOverlay = lazy(() => import('./components/GlobalEmployeeProfileOverlay'));
const ReauthModal = lazy(() => import('./components/ReauthModal'));
const UnifiedUserAccountModal = lazy(() => import('./components/UnifiedUserAccountModal'));

const DashboardView = lazy(() => import('./components/DashboardView'));
const EmployeeManagementView = lazy(() => import('./components/EmployeeManagementView'));
const AttendanceView = lazy(() => import('./components/AttendanceView'));
const RosterShiftModuleView = lazy(() => import('./components/RosterShiftModuleView'));
const LeaveManagementView = lazy(() => import('./components/LeaveManagementView'));
const OtManagementView = lazy(() => import('./components/OtManagementView'));
const BonusManagementView = lazy(() => import('./components/BonusManagementView'));
const LoanManagementView = lazy(() => import('./components/LoanManagementView'));
const IncrementManagementView = lazy(() => import('./components/IncrementManagementView'));
const PayrollAdjustmentsModuleView = lazy(() => import('./components/PayrollAdjustmentsModuleView'));
const SettlementManagementView = lazy(() => import('./components/SettlementManagementView'));
const SalarySheetView = lazy(() => import('./components/SalarySheetView'));
const SalarySlipView = lazy(() => import('./components/SalarySlipView'));
const DisbursementModuleView = lazy(() => import('./components/DisbursementModuleView'));
const PfTaxModuleView = lazy(() => import('./components/PfTaxModuleView'));
const ReportsView = lazy(() => import('./components/ReportsView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const BackupRestoreView = lazy(() => import('./components/BackupRestoreView'));
import {setActiveCustomCurrencySymbol} from './shared/formatters';
import {
  calculateEmployeeSalary,
  computeLoanDeductionForMonth,
  computeRecurringTotalsForMonth,
  getMonthKey,
  hasModulePermission,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AuditLog,
  type AuthUser,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type Department,
  type Designation,
  type Employee,
  type EmployeeDocumentSummary,
  type EmployeeIncrementRecord,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type LeaveCredit,
  type LeaveQuotaConfig,
  type LeaveRequest,
  type LeaveTypeDefinition,
  type MonthConfig,
  type MonthlyAdjustment,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type RosterEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type SalaryGrade,
  type ShiftDefinition,
  type TdsChallan,
} from './shared/payrollEngine';
import {
  apiFetch,
  canAccessNavTab,
  canAccessSettingsTab,
  fetchAuthStatus,
  getFirstAllowedNavTab,
  getFirstAllowedSettingsTab,
  getRoleDisplayLabel,
  installApiAuthFetch,
  installReauthPromptHandler,
  logoutCurrentSession,
  resolveEffectivePermissions,
  tryRestoreSession,
  type AuthStatusResponse,
} from './utils/authClient';

const VALID_NAV_TABS = new Set<NavTab>([
  'dashboard',
  'employees',
  'attendance',
  'roster',
  'leaves',
  'ot',
  'bonus',
  'loans',
  'increments',
  'adjustments',
  'settlements',
  'salary-sheet',
  'salary-slip',
  'disbursement',
  'pf-tax',
  'reports',
  'settings',
  'backup',
]);

const VALID_SETTINGS_TABS = new Set<SettingsTab>([
  'general',
  'payroll-defaults',
  'monthly',
  'shifts',
  'departments',
  'designations',
  'grades',
  'banking',
  'users',
]);

function parseRouteHash(): {tab?: NavTab; settingsTab?: SettingsTab; empId?: string} {
  if (typeof window === 'undefined') return {};
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return {};
  const parts = raw.split('/').map((s) => decodeURIComponent(s.trim())).filter(Boolean);
  const candidateTab = parts[0] as NavTab | undefined;
  if (!candidateTab || !VALID_NAV_TABS.has(candidateTab)) return {};
  if (candidateTab === 'settings' && parts[1] && VALID_SETTINGS_TABS.has(parts[1] as SettingsTab)) {
    return {tab: candidateTab, settingsTab: parts[1] as SettingsTab};
  }
  if (candidateTab === 'salary-slip' && parts[1]) {
    return {tab: candidateTab, empId: parts[1]};
  }
  return {tab: candidateTab};
}

function buildRouteHash(tab: NavTab, settingsTab: SettingsTab, empId?: string): string {
  if (tab === 'settings') return `#${tab}/${encodeURIComponent(settingsTab)}`;
  if (tab === 'salary-slip' && empId) return `#${tab}/${encodeURIComponent(empId)}`;
  return `#${tab}`;
}

interface BootstrapResponse {
  revision?: number;
  lastModifiedAt?: string;
  revisions?: Record<string, number>;
  sections?: string[];
  onboarding?: {
    needsOnboardingChoice: boolean;
    demoDbAvailable: boolean;
    status: string;
  };
  settings: AppSettings;
  departments: Department[];
  designations: Designation[];
  salaryGrades: SalaryGrade[];
  shifts: ShiftDefinition[];
  paymentMethods?: PaymentMethodDefinition[];
  companyPaymentAccounts?: CompanyPaymentAccount[];
  employees: Employee[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  rosterEntries: RosterEntry[];
  adjustments: MonthlyAdjustment[];
  disbursements?: SalaryDisbursement[];
  loans?: EmployeeLoan[];
  leaveQuota?: LeaveQuotaConfig;
  leaveRequests?: LeaveRequest[];
  leaveBalances?: EmployeeLeaveBalance[];
  leaveTypes?: LeaveTypeDefinition[];
  leaveCredits?: LeaveCredit[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  tdsChallans?: TdsChallan[];
  frozenSalaryRows?: CalculatedSalaryRow[];
  employeeDocumentSummary?: EmployeeDocumentSummary[];
  increments?: EmployeeIncrementRecord[];
  settlements?: EmployeeSettlement[];
  auditLogs: AuditLog[];
}

const TAB_REQUIRED_SECTIONS: Record<NavTab, readonly string[]> = {
  dashboard: ['settings', 'org'],
  employees: ['settings', 'org', 'employees'],
  attendance: ['settings', 'org', 'employees', 'attendance', 'roster', 'leaves'],
  roster: ['settings', 'org', 'employees', 'attendance', 'roster'],
  leaves: ['settings', 'org', 'employees', 'roster', 'leaves'],
  ot: ['settings', 'org'],
  bonus: ['settings', 'org'],
  loans: ['settings', 'org', 'employees', 'loans'],
  increments: ['settings', 'org', 'employees', 'increments'],
  adjustments: [
    'settings',
    'org',
    'employees',
    'attendance',
    'roster',
    'adjustments',
    'loans',
    'settlements',
    'compliance',
  ],
  settlements: ['settings', 'org', 'employees', 'settlements'],
  'salary-sheet': ['settings', 'org'],
  'salary-slip': ['settings', 'org'],
  disbursement: ['settings', 'org'],
  'pf-tax': [
    'settings',
    'org',
    'employees',
    'attendance',
    'roster',
    'adjustments',
    'loans',
    'settlements',
    'compliance',
  ],
  reports: [
    'settings',
    'org',
    'employees',
    'attendance',
    'roster',
    'adjustments',
    'disbursements',
    'loans',
    'leaves',
    'increments',
    'settlements',
    'compliance',
  ],
  settings: ['settings', 'org', 'employees', 'audit'],
  backup: ['settings', 'org', 'audit'],
};

const PROFILE_OVERLAY_REQUIRED_SECTIONS = [
  'settings',
  'org',
  'employees',
  'attendance',
  'roster',
  'adjustments',
  'disbursements',
  'loans',
  'leaves',
  'increments',
  'settlements',
  'compliance',
] as const;

const SALARY_SLIP_PRINT_ALL_SECTIONS = [
  'settings',
  'org',
  'employees',
  'attendance',
  'roster',
  'adjustments',
  'disbursements',
  'loans',
  'leaves',
  'increments',
  'settlements',
  'compliance',
] as const;

function getRequiredSectionsForState(
  tab: NavTab,
  hasProfileOverlay: boolean,
  salarySlipPrintAll: boolean
): string[] {
  const set = new Set<string>(TAB_REQUIRED_SECTIONS[tab] || ['settings', 'org']);
  if (hasProfileOverlay) {
    for (const s of PROFILE_OVERLAY_REQUIRED_SECTIONS) set.add(s);
  }
  if (tab === 'salary-slip' && salarySlipPrintAll) {
    for (const s of SALARY_SLIP_PRINT_ALL_SECTIONS) set.add(s);
  }
  return Array.from(set);
}

function normalizeBootstrapResponse(
  json: Partial<BootstrapResponse>,
  prev?: BootstrapResponse | null
): BootstrapResponse {
  const base: Partial<BootstrapResponse> = prev ? {...prev, ...json} : {...json};
  return {
    revision: typeof json.revision === 'number' ? json.revision : prev?.revision,
    lastModifiedAt: json.lastModifiedAt ?? prev?.lastModifiedAt,
    revisions: json.revisions ?? prev?.revisions,
    sections: json.sections,
    onboarding: json.onboarding ?? prev?.onboarding,
    settings: (json.settings ?? prev?.settings) as AppSettings,
    monthConfig: (json.monthConfig ?? prev?.monthConfig) as MonthConfig,
    departments: base.departments || [],
    designations: base.designations || [],
    salaryGrades: base.salaryGrades || [],
    shifts: base.shifts || [],
    paymentMethods: base.paymentMethods || [],
    companyPaymentAccounts: base.companyPaymentAccounts || [],
    employees: base.employees || [],
    attendance: base.attendance || [],
    rosterEntries: base.rosterEntries || [],
    adjustments: base.adjustments || [],
    disbursements: base.disbursements || [],
    loans: base.loans || [],
    leaveQuota: base.leaveQuota,
    leaveRequests: base.leaveRequests || [],
    leaveBalances: base.leaveBalances || [],
    leaveTypes: base.leaveTypes || [],
    leaveCredits: base.leaveCredits || [],
    recurringItems: base.recurringItems || [],
    salaryArrears: base.salaryArrears || [],
    pfLedger: base.pfLedger || [],
    tdsChallans: base.tdsChallans || [],
    frozenSalaryRows: base.frozenSalaryRows,
    employeeDocumentSummary: base.employeeDocumentSummary || [],
    increments: base.increments || [],
    settlements: base.settlements || [],
    auditLogs: base.auditLogs || [],
  };
}

export default function App() {
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsTab>('general');
  const [payslipEmpId, setPayslipEmpId] = useState<string | undefined>(undefined);
  const [profileEmployeeId, setProfileEmployeeId] = useState<string | null>(null);
  const [profileOverlaySubView, setProfileOverlaySubView] =
    useState<ProfileOverlaySubView | null>(null);
  const [moduleDeepLink, setModuleDeepLink] = useState<EmployeeModuleDeepLink | null>(null);
  const deepLinkNonceRef = useRef(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authChecking, setAuthChecking] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    needsSetup: false,
    language: 'en',
    factoryName: 'Corporate HR & Payroll',
  });
  const [authError, setAuthError] = useState('');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [selfAccountModalOpen, setSelfAccountModalOpen] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState('');
  const [reauthQueue, setReauthQueue] = useState<
    Array<{
      actionLabel?: string;
      freshRequired?: boolean;
      resolve: (res: {reauthToken: string; expiresAt: string} | null) => void;
    }>
  >([]);
  const activeReauthRequest = reauthQueue[0] || null;
  const [idleCountdownSeconds, setIdleCountdownSeconds] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const inIdleWarningRef = useRef<boolean>(false);
  const idleSigningOutRef = useRef<boolean>(false);

  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [onboardingBanner, setOnboardingBanner] = useState('');
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline'>('synced');
  const [lastSyncTime, setLastSyncTime] = useState<Date>(new Date());
  const lastRevisionRef = useRef<number | null>(null);
  const lastDomainRevisionsRef = useRef<Record<string, number> | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef(0);
  const loadedMonthKeyRef = useRef<string | null>(null);
  const loadedSectionsRef = useRef<Set<string>>(new Set());
  const [salarySlipPrintAllRequested, setSalarySlipPrintAllRequested] = useState(false);
  const activeTabRef = useRef<NavTab>(activeTab);
  activeTabRef.current = activeTab;
  const profileEmployeeIdRef = useRef<string | null>(profileEmployeeId);
  profileEmployeeIdRef.current = profileEmployeeId;
  const salarySlipPrintAllRef = useRef<boolean>(salarySlipPrintAllRequested);
  salarySlipPrintAllRef.current = salarySlipPrintAllRequested;
  const hashInitializedRef = useRef(false);
  const toast = useToast();
  const [expandedNavGroups, setExpandedNavGroups] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {
      overview: true,
      shifts: true,
      compensation: false,
      payroll: true,
      system: false,
    };
    try {
      const raw = window.localStorage.getItem('payroll_sidebar_groups_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        Object.keys(defaults).forEach((key) => {
          if (typeof parsed[key] === 'boolean') {
            defaults[key] = parsed[key] as boolean;
          }
        });
      }
    } catch {
      // Use default group expansion state
    }
    return defaults;
  });
  const [localLangOverride, setLocalLangOverride] = useState<'en' | 'bn' | null>(() => {
    try {
      const saved = window.localStorage.getItem('payroll_ui_lang_v1');
      return saved === 'en' || saved === 'bn' ? saved : null;
    } catch {
      return null;
    }
  });
  const [langSaving, setLangSaving] = useState(false);

  // Trap keyboard focus inside whichever modal dialog is currently topmost
  useGlobalModalFocusTrap();

  const refreshAuthStatus = useCallback(async (checkExistingSession = false) => {
    setAuthChecking(true);
    setAuthError('');
    try {
      const [status, restoredUser] = await Promise.all([
        fetchAuthStatus(),
        checkExistingSession ? tryRestoreSession() : Promise.resolve(null),
      ]);
      setAuthStatus(status);
      if (restoredUser) {
        const parsedHash = parseRouteHash();
        const targetTab =
          parsedHash.tab && canAccessNavTab(restoredUser, parsedHash.tab)
            ? parsedHash.tab
            : getFirstAllowedNavTab(restoredUser);
        const targetSettingsTab =
          parsedHash.settingsTab && canAccessSettingsTab(restoredUser, parsedHash.settingsTab)
            ? parsedHash.settingsTab
            : getFirstAllowedSettingsTab(restoredUser);
        setCurrentUser(restoredUser);
        setActiveTab(targetTab);
        setSettingsSubTab(targetSettingsTab);
        if (parsedHash.empId) {
          setPayslipEmpId(parsedHash.empId);
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Disconnected from server.');
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    const cleanupAuth = installApiAuthFetch(() => {
      setCurrentUser(null);
      setData(null);
      setProfileEmployeeId(null);
      setSelfAccountModalOpen(false);
      setIdleCountdownSeconds(null);
      inIdleWarningRef.current = false;
      setReauthQueue((prev) => {
        prev.forEach((item) => item.resolve(null));
        return [];
      });
      lastRevisionRef.current = null;
      lastDomainRevisionsRef.current = null;
      loadedMonthKeyRef.current = null;
      loadedSectionsRef.current = new Set();
      fetchAbortRef.current?.abort();
      refreshAuthStatus();
    });
    const cleanupReauth = installReauthPromptHandler(
      (ctx) =>
        new Promise((resolve) => {
          setReauthQueue((prev) => [
            ...prev,
            {
              actionLabel: ctx.actionLabel,
              freshRequired: ctx.freshRequired,
              resolve,
            },
          ]);
        })
    );
    refreshAuthStatus(true);
    return () => {
      cleanupAuth();
      cleanupReauth();
    };
  }, [refreshAuthStatus]);

  // Keep URL hash synchronized with active tab & sub-tab for Back/Forward and bookmarks
  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) {
      hashInitializedRef.current = false;
      return;
    }
    const desiredHash = buildRouteHash(activeTab, settingsSubTab, payslipEmpId);
    if (!hashInitializedRef.current) {
      hashInitializedRef.current = true;
      if (window.location.hash !== desiredHash) {
        window.history.replaceState(null, '', desiredHash);
      }
    } else if (window.location.hash !== desiredHash) {
      window.location.hash = desiredHash;
    }
  }, [currentUser, activeTab, settingsSubTab, payslipEmpId]);

  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) return;
    const handleHashChange = () => {
      const parsed = parseRouteHash();
      if (parsed.tab && canAccessNavTab(currentUser, parsed.tab)) {
        setActiveTab(parsed.tab);
      }
      if (parsed.settingsTab && canAccessSettingsTab(currentUser, parsed.settingsTab)) {
        setSettingsSubTab(parsed.settingsTab);
      }
      if (parsed.empId) {
        setPayslipEmpId(parsed.empId);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [currentUser]);

  const fetchData = useCallback(
    async (options?: {silent?: boolean; sections?: string[]} | unknown) => {
      if (!currentUser || currentUser.mustChangePassword) return;
      const opts =
        typeof options === 'object' && options !== null
          ? (options as {silent?: boolean; sections?: string[]})
          : {};
      const isSilent = Boolean(opts.silent);
      const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
      const isSameMonth = loadedMonthKeyRef.current === monthKey;

      let requestedSections: string[];
      let isMergeIntoCurrentMonth = false;
      if (Array.isArray(opts.sections) && opts.sections.length > 0) {
        requestedSections = Array.from(
          new Set(opts.sections.filter((s) => typeof s === 'string' && s.trim()))
        );
        isMergeIntoCurrentMonth = isSameMonth;
      } else if (isSameMonth && loadedSectionsRef.current.size > 0) {
        requestedSections = Array.from(loadedSectionsRef.current);
        isMergeIntoCurrentMonth = true;
      } else {
        requestedSections = getRequiredSectionsForState(
          activeTabRef.current,
          Boolean(profileEmployeeIdRef.current),
          salarySlipPrintAllRef.current
        );
        isMergeIntoCurrentMonth = false;
      }

      if (!isSilent) {
        setLoading(true);
      }
      // Cancel any superseded in-flight month load so stale responses never overwrite fresh data
      if (!isMergeIntoCurrentMonth) {
        fetchAbortRef.current?.abort();
      }
      const controller = new AbortController();
      if (!isMergeIntoCurrentMonth) {
        fetchAbortRef.current = controller;
      }
      const seq = ++fetchSeqRef.current;

      try {
        setError('');
        const sectionParam =
          requestedSections.length > 0
            ? `&sections=${encodeURIComponent(requestedSections.join(','))}`
            : '';
        const res = await apiFetch(
          `/api/bootstrap?year=${selectedYear}&month=${selectedMonth}${sectionParam}`,
          {signal: controller.signal}
        );
        if (!res.ok) {
          throw new Error('Failed to load application data.');
        }
        const json = (await res.json()) as Partial<BootstrapResponse>;
        // Ignore out-of-order stale full/month-switch responses
        if (!isMergeIntoCurrentMonth && seq !== fetchSeqRef.current) {
          return;
        }
        if (typeof json.revision === 'number') {
          lastRevisionRef.current = json.revision;
        }
        if (json.revisions && typeof json.revisions === 'object') {
          lastDomainRevisionsRef.current = {...json.revisions};
        }
        if (json.settings?.currencySymbol !== undefined) {
          setActiveCustomCurrencySymbol(json.settings.currencySymbol);
        }
        if (isMergeIntoCurrentMonth) {
          for (const sec of requestedSections) {
            loadedSectionsRef.current.add(sec);
          }
          setData((prev) => (prev ? normalizeBootstrapResponse(json, prev) : prev));
        } else {
          loadedMonthKeyRef.current = monthKey;
          loadedSectionsRef.current = new Set(requestedSections);
          setData(normalizeBootstrapResponse(json));
        }
        setSyncStatus('synced');
        setLastSyncTime(new Date());
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!isSilent) {
          setError(err instanceof Error ? err.message : 'Disconnected from server.');
        } else {
          setSyncStatus('offline');
        }
      } finally {
        if (!isSilent && seq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [selectedYear, selectedMonth, currentUser]
  );

  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) return;
    fetchData();
  }, [fetchData, currentUser]);

  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) return;
    const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    if (loadedMonthKeyRef.current !== monthKey) return;
    const required = getRequiredSectionsForState(
      activeTab,
      Boolean(profileEmployeeId),
      salarySlipPrintAllRequested
    );
    const missing = required.filter((s) => !loadedSectionsRef.current.has(s));
    if (missing.length > 0) {
      void fetchData({silent: true, sections: missing});
    }
  }, [
    currentUser,
    activeTab,
    profileEmployeeId,
    salarySlipPrintAllRequested,
    selectedYear,
    selectedMonth,
    fetchData,
  ]);

  const handleRequestSalarySlipPrintAll = useCallback(async () => {
    setSalarySlipPrintAllRequested(true);
    const missing = SALARY_SLIP_PRINT_ALL_SECTIONS.filter(
      (s) => !loadedSectionsRef.current.has(s)
    );
    if (missing.length > 0) {
      await fetchData({silent: true, sections: missing});
    }
  }, [fetchData]);

  const checkSyncRevision = useCallback(
    async (forced = false) => {
      if (!currentUser || currentUser.mustChangePassword) return;
      // Do not interrupt active typing during automatic background sync
      if (!forced && typeof document !== 'undefined') {
        const active = document.activeElement;
        const isTyping =
          active &&
          (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
          active.getAttribute('type') !== 'checkbox' &&
          active.getAttribute('type') !== 'radio';
        if (isTyping) {
          return;
        }
      }

      try {
        if (forced) {
          setSyncStatus('syncing');
        }
        const res = await apiFetch('/api/sync/revision');
        if (!res.ok) {
          if (res.status !== 401) {
            setSyncStatus('offline');
          }
          return;
        }
        const {revision, revisions} = (await res.json()) as {
          revision: number;
          lastModifiedAt: string;
          revisions?: Record<string, number>;
        };
        if (lastRevisionRef.current === null) {
          lastRevisionRef.current = revision;
          if (revisions) lastDomainRevisionsRef.current = {...revisions};
          setSyncStatus('synced');
          setLastSyncTime(new Date());
        } else if (revision !== lastRevisionRef.current || forced) {
          const prevDomains = lastDomainRevisionsRef.current;
          const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
          let changedSections: string[] | undefined;
          if (!forced && revisions && prevDomains && loadedMonthKeyRef.current === monthKey) {
            const changed = Object.keys(revisions).filter(
              (domain) => revisions[domain] !== prevDomains[domain]
            );
            if (changed.length === 0) {
              lastRevisionRef.current = revision;
              lastDomainRevisionsRef.current = {...revisions};
              setSyncStatus('synced');
              setLastSyncTime(new Date());
              return;
            }
            const loadedSet = loadedSectionsRef.current;
            const relevantChanged =
              loadedSet.size > 0
                ? changed.filter((domain) => loadedSet.has(domain))
                : changed;
            if (relevantChanged.length === 0) {
              lastRevisionRef.current = revision;
              lastDomainRevisionsRef.current = {...revisions};
              setData((prev) => (prev ? {...prev, revision} : prev));
              setSyncStatus('synced');
              setLastSyncTime(new Date());
              return;
            }
            changedSections = relevantChanged;
          }
          setSyncStatus('syncing');
          await fetchData({silent: true, sections: changedSections});
          lastRevisionRef.current = revision;
          if (revisions) lastDomainRevisionsRef.current = {...revisions};
          setSyncStatus('synced');
          setLastSyncTime(new Date());
        } else {
          setSyncStatus('synced');
          setLastSyncTime(new Date());
        }
      } catch {
        setSyncStatus('offline');
      }
    },
    [currentUser, fetchData, selectedYear, selectedMonth]
  );

  // Background Auto-Sync: 15-second periodic check with tab-visibility and focus awareness
  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) return;

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return; // Pause polling when tab is hidden to save client & server resources
      }
      checkSyncRevision(false);
    }, 15000);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkSyncRevision(false);
      }
    };
    const handleFocus = () => {
      checkSyncRevision(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [currentUser, checkSyncRevision]);

  useEffect(() => {
    setActiveCustomCurrencySymbol(data?.settings?.currencySymbol);
  }, [data?.settings?.currencySymbol]);

  // Keep activeTab & settingsSubTab synchronized with user's effective permissions
  useEffect(() => {
    if (!currentUser) return;
    if (!canAccessNavTab(currentUser, activeTab)) {
      setActiveTab(getFirstAllowedNavTab(currentUser));
    }
    if (!canAccessSettingsTab(currentUser, settingsSubTab)) {
      setSettingsSubTab(getFirstAllowedSettingsTab(currentUser));
    }
  }, [currentUser, activeTab, settingsSubTab]);

  const needsClientSalaryRows =
    Boolean(profileEmployeeId) ||
    activeTab === 'attendance' ||
    activeTab === 'adjustments' ||
    activeTab === 'pf-tax' ||
    activeTab === 'reports' ||
    (activeTab === 'salary-slip' && salarySlipPrintAllRequested);

  const salaryRows = useMemo(() => {
    if (!data || !needsClientSalaryRows) return [];
    if (data.monthConfig.isLocked && data.frozenSalaryRows && data.frozenSalaryRows.length > 0) {
      return data.frozenSalaryRows;
    }
    const activeEmployees = data.employees.filter((e) => e.status === 'Active');

    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const rec of data.attendance) {
      const list = attByEmp.get(rec.employeeId);
      if (list) list.push(rec);
      else attByEmp.set(rec.employeeId, [rec]);
    }

    const rosterByEmp = new Map<string, RosterEntry[]>();
    for (const entry of data.rosterEntries || []) {
      const list = rosterByEmp.get(entry.employeeId);
      if (list) list.push(entry);
      else rosterByEmp.set(entry.employeeId, [entry]);
    }

    const adjByEmp = new Map<string, MonthlyAdjustment>();
    for (const adj of data.adjustments) {
      adjByEmp.set(adj.employeeId, adj);
    }

    const monthKey = getMonthKey(data.monthConfig.year, data.monthConfig.month);
    const loanDedByEmp = new Map<string, number>();
    for (const loan of data.loans || []) {
      const calc = computeLoanDeductionForMonth(loan, monthKey, loan.repayments || []);
      if (calc.amount > 0) {
        loanDedByEmp.set(
          loan.employeeId,
          round2((loanDedByEmp.get(loan.employeeId) || 0) + calc.amount)
        );
      }
    }

    const arrearByEmp = new Map<string, number>();
    for (const arr of data.salaryArrears || []) {
      const applies =
        (arr.status === 'pending' && arr.targetMonthKey <= monthKey) ||
        (arr.status === 'posted' && arr.targetMonthKey === monthKey);
      if (applies && arr.amount > 0) {
        arrearByEmp.set(
          arr.employeeId,
          round2((arrearByEmp.get(arr.employeeId) || 0) + arr.amount)
        );
      }
    }

    const recByEmp = new Map<string, EmployeeRecurringItem[]>();
    for (const item of data.recurringItems || []) {
      const list = recByEmp.get(item.employeeId);
      if (list) list.push(item);
      else recByEmp.set(item.employeeId, [item]);
    }

    return activeEmployees.map((emp, idx) => {
      const recTotals = computeRecurringTotalsForMonth(
        recByEmp.get(emp.employeeId) || [],
        emp,
        monthKey
      );
      return calculateEmployeeSalary(
        idx + 1,
        emp,
        data.monthConfig,
        attByEmp.get(emp.employeeId) || [],
        adjByEmp.get(emp.employeeId),
        {
          rosterEntries: rosterByEmp.get(emp.employeeId) || [],
          shifts: data.shifts || [],
          loanDeduction: loanDedByEmp.get(emp.employeeId) || 0,
          recurringAllowance: recTotals.recurringAllowance,
          recurringDeduction: recTotals.recurringDeduction,
          arrearAmount: arrearByEmp.get(emp.employeeId) || 0,
          taxConfig: data.settings.taxConfig,
          pfConfig: data.settings.pfConfig,
          latePolicyConfig: data.settings.latePolicyConfig,
        }
      );
    });
  }, [data, needsClientSalaryRows]);

  const allNavItems: {id: NavTab; labelBn: string; labelEn: string; icon: typeof LayoutDashboard}[] = [
    {id: 'dashboard', labelBn: 'ড্যাশবোর্ড', labelEn: 'Dashboard', icon: LayoutDashboard},
    {id: 'employees', labelBn: 'কর্মী ব্যবস্থাপনা', labelEn: 'Employee Management', icon: Users},
    {id: 'attendance', labelBn: 'দৈনিক হাজিরা', labelEn: 'Attendance', icon: CalendarCheck},
    {id: 'roster', labelBn: 'শিফট ও ডিউটি রোস্টার', labelEn: 'Shifts & Duty Roster', icon: CalendarRange},
    {id: 'leaves', labelBn: 'ছুটি ব্যবস্থাপনা', labelEn: 'Leave Management', icon: CalendarDays},
    {id: 'ot', labelBn: 'ওভারটাইম হিসাব', labelEn: 'OT Management', icon: Clock},
    {id: 'bonus', labelBn: 'বোনাস ও ভাতা', labelEn: 'Bonus Management', icon: Gift},
    {id: 'loans', labelBn: 'অগ্রিম ও লোন', labelEn: 'Advance & Loans', icon: Banknote},
    {id: 'increments', labelBn: 'বেতন বৃদ্ধি ও পদোন্নতি', labelEn: 'Increments & Promotions', icon: TrendingUp},
    {id: 'adjustments', labelBn: 'স্থায়ী ভাতা ও বকেয়া', labelEn: 'Recurring & Arrears', icon: Layers},
    {id: 'settlements', labelBn: 'চূড়ান্ত হিসাব (F&F)', labelEn: 'Full & Final Settlement', icon: FileCheck2},
    {id: 'salary-sheet', labelBn: 'বেতন শিট', labelEn: 'Salary Sheet', icon: FileSpreadsheet},
    {id: 'salary-slip', labelBn: 'বেতন স্লিপ', labelEn: 'Salary Slip', icon: Receipt},
    {id: 'disbursement', labelBn: 'বেতন পরিশোধ ও ব্যাংক', labelEn: 'Salary Disbursement', icon: Landmark},
    {id: 'pf-tax', labelBn: 'PF ও আয়কর (TDS)', labelEn: 'PF & Income Tax', icon: ShieldCheck},
    {id: 'reports', labelBn: 'রিপোর্ট ও এক্সপোর্ট', labelEn: 'Reports', icon: BarChart3},
    {id: 'settings', labelBn: 'সেটিংস', labelEn: 'Settings', icon: Settings},
    {id: 'backup', labelBn: 'ব্যাকআপ ও রিস্টোর', labelEn: 'Backup & Restore', icon: Database},
  ];

  const navItems = useMemo(() => {
    if (!currentUser) return [];
    return allNavItems.filter((item) => canAccessNavTab(currentUser, item.id));
  }, [currentUser]);

  const navGroups = useMemo(() => {
    const groupDefs: {
      id: string;
      labelBn: string;
      labelEn: string;
      itemIds: NavTab[];
    }[] = [
      {
        id: 'overview',
        labelBn: 'মূল কার্যক্রম',
        labelEn: 'Overview & Daily',
        itemIds: ['dashboard', 'employees', 'attendance', 'leaves'],
      },
      {
        id: 'shifts',
        labelBn: 'শিফট ও ওভারটাইম',
        labelEn: 'Time & Shift',
        itemIds: ['roster', 'ot'],
      },
      {
        id: 'compensation',
        labelBn: 'বেতন ও সুবিধাদি',
        labelEn: 'Compensation',
        itemIds: ['bonus', 'loans', 'increments', 'adjustments', 'settlements'],
      },
      {
        id: 'payroll',
        labelBn: 'পেরোল ও পরিশোধ',
        labelEn: 'Payroll & Tax',
        itemIds: ['salary-sheet', 'salary-slip', 'disbursement', 'pf-tax'],
      },
      {
        id: 'system',
        labelBn: 'রিপোর্ট ও সিস্টেম',
        labelEn: 'Reports & System',
        itemIds: ['reports', 'settings', 'backup'],
      },
    ];
    return groupDefs
      .map((g) => ({
        ...g,
        items: g.itemIds
          .map((id) => navItems.find((n) => n.id === id))
          .filter((item): item is (typeof navItems)[number] => Boolean(item)),
      }))
      .filter((g) => g.items.length > 0);
  }, [navItems]);

  // Auto-expand whichever group owns the currently active tab
  useEffect(() => {
    const owner = navGroups.find((g) => g.items.some((item) => item.id === activeTab));
    if (!owner) return;
    setExpandedNavGroups((prev) => {
      if (prev[owner.id]) return prev;
      const next = {...prev, [owner.id]: true};
      try {
        window.localStorage.setItem('payroll_sidebar_groups_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, [activeTab, navGroups]);

  const toggleNavGroup = (groupId: string) => {
    setExpandedNavGroups((prev) => {
      const next = {...prev, [groupId]: !prev[groupId]};
      try {
        window.localStorage.setItem('payroll_sidebar_groups_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const lang: 'en' | 'bn' =
    localLangOverride || data?.settings.language || authStatus.language || 'en';
  const isEn = lang === 'en';
  const currentNav = navItems.find((n) => n.id === activeTab);

  // Keep <html lang> synchronized with active UI language for accessibility & font rendering
  useEffect(() => {
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';
  }, [lang]);

  const effectiveSettings = useMemo(() => {
    if (!data?.settings) return null;
    return data.settings.language === lang ? data.settings : {...data.settings, language: lang};
  }, [data?.settings, lang]);

  const handleToggleLanguage = async (nextLang: 'en' | 'bn') => {
    if (nextLang === lang || langSaving) return;
    const prevOverride = localLangOverride;
    const canPersistGlobal =
      Boolean(currentUser && data?.settings) &&
      canAccessNavTab(currentUser!, 'settings') &&
      canAccessSettingsTab(currentUser!, 'general');

    if (!canPersistGlobal) {
      setLocalLangOverride(nextLang);
      try {
        window.localStorage.setItem('payroll_ui_lang_v1', nextLang);
      } catch {
        // Ignore storage errors in restricted contexts
      }
      toast.success(
        nextLang === 'en' ? 'Language switched to English.' : 'ভাষা বাংলায় পরিবর্তন করা হয়েছে।'
      );
      return;
    }

    if (!data?.settings) return;
    setLangSaving(true);
    setLocalLangOverride(nextLang);
    try {
      const res = await apiFetch('/api/settings/language', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({language: nextLang}),
      });
      if (!res.ok) {
        setLocalLangOverride(prevOverride);
        const errBody = (await res.json().catch(() => ({}))) as {error?: string};
        toast.error(
          errBody.error ||
            (nextLang === 'en'
              ? 'Could not update language preference.'
              : 'ভাষা পরিবর্তন সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setData((prev) =>
        prev ? {...prev, settings: {...prev.settings, language: nextLang}} : prev
      );
      setLocalLangOverride(null);
      try {
        window.localStorage.removeItem('payroll_ui_lang_v1');
      } catch {
        // Ignore storage errors
      }
      toast.success(
        nextLang === 'en' ? 'Language switched to English.' : 'ভাষা বাংলায় পরিবর্তন করা হয়েছে।'
      );
    } catch {
      setLocalLangOverride(prevOverride);
      toast.error(
        nextLang === 'en'
          ? 'Could not connect to server to save language.'
          : 'সার্ভারে সংযোগ না থাকায় ভাষা সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setLangSaving(false);
    }
  };

  const handleSelectNav = (tab: NavTab) => {
    if (!currentUser || !canAccessNavTab(currentUser, tab)) return;
    if (tab === 'settings') {
      setSettingsSubTab(getFirstAllowedSettingsTab(currentUser));
    }
    setModuleDeepLink(null);
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleOpenPayslip = (empId: string, year?: number, month?: number) => {
    if (!currentUser || !canAccessNavTab(currentUser, 'salary-slip')) return;
    if (
      typeof year === 'number' &&
      typeof month === 'number' &&
      (year !== selectedYear || month !== selectedMonth)
    ) {
      setSelectedYear(year);
      setSelectedMonth(month);
    }
    setPayslipEmpId(empId);
    setActiveTab('salary-slip');
  };

  const handleNavigateModule = (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => {
    if (!currentUser || !canAccessNavTab(currentUser, link.tab)) return;
    deepLinkNonceRef.current += 1;
    setModuleDeepLink({...link, nonce: deepLinkNonceRef.current});
    setActiveTab(link.tab);
    setMobileMenuOpen(false);
  };

  const handleSignOut = useCallback(
    async (reason: 'user' | 'idle' = 'user') => {
      setReauthQueue((prev) => {
        prev.forEach((item) => item.resolve(null));
        return [];
      });
      setIdleCountdownSeconds(null);
      inIdleWarningRef.current = false;
      await logoutCurrentSession(reason);
      if (reason === 'idle') {
        const currentLang = data?.settings.language || authStatus.language || 'en';
        setLogoutNotice(
          currentLang === 'en'
            ? 'You were automatically signed out due to inactivity.'
            : 'দীর্ঘ সময় কোনো কার্যক্রম না থাকায় নিরাপত্তার স্বার্থে স্বয়ংক্রিয়ভাবে লগআউট করা হয়েছে।'
        );
      } else {
        setLogoutNotice('');
      }
      setCurrentUser(null);
      setData(null);
      setProfileEmployeeId(null);
      setSelfAccountModalOpen(false);
      lastRevisionRef.current = null;
      lastDomainRevisionsRef.current = null;
      loadedMonthKeyRef.current = null;
      loadedSectionsRef.current = new Set();
      fetchAbortRef.current?.abort();
      refreshAuthStatus();
    },
    [data?.settings.language, authStatus.language, refreshAuthStatus]
  );

  // Admin-configurable idle auto-logout monitor with 60-second countdown warning
  const configuredIdleMinutes = data?.settings.idleTimeoutMinutes ?? 15;
  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword || configuredIdleMinutes <= 0) {
      setIdleCountdownSeconds(null);
      inIdleWarningRef.current = false;
      return;
    }

    lastActivityRef.current = Date.now();
    inIdleWarningRef.current = false;
    idleSigningOutRef.current = false;
    setIdleCountdownSeconds(null);

    const totalIdleMs = configuredIdleMinutes * 60_000;
    const warningMs = Math.max(0, totalIdleMs - 60_000);

    let lastRecorded = 0;
    const recordActivity = () => {
      if (inIdleWarningRef.current || idleSigningOutRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastRecorded >= 500) {
        lastRecorded = nowMs;
        lastActivityRef.current = nowMs;
      }
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    for (const ev of activityEvents) {
      window.addEventListener(ev, recordActivity, {passive: true});
    }

    const timer = window.setInterval(() => {
      if (idleSigningOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= totalIdleMs) {
        idleSigningOutRef.current = true;
        handleSignOut('idle');
      } else if (elapsed >= warningMs) {
        const remaining = Math.max(1, Math.ceil((totalIdleMs - elapsed) / 1000));
        inIdleWarningRef.current = true;
        setIdleCountdownSeconds(remaining);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      for (const ev of activityEvents) {
        window.removeEventListener(ev, recordActivity);
      }
    };
  }, [currentUser, configuredIdleMinutes, handleSignOut]);

  const handleStaySignedIn = () => {
    lastActivityRef.current = Date.now();
    inIdleWarningRef.current = false;
    setIdleCountdownSeconds(null);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <div className="h-5 w-40 rounded bg-slate-200 animate-pulse" />
          <div className="h-4 w-full rounded bg-slate-100 animate-pulse" />
          <div className="h-10 w-full rounded-lg bg-slate-100 animate-pulse" />
        </div>
      </div>
    );
  }

  if (authError && !currentUser) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
          <p className="text-sm font-medium text-rose-800">{authError}</p>
          <button
            type="button"
            onClick={() => refreshAuthStatus(true)}
            className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700"
          >
            {isEn ? 'Try Again' : 'পুনরায় চেষ্টা করুন'}
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGateView
        needsSetup={authStatus.needsSetup}
        factoryName={authStatus.factoryName}
        initialLanguage={authStatus.language}
        noticeMessage={logoutNotice}
        onAuthenticated={(user) => {
          setLogoutNotice('');
          const parsedHash = parseRouteHash();
          const targetTab =
            parsedHash.tab && canAccessNavTab(user, parsedHash.tab)
              ? parsedHash.tab
              : getFirstAllowedNavTab(user);
          const targetSettingsTab =
            parsedHash.settingsTab && canAccessSettingsTab(user, parsedHash.settingsTab)
              ? parsedHash.settingsTab
              : getFirstAllowedSettingsTab(user);
          setCurrentUser(user);
          setActiveTab(targetTab);
          setSettingsSubTab(targetSettingsTab);
          if (parsedHash.empId) {
            setPayslipEmpId(parsedHash.empId);
          }
        }}
      />
    );
  }

  if (currentUser.mustChangePassword) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-6">
        <Suspense fallback={null}>
          <ChangePasswordModal
            open={true}
            forced={true}
            username={currentUser.username}
            currentUser={currentUser}
            language={lang}
            onClose={() => {}}
            onPasswordChanged={(_newToken, updatedUser) => {
              setCurrentUser(updatedUser);
              setActiveTab(getFirstAllowedNavTab(updatedUser));
              setSettingsSubTab(getFirstAllowedSettingsTab(updatedUser));
            }}
            onUserUpdated={(updatedUser) => {
              setCurrentUser(updatedUser);
            }}
            onSignOut={() => handleSignOut('user')}
          />
        </Suspense>
      </div>
    );
  }

  const effectivePermissions = resolveEffectivePermissions(currentUser);
  const roleLabel = getRoleDisplayLabel(currentUser, isEn);
  const deptScopeCount = Array.isArray(currentUser.allowedDepartments)
    ? currentUser.allowedDepartments.length
    : 0;
  const deptScopeText =
    deptScopeCount > 0
      ? isEn
        ? `${deptScopeCount} ${deptScopeCount === 1 ? 'Dept' : 'Depts'}`
        : `${deptScopeCount}টি ডিপার্টমেন্ট`
      : '';

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-slate-50 text-slate-900 print:block print:min-h-0 print:overflow-visible print:bg-white">
      <AppSidebar
        mobileMenuOpen={mobileMenuOpen}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        factoryLogo={data?.settings.factoryLogo}
        factoryName={data?.settings.factoryName}
        navGroups={navGroups}
        expandedNavGroups={expandedNavGroups}
        onToggleNavGroup={toggleNavGroup}
        activeTab={activeTab}
        onSelectNav={handleSelectNav}
        currentUser={currentUser}
        roleLabel={roleLabel}
        deptScopeText={deptScopeText}
        lang={lang}
      />

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip print:block print:overflow-visible">
        <AppHeader
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          title={(lang === 'en' ? currentNav?.labelEn : currentNav?.labelBn) || ''}
          activeTab={activeTab}
          settingsSubTab={settingsSubTab}
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          selectedYear={selectedYear}
          onChangeYear={setSelectedYear}
          monthConfig={data?.monthConfig}
          currentUser={currentUser}
          onOpenMonthlySettings={() => {
            setActiveTab('settings');
            setSettingsSubTab('monthly');
          }}
          syncStatus={syncStatus}
          lastSyncTime={lastSyncTime}
          onRefreshSync={() => checkSyncRevision(true)}
          lang={lang}
          langSaving={langSaving}
          onToggleLanguage={handleToggleLanguage}
          onOpenAccountModal={() => setSelfAccountModalOpen(true)}
          roleLabel={roleLabel}
          deptScopeText={deptScopeText}
          onSignOut={() => handleSignOut('user')}
        />

        {/* Main Viewport */}
        <main
          className={
            profileOverlaySubView === 'attendance'
              ? 'flex-1 p-4 sm:p-6 print:p-0 no-print'
              : 'flex-1 p-4 sm:p-6 print:p-0'
          }
        >
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
              <p className="text-sm font-medium text-rose-800">{error}</p>
              <button
                type="button"
                onClick={() => fetchData()}
                className="mt-3 rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700"
              >
                {isEn ? 'Try Again' : 'পুনরায় চেষ্টা করুন'}
              </button>
            </div>
          ) : loading && !data ? (
            <div className="space-y-4">
              <div className="h-32 rounded-xl border border-slate-200 bg-white animate-pulse" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
                ))}
              </div>
            </div>
          ) : data ? (
            <>
              {onboardingBanner && (
                <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 no-print">
                  <span>{onboardingBanner}</span>
                  <button
                    type="button"
                    onClick={() => setOnboardingBanner('')}
                    className="rounded-md p-1 text-emerald-700 hover:bg-emerald-100"
                    aria-label={isEn ? 'Dismiss notification' : 'বিজ্ঞপ্তি বন্ধ করুন'}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              <AppErrorBoundary key={activeTab} scope="module" language={lang}>
              <Suspense
                fallback={
                  <div className="flex min-h-[320px] items-center justify-center rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
                      <RefreshCw className="h-4 w-4 animate-spin text-teal-700" />
                      <span>{isEn ? 'Loading module...' : 'পেজ লোড হচ্ছে...'}</span>
                    </div>
                  </div>
                }
              >
              {activeTab === 'dashboard' && canAccessNavTab(currentUser, 'dashboard') && (
                <DashboardView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  monthConfig={data.monthConfig}
                  attendance={data.attendance}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  salaryRows={salaryRows}
                  userRole={currentUser.role}
                  currentUser={currentUser}
                  revision={data.revision || 0}
                  onNavigate={handleSelectNav}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'employees' && canAccessNavTab(currentUser, 'employees') && (
                <EmployeeManagementView
                  settings={effectiveSettings || data.settings}
                  departments={data.departments}
                  designations={data.designations || []}
                  salaryGrades={data.salaryGrades || []}
                  shifts={data.shifts || []}
                  paymentMethods={data.paymentMethods || []}
                  employees={data.employees}
                  defaultYear={selectedYear}
                  defaultMonth={selectedMonth}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'employees', 'manage')
                  }
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                  onOpenPayslip={canAccessNavTab(currentUser, 'salary-slip') ? handleOpenPayslip : undefined}
                  onOpenLeaves={
                    canAccessNavTab(currentUser, 'leaves')
                      ? () => handleSelectNav('leaves')
                      : undefined
                  }
                  onOpenLoans={
                    canAccessNavTab(currentUser, 'loans')
                      ? () => handleSelectNav('loans')
                      : undefined
                  }
                  onOpenIncrements={
                    canAccessNavTab(currentUser, 'increments')
                      ? () => handleSelectNav('increments')
                      : undefined
                  }
                  onOpenSettlements={
                    canAccessNavTab(currentUser, 'settlements')
                      ? () => handleSelectNav('settlements')
                      : undefined
                  }
                />
              )}
              {activeTab === 'attendance' && canAccessNavTab(currentUser, 'attendance') && (
                <AttendanceView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  monthConfig={data.monthConfig}
                  attendance={data.attendance}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  leaveRequests={data.leaveRequests || []}
                  leaveTypes={data.leaveTypes || []}
                  salaryRows={salaryRows}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'attendance', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'attendance' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onNavigateToSettings={(subTab) => {
                    if (canAccessSettingsTab(currentUser, subTab)) {
                      setSettingsSubTab(subTab);
                      setActiveTab('settings');
                    }
                  }}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                  onOpenLeaves={
                    canAccessNavTab(currentUser, 'leaves')
                      ? () => handleSelectNav('leaves')
                      : undefined
                  }
                  onOpenRoster={
                    canAccessNavTab(currentUser, 'roster')
                      ? () => handleNavigateModule({tab: 'roster', subTab: 'roster', employeeId: ''})
                      : undefined
                  }
                />
              )}
              {activeTab === 'roster' && canAccessNavTab(currentUser, 'roster') && (
                <RosterShiftModuleView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  departments={data.departments}
                  monthConfig={data.monthConfig}
                  attendance={data.attendance}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  canManageRoster={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'attendance', 'manage')
                  }
                  canManageShifts={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'organization', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'roster' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onNavigateToSettings={(subTab) => {
                    if (canAccessSettingsTab(currentUser, subTab)) {
                      setSettingsSubTab(subTab);
                      setActiveTab('settings');
                    }
                  }}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'leaves' && canAccessNavTab(currentUser, 'leaves') && (
                <LeaveManagementView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  selectedYear={selectedYear}
                  quota={
                    data.leaveQuota || {
                      year: selectedYear,
                      annualQuota: 18,
                      casualQuota: 10,
                      sickQuota: 14,
                    }
                  }
                  requests={data.leaveRequests || []}
                  balances={data.leaveBalances || []}
                  leaveTypes={data.leaveTypes || []}
                  leaveCredits={data.leaveCredits || []}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'leaves', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'leaves' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'ot' && canAccessNavTab(currentUser, 'ot') && (
                <OtManagementView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  adjustments={data.adjustments}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'overtime', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'ot' ? moduleDeepLink : null}
                  revision={data.revision || 0}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'bonus' && canAccessNavTab(currentUser, 'bonus') && (
                <BonusManagementView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  adjustments={data.adjustments}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'bonus', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'bonus' ? moduleDeepLink : null}
                  revision={data.revision || 0}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'loans' && canAccessNavTab(currentUser, 'loans') && (
                <LoanManagementView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  monthConfig={data.monthConfig}
                  loans={data.loans || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'loans', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'loans' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'increments' && canAccessNavTab(currentUser, 'increments') && (
                <IncrementManagementView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  departments={data.departments}
                  designations={data.designations}
                  salaryGrades={data.salaryGrades || []}
                  increments={data.increments || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'increments', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'increments' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'adjustments' && canAccessNavTab(currentUser, 'adjustments') && (
                <PayrollAdjustmentsModuleView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  employees={data.employees}
                  salaryRows={salaryRows}
                  recurringItems={data.recurringItems || []}
                  salaryArrears={data.salaryArrears || []}
                  pfLedger={data.pfLedger || []}
                  tdsChallans={data.tdsChallans || []}
                  settlements={data.settlements || []}
                  canManagePayroll={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'payroll', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'adjustments' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'settlements' && canAccessNavTab(currentUser, 'settlements') && (
                <SettlementManagementView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  settlements={data.settlements || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'settlements', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'settlements' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'salary-sheet' && canAccessNavTab(currentUser, 'salary-sheet') && (
                <SalarySheetView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  employees={data.employees}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  paymentMethods={data.paymentMethods || []}
                  recurringItems={data.recurringItems || []}
                  salaryArrears={data.salaryArrears || []}
                  pfLedger={data.pfLedger || []}
                  tdsChallans={data.tdsChallans || []}
                  settlements={data.settlements || []}
                  canManagePayroll={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'payroll', 'manage')
                  }
                  canManageTdsChallans={
                    (currentUser.role === 'admin' ||
                      hasModulePermission(effectivePermissions, 'payroll', 'manage')) &&
                    (!currentUser.allowedDepartments || currentUser.allowedDepartments.length === 0)
                  }
                  deepLink={moduleDeepLink?.tab === 'salary-sheet' ? moduleDeepLink : null}
                  revision={data.revision || 0}
                  onNavigateModule={handleNavigateModule}
                  onRefresh={fetchData}
                  onOpenPayslip={handleOpenPayslip}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'salary-slip' && canAccessNavTab(currentUser, 'salary-slip') && (
                <SalarySlipView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  paymentMethods={data.paymentMethods || []}
                  companyPaymentAccounts={data.companyPaymentAccounts || []}
                  disbursements={data.disbursements || []}
                  leaveBalances={data.leaveBalances || []}
                  loans={data.loans || []}
                  recurringItems={data.recurringItems || []}
                  salaryArrears={data.salaryArrears || []}
                  pfLedger={data.pfLedger || []}
                  initialEmployeeId={payslipEmpId}
                  revision={data.revision || 0}
                  onRequestPrintAllData={handleRequestSalarySlipPrintAll}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'disbursement' && canAccessNavTab(currentUser, 'disbursement') && (
                <DisbursementModuleView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  shifts={data.shifts || []}
                  rosterEntries={data.rosterEntries || []}
                  paymentMethods={data.paymentMethods || []}
                  companyPaymentAccounts={data.companyPaymentAccounts || []}
                  disbursements={data.disbursements || []}
                  canManage={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'payroll', 'manage') ||
                    hasModulePermission(effectivePermissions, 'reports', 'manage')
                  }
                  deepLink={moduleDeepLink?.tab === 'disbursement' ? moduleDeepLink : null}
                  revision={data.revision || 0}
                  onRefresh={fetchData}
                  onNavigateToSettings={(subTab) => {
                    if (canAccessSettingsTab(currentUser, subTab)) {
                      setSettingsSubTab(subTab);
                      setActiveTab('settings');
                    }
                  }}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'pf-tax' && canAccessNavTab(currentUser, 'pf-tax') && (
                <PfTaxModuleView
                  settings={effectiveSettings || data.settings}
                  monthConfig={data.monthConfig}
                  employees={data.employees}
                  salaryRows={salaryRows}
                  recurringItems={data.recurringItems || []}
                  salaryArrears={data.salaryArrears || []}
                  pfLedger={data.pfLedger || []}
                  tdsChallans={data.tdsChallans || []}
                  settlements={data.settlements || []}
                  canManagePayroll={
                    currentUser.role === 'admin' ||
                    hasModulePermission(effectivePermissions, 'payroll', 'manage')
                  }
                  canManageTdsChallans={
                    (currentUser.role === 'admin' ||
                      hasModulePermission(effectivePermissions, 'payroll', 'manage')) &&
                    (!currentUser.allowedDepartments || currentUser.allowedDepartments.length === 0)
                  }
                  deepLink={moduleDeepLink?.tab === 'pf-tax' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'reports' && canAccessNavTab(currentUser, 'reports') && (
                <ReportsView
                  settings={effectiveSettings || data.settings}
                  employees={data.employees}
                  monthConfig={data.monthConfig}
                  salaryRows={salaryRows}
                  salaryGrades={data.salaryGrades || []}
                  shifts={data.shifts || []}
                  paymentMethods={data.paymentMethods || []}
                  companyPaymentAccounts={data.companyPaymentAccounts || []}
                  disbursements={data.disbursements || []}
                  loans={data.loans || []}
                  leaveBalances={data.leaveBalances || []}
                  leaveRequests={data.leaveRequests || []}
                  increments={data.increments || []}
                  settlements={data.settlements || []}
                  recurringItems={data.recurringItems || []}
                  salaryArrears={data.salaryArrears || []}
                  pfLedger={data.pfLedger || []}
                  tdsChallans={data.tdsChallans || []}
                  employeeDocumentSummary={data.employeeDocumentSummary || []}
                  userRole={currentUser.role}
                  currentUser={currentUser}
                  deepLink={moduleDeepLink?.tab === 'reports' ? moduleDeepLink : null}
                  onRefresh={fetchData}
                  onNavigateToSettings={(subTab) => {
                    if (canAccessSettingsTab(currentUser, subTab)) {
                      setSettingsSubTab(subTab);
                      setActiveTab('settings');
                    }
                  }}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                />
              )}
              {activeTab === 'settings' && canAccessNavTab(currentUser, 'settings') && (
                <SettingsView
                  settings={effectiveSettings || data.settings}
                  departments={data.departments}
                  designations={data.designations || []}
                  salaryGrades={data.salaryGrades || []}
                  paymentMethods={data.paymentMethods || []}
                  companyPaymentAccounts={data.companyPaymentAccounts || []}
                  shifts={data.shifts || []}
                  employees={data.employees || []}
                  monthConfig={data.monthConfig}
                  auditLogs={data.auditLogs}
                  initialTab={settingsSubTab}
                  selectedYear={selectedYear}
                  selectedMonth={selectedMonth}
                  userRole={currentUser.role}
                  currentUser={currentUser}
                  onChangeMonthYear={(y, m) => {
                    setSelectedYear(y);
                    setSelectedMonth(m);
                  }}
                  onRefresh={fetchData}
                  onGoToBackup={() => handleSelectNav('backup')}
                  onOpenEmployeeProfile={setProfileEmployeeId}
                  onTabChange={setSettingsSubTab}
                  onCurrentUserUpdated={(updatedUser) => setCurrentUser(updatedUser)}
                />
              )}
              {activeTab === 'backup' && canAccessNavTab(currentUser, 'backup') && (
                <BackupRestoreView
                  settings={effectiveSettings || data.settings}
                  auditLogs={data.auditLogs}
                  onRefresh={fetchData}
                />
              )}
              </Suspense>
              </AppErrorBoundary>
            </>
          ) : null}
        </main>
      </div>

      {data && profileEmployeeId && (
        <Suspense fallback={null}>
          <GlobalEmployeeProfileOverlay
            employeeId={profileEmployeeId}
            settings={effectiveSettings || data.settings}
            employees={data.employees}
            departments={data.departments}
            designations={data.designations || []}
            salaryGrades={data.salaryGrades || []}
            shifts={data.shifts || []}
            paymentMethods={data.paymentMethods || []}
            monthConfig={data.monthConfig}
            salaryRows={salaryRows}
            adjustments={data.adjustments}
            disbursements={data.disbursements || []}
            recurringItems={data.recurringItems || []}
            salaryArrears={data.salaryArrears || []}
            pfLedger={data.pfLedger || []}
            loans={data.loans || []}
            leaveBalances={data.leaveBalances || []}
            leaveRequests={data.leaveRequests || []}
            leaveTypes={data.leaveTypes || []}
            increments={data.increments || []}
            settlements={data.settlements || []}
            defaultYear={selectedYear}
            defaultMonth={selectedMonth}
            userRole={currentUser.role}
            currentUser={currentUser}
            onClose={() => setProfileEmployeeId(null)}
            onChangeEmployeeId={setProfileEmployeeId}
            onRefresh={fetchData}
            onOpenPayslip={canAccessNavTab(currentUser, 'salary-slip') ? handleOpenPayslip : undefined}
            onSubViewChange={setProfileOverlaySubView}
            onNavigateTab={(tab) => {
              if (canAccessNavTab(currentUser, tab)) {
                handleSelectNav(tab);
              }
            }}
            onNavigateModule={handleNavigateModule}
          />
        </Suspense>
      )}

      {selfAccountModalOpen && currentUser.id > 0 && (
        <Suspense fallback={null}>
          <UnifiedUserAccountModal
            open={true}
            language={lang}
            currentUser={currentUser}
            targetUser={currentUser}
            initialTab="security"
            onClose={() => setSelfAccountModalOpen(false)}
            onCurrentUserUpdated={(updatedUser) => setCurrentUser(updatedUser)}
            onSignOut={() => handleSignOut('user')}
          />
        </Suspense>
      )}

      {Boolean(activeReauthRequest) && (
        <Suspense fallback={null}>
          <ReauthModal
            open={true}
            language={lang}
            username={currentUser.username}
            requires2fa={Boolean(currentUser.totpEnabled)}
            freshRequired={Boolean(activeReauthRequest?.freshRequired)}
            actionLabel={activeReauthRequest?.actionLabel}
            onCancel={() => {
              setReauthQueue((prev) => {
                if (prev.length === 0) return prev;
                prev[0].resolve(null);
                return prev.slice(1);
              });
            }}
            onVerified={(result) => {
              setReauthQueue((prev) => {
                if (prev.length === 0) return prev;
                prev[0].resolve(result);
                return prev.slice(1);
              });
            }}
          />
        </Suspense>
      )}

      {idleCountdownSeconds !== null && (
        <SessionTimeoutModal
          countdownSeconds={idleCountdownSeconds}
          isEn={isEn}
          onSignOutNow={() => handleSignOut('idle')}
          onStaySignedIn={handleStaySignedIn}
        />
      )}

      {Boolean(data?.onboarding?.needsOnboardingChoice) && (
        <Suspense fallback={null}>
          <CleanInstallOnboardingModal
            open={true}
            language={lang}
            demoDbAvailable={Boolean(data?.onboarding?.demoDbAvailable)}
            onCompleted={async (_choice, msgText) => {
              setOnboardingBanner(msgText);
              toast.success(msgText);
              loadedMonthKeyRef.current = null;
              loadedSectionsRef.current = new Set();
              await fetchData();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
