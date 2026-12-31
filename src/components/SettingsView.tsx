import {
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  Check,
  Clock,
  CreditCard,
  Database,
  Edit2,
  Info,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
  apiFetch,
  canAccessNavTab,
  canAccessSettingsTab,
  getFirstAllowedSettingsTab,
} from '../utils/authClient';
import {compressImageToDataUrl} from '../utils/imageCompression';
import {useToast} from './ToastProvider';
import {
  BENGALI_WEEKDAYS,
  CURRENCY_OPTIONS,
  ENGLISH_WEEKDAYS,
  formatBDT,
  formatMonthLabel,
  getCurrencySymbol,
  setActiveCustomCurrencySymbol,
} from '../shared/formatters';
import {
  calculateGrossSalary,
  type AppLanguage,
  type AppSettings,
  type AuditLog,
  type AuthUser,
  type CompanyPaymentAccount,
  type DeductionBasis,
  type Department,
  type Designation,
  type Employee,
  type HolidayOtMode,
  type MonthConfig,
  type OtFormulaMode,
  type PayableDaysMode,
  type PaymentMethodDefinition,
  type SalaryGrade,
  type ShiftDefinition,
  type StaffCategory,
  type UserRole,
} from '../shared/payrollEngine';
import ConfirmDialog from './ConfirmDialog';
import MonthlySalarySettingsView from './MonthlySalarySettingsView';
import SettingsBankingTab from './SettingsBankingTab';
import SettingsComplianceTab from './SettingsComplianceTab';
import SettingsShiftsTab from './SettingsShiftsTab';
import UserManagementTab from './UserManagementTab';

export type SettingsTab =
  | 'general'
  | 'payroll-defaults'
  | 'monthly'
  | 'shifts'
  | 'departments'
  | 'designations'
  | 'grades'
  | 'banking'
  | 'users';

interface SettingsViewProps {
  settings: AppSettings;
  departments: Department[];
  designations?: Designation[];
  salaryGrades: SalaryGrade[];
  paymentMethods?: PaymentMethodDefinition[];
  companyPaymentAccounts?: CompanyPaymentAccount[];
  monthConfig: MonthConfig;
  auditLogs: AuditLog[];
  shifts?: ShiftDefinition[];
  employees?: Employee[];
  initialTab?: SettingsTab;
  selectedYear: number;
  selectedMonth: number;
  userRole?: UserRole;
  currentUser?: AuthUser | null;
  onChangeMonthYear: (year: number, month: number) => void;
  onRefresh: () => Promise<void>;
  onGoToBackup: () => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
  onTabChange?: (tab: SettingsTab) => void;
  onCurrentUserUpdated?: (updatedUser: AuthUser) => void;
}

interface GradeFormState {
  category: StaffCategory;
  gradeName: string;
  designationHint: string;
  basicSalary: string;
  houseRent: string;
  medicalAllowance: string;
  transportAllowance: string;
  otherAllowance: string;
  sortOrder: string;
}

const emptyGradeForm = (category: StaffCategory, nextSortOrder: number): GradeFormState => ({
  category,
  gradeName: '',
  designationHint: '',
  basicSalary: category === 'officer' ? '15000' : category === 'staff' ? '9000' : '7400',
  houseRent: category === 'officer' ? '7500' : category === 'staff' ? '4500' : '3700',
  medicalAllowance: '750',
  transportAllowance: category === 'officer' ? '750' : '450',
  otherAllowance: '1250',
  sortOrder: String(nextSortOrder),
});

export default function SettingsView({
  settings,
  departments,
  designations = [],
  salaryGrades,
  paymentMethods = [],
  companyPaymentAccounts = [],
  monthConfig,
  auditLogs,
  shifts = [],
  employees = [],
  initialTab = 'general',
  selectedYear,
  selectedMonth,
  userRole = 'admin',
  currentUser = null,
  onChangeMonthYear,
  onRefresh,
  onGoToBackup,
  onOpenEmployeeProfile,
  onTabChange,
  onCurrentUserUpdated,
}: SettingsViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency, settings.currencySymbol);

  const effectiveUser = currentUser || userRole;
  const fallbackTab: SettingsTab = getFirstAllowedSettingsTab(effectiveUser);
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    canAccessSettingsTab(effectiveUser, initialTab) ? initialTab : fallbackTab
  );

  const prevInitialTabRef = useRef<SettingsTab>(initialTab);
  useEffect(() => {
    if (prevInitialTabRef.current !== initialTab) {
      prevInitialTabRef.current = initialTab;
      if (initialTab && canAccessSettingsTab(effectiveUser, initialTab)) {
        setActiveTab(initialTab);
      }
    }
  }, [initialTab, effectiveUser]);

  useEffect(() => {
    if (!canAccessSettingsTab(effectiveUser, activeTab)) {
      setActiveTab(fallbackTab);
    }
  }, [effectiveUser, fallbackTab, activeTab]);

  const handleSelectSettingsTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const [form, setForm] = useState<AppSettings>(settings);
  const formCurrSym = getCurrencySymbol(form.currency || settings.currency, form.currencySymbol ?? settings.currencySymbol);
  const [isCustomCurrency, setIsCustomCurrency] = useState<boolean>(
    () => !CURRENCY_OPTIONS.some((c) => c.code === (settings.currency || 'BDT').toUpperCase())
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [defaultsSaving, setDefaultsSaving] = useState(false);
  const [defaultsMsg, setDefaultsMsg] = useState('');
  const [defaultsError, setDefaultsError] = useState('');
  const [applyDefaultsToActiveMonth, setApplyDefaultsToActiveMonth] = useState(false);
  const activeMonthLabel = formatMonthLabel(selectedYear, selectedMonth, settings.language);

  // Department management state
  const [newDeptName, setNewDeptName] = useState('');
  const [deptSaving, setDeptSaving] = useState(false);
  const [deptMsg, setDeptMsg] = useState('');
  const [deptError, setDeptError] = useState('');
  const [editingDeptId, setEditingDeptId] = useState<number | null>(null);
  const [editingDeptName, setEditingDeptName] = useState('');
  const [deleteDeptTarget, setDeleteDeptTarget] = useState<Department | null>(null);
  const [deletingDept, setDeletingDept] = useState(false);

  // Designation management state
  const [newDesigName, setNewDesigName] = useState('');
  const [desigSaving, setDesigSaving] = useState(false);
  const [desigMsg, setDesigMsg] = useState('');
  const [desigError, setDesigError] = useState('');
  const [editingDesigId, setEditingDesigId] = useState<number | null>(null);
  const [editingDesigName, setEditingDesigName] = useState('');
  const [deleteDesigTarget, setDeleteDesigTarget] = useState<Designation | null>(null);
  const [deletingDesig, setDeletingDesig] = useState(false);

  // Salary Grade (Labour Law Divisions) management state
  const [activeDivision, setActiveDivision] = useState<StaffCategory>('worker');
  const [gradeMsg, setGradeMsg] = useState('');
  const [gradeError, setGradeError] = useState('');
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [editingGrade, setEditingGrade] = useState<SalaryGrade | null>(null);
  const [gradeForm, setGradeForm] = useState<GradeFormState>(() => emptyGradeForm('worker', 1));
  const [gradeFormError, setGradeFormError] = useState('');
  const [gradeSaving, setGradeSaving] = useState(false);
  const [deleteGradeTarget, setDeleteGradeTarget] = useState<SalaryGrade | null>(null);
  const [deletingGrade, setDeletingGrade] = useState(false);
  const [syncGradeTarget, setSyncGradeTarget] = useState<SalaryGrade | null>(null);
  const [syncingGrade, setSyncingGrade] = useState(false);
  const [resetGazetteOpen, setResetGazetteOpen] = useState(false);
  const [resettingGazette, setResettingGazette] = useState(false);

  const toast = useToast();
  useEffect(() => {
    setForm(settings);
    setIsCustomCurrency(
      !CURRENCY_OPTIONS.some((c) => c.code === (settings.currency || 'BDT').toUpperCase())
    );
  }, [settings]);

  useEffect(() => {
    const ok = message || defaultsMsg || deptMsg || desigMsg || gradeMsg;
    if (ok) toast.success(ok);
  }, [message, defaultsMsg, deptMsg, desigMsg, gradeMsg, toast]);

  useEffect(() => {
    const err = errorMsg || defaultsError || deptError || desigError || gradeError;
    if (err) toast.error(err);
  }, [errorMsg, defaultsError, deptError, desigError, gradeError, toast]);

  const workerGradesCount = useMemo(
    () => salaryGrades.filter((g) => g.category === 'worker').length,
    [salaryGrades]
  );
  const staffGradesCount = useMemo(
    () => salaryGrades.filter((g) => g.category === 'staff').length,
    [salaryGrades]
  );
  const officerGradesCount = useMemo(
    () => salaryGrades.filter((g) => g.category === 'officer').length,
    [salaryGrades]
  );
  const visibleGrades = useMemo(
    () =>
      salaryGrades
        .filter((g) => g.category === activeDivision)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
    [salaryGrades, activeDivision]
  );

  const previewGradeGross = calculateGrossSalary({
    basicSalary: Number(gradeForm.basicSalary) || 0,
    houseRent: Number(gradeForm.houseRent) || 0,
    medicalAllowance: Number(gradeForm.medicalAllowance) || 0,
    transportAllowance: Number(gradeForm.transportAllowance) || 0,
    otherAllowance: Number(gradeForm.otherAllowance) || 0,
  });

  const toggleHoliday = (dayIdx: number) => {
    setForm((prev) => {
      const exists = prev.defaultWeeklyHolidays.includes(dayIdx);
      return {
        ...prev,
        defaultWeeklyHolidays: exists
          ? prev.defaultWeeklyHolidays.filter((d) => d !== dayIdx)
          : [...prev.defaultWeeklyHolidays, dayIdx].sort(),
      };
    });
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const result = await compressImageToDataUrl(file, {
        maxDimension: 420,
        quality: 0.82,
        maxOriginalBytes: 5_000_000,
      });
      setForm((prev) => ({...prev, factoryLogo: result.dataUrl}));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to process company logo image.'
            : 'কোম্পানির লোগো প্রক্রিয়াকরণ করা যায়নি।'
      );
    }
  };

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    setMessage('');
    setErrorMsg('');

    if (!form.factoryName.trim()) {
      setErrorMsg(isEn ? 'Company / Factory name is required.' : 'প্রতিষ্ঠানের নাম অবশ্যই দিতে হবে।');
      return;
    }
    const cleanCurrency = (form.currency || '').trim().toUpperCase();
    if (!cleanCurrency) {
      setErrorMsg(isEn ? 'Please enter a valid currency code (e.g., BDT, USD).' : 'সঠিক কারেন্সি কোড লিখুন।');
      return;
    }

    setSaving(true);
    try {
      const payload: AppSettings = {
        ...settings,
        factoryName: form.factoryName.trim(),
        factoryAddress: form.factoryAddress,
        factoryLogo: form.factoryLogo,
        currency: cleanCurrency,
        currencySymbol: (form.currencySymbol || '').trim(),
        language: form.language,
      };
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Failed to save company preferences.' : 'প্রতিষ্ঠানের তথ্য সংরক্ষণ ব্যর্থ হয়েছে।'));
        return;
      }
      setActiveCustomCurrencySymbol(payload.currencySymbol);
      setMessage(
        payload.language === 'en'
          ? 'Company profile & preferences saved successfully!'
          : 'প্রতিষ্ঠানের তথ্য, ভাষা ও মুদ্রা সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে!'
      );
      await onRefresh();
    } catch {
      setErrorMsg(
        isEn
          ? 'Could not connect to the server while saving company preferences.'
          : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হওয়ায় তথ্য সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSavePayrollDefaults = async (e: FormEvent) => {
    e.preventDefault();
    setDefaultsMsg('');
    setDefaultsError('');

    if (
      form.regularOtRate < 0 ||
      form.holidayOtRate < 0 ||
      form.holidayOtMultiplier < 0 ||
      form.defaultAttendanceBonus < 0 ||
      !Number.isFinite(form.defaultAttendanceBonus)
    ) {
      setDefaultsError(
        isEn
          ? 'Rates, multipliers, or bonuses cannot be negative.'
          : 'রেট, গুণিতক বা বোনাস ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    setDefaultsSaving(true);
    try {
      const payload: AppSettings = {
        ...settings,
        defaultWeeklyHolidays: form.defaultWeeklyHolidays,
        otFormulaMode: form.otFormulaMode,
        regularOtRate: form.regularOtRate,
        holidayOtMode: form.holidayOtMode,
        holidayOtMultiplier: form.holidayOtMultiplier,
        holidayOtRate: form.holidayOtRate,
        payableDaysMode: form.payableDaysMode,
        customPayableDays: form.customPayableDays,
        deductionBasis: form.deductionBasis,
        defaultAttendanceBonus: form.defaultAttendanceBonus,
        attendanceDeductionEnabled: form.attendanceDeductionEnabled,
      };
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDefaultsError(data.error || (isEn ? 'Failed to save payroll defaults.' : 'ডিফল্ট পেরোল নিয়ম সংরক্ষণ ব্যর্থ হয়েছে।'));
        return;
      }

      if (applyDefaultsToActiveMonth && !monthConfig.isLocked) {
        const mcRes = await apiFetch('/api/month-config', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            year: selectedYear,
            month: selectedMonth,
            weeklyHolidays: form.defaultWeeklyHolidays,
            regularOtRate: form.regularOtRate,
            holidayOtRate: form.holidayOtRate,
            holidayOtMode: form.holidayOtMode,
            holidayOtMultiplier: form.holidayOtMultiplier,
            payableDaysMode: form.payableDaysMode,
            customPayableDays: form.customPayableDays,
            attendanceDeductionEnabled: form.attendanceDeductionEnabled,
            deductionBasis: form.deductionBasis,
            otFormulaMode: form.otFormulaMode,
            defaultAttendanceBonus: form.defaultAttendanceBonus,
            syncWeeklyHolidaysToAttendance: true,
          }),
        });
        const mcData = (await mcRes.json()) as {error?: string};
        if (!mcRes.ok) {
          setDefaultsError(
            mcData.error ||
              (isEn
                ? 'Global defaults saved, but could not update active month.'
                : 'ডিফল্ট নিয়ম সংরক্ষণ হয়েছে, তবে সক্রিয় মাসে প্রয়োগ করা যায়নি।')
          );
          await onRefresh();
          return;
        }
        setApplyDefaultsToActiveMonth(false);
        setDefaultsMsg(
          isEn
            ? `Payroll defaults saved and applied to ${activeMonthLabel}!`
            : `ডিফল্ট পেরোল নিয়ম সংরক্ষণ এবং ${activeMonthLabel} মাসেও প্রয়োগ করা হয়েছে!`
        );
      } else {
        setDefaultsMsg(
          isEn
            ? 'Global payroll defaults saved! New months will inherit these rules automatically.'
            : 'ডিফল্ট পেরোল নিয়ম সফলভাবে সংরক্ষণ হয়েছে! নতুন মাসগুলোতে স্বয়ংক্রিয়ভাবে এগুলো প্রয়োগ হবে।'
        );
      }
      await onRefresh();
    } catch {
      setDefaultsError(
        isEn
          ? 'Could not connect to the server while saving payroll defaults.'
          : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হওয়ায় পেরোল নিয়ম সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setDefaultsSaving(false);
    }
  };

  const handleAddDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setDeptMsg('');
    setDeptError('');
    const trimmed = newDeptName.trim();
    if (!trimmed) {
      setDeptError(isEn ? 'Please enter a department name.' : 'ডিপার্টমেন্টের নাম লিখুন।');
      return;
    }

    setDeptSaving(true);
    try {
      const res = await apiFetch('/api/departments', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: trimmed}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDeptError(data.error || (isEn ? 'Could not add department.' : 'ডিপার্টমেন্ট যোগ করা যায়নি।'));
        return;
      }
      setNewDeptName('');
      setDeptMsg(
        isEn
          ? `New department "${trimmed}" has been added.`
          : `নতুন ডিপার্টমেন্ট "${trimmed}" যুক্ত করা হয়েছে।`
      );
      await onRefresh();
    } catch {
      setDeptError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setDeptSaving(false);
    }
  };

  const handleSaveDepartmentRename = async (deptId: number) => {
    setDeptMsg('');
    setDeptError('');
    const trimmed = editingDeptName.trim();
    if (!trimmed) {
      setDeptError(isEn ? 'Department name cannot be empty.' : 'ডিপার্টমেন্টের নাম খালি রাখা যাবে না।');
      return;
    }

    setDeptSaving(true);
    try {
      const res = await apiFetch(`/api/departments/${deptId}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: trimmed}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDeptError(data.error || (isEn ? 'Could not update department.' : 'ডিপার্টমেন্ট আপডেট করা যায়নি।'));
        return;
      }
      setEditingDeptId(null);
      setEditingDeptName('');
      setDeptMsg(
        isEn
          ? `Department renamed to "${trimmed}" (including assigned employees).`
          : `ডিপার্টমেন্টের নাম "${trimmed}" হিসেবে আপডেট করা হয়েছে (যুক্ত শ্রমিকসহ)।`
      );
      await onRefresh();
    } catch {
      setDeptError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setDeptSaving(false);
    }
  };

  const handleDeleteDepartmentClick = (dept: Department) => {
    setDeptMsg('');
    setDeptError('');
    if (dept.employeeCount > 0) {
      setDeptError(
        isEn
          ? `Protection Guard: Department "${dept.name}" cannot be deleted! It currently has ${dept.employeeCount} employee(s) (Active: ${dept.activeCount}, Inactive: ${dept.inactiveCount}). Please reassign them before deleting.`
          : `সুরক্ষা গার্ড: "${dept.name}" ডিপার্টমেন্টটি ডিলিট করা যাবে না! এর অধীনে বর্তমানে ${dept.employeeCount} জন শ্রমিক (সক্রিয়: ${dept.activeCount}, নিষ্ক্রিয়: ${dept.inactiveCount}) যুক্ত আছেন। ডিলিট করতে হলে প্রথমে শ্রমিকদের অন্য ডিপার্টমেন্টে স্থানান্তর করুন।`
      );
      return;
    }
    setDeleteDeptTarget(dept);
  };

  const confirmDeleteDepartment = async () => {
    if (!deleteDeptTarget) return;
    setDeletingDept(true);
    setDeptError('');
    setDeptMsg('');
    try {
      const res = await apiFetch(`/api/departments/${deleteDeptTarget.id}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDeptError(data.error || (isEn ? 'Could not delete department.' : 'ডিপার্টমেন্ট মুছে ফেলা যায়নি।'));
        setDeleteDeptTarget(null);
        return;
      }
      setDeptMsg(
        isEn
          ? `Department "${deleteDeptTarget.name}" has been deleted.`
          : `ডিপার্টমেন্ট "${deleteDeptTarget.name}" মুছে ফেলা হয়েছে।`
      );
      setDeleteDeptTarget(null);
      await onRefresh();
    } catch {
      setDeptError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      setDeleteDeptTarget(null);
    } finally {
      setDeletingDept(false);
    }
  };

  // Designation CRUD Handlers
  const handleAddDesignation = async (e: FormEvent) => {
    e.preventDefault();
    setDesigMsg('');
    setDesigError('');
    const trimmed = newDesigName.trim();
    if (!trimmed) {
      setDesigError(isEn ? 'Please enter a designation name.' : 'পদবির নাম লিখুন।');
      return;
    }

    setDesigSaving(true);
    try {
      const res = await apiFetch('/api/designations', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: trimmed}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDesigError(data.error || (isEn ? 'Could not add designation.' : 'পদবি যোগ করা যায়নি।'));
        return;
      }
      setNewDesigName('');
      setDesigMsg(
        isEn
          ? `New designation "${trimmed}" has been added.`
          : `নতুন পদবি "${trimmed}" যুক্ত করা হয়েছে।`
      );
      await onRefresh();
    } catch {
      setDesigError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setDesigSaving(false);
    }
  };

  const handleSaveDesignationRename = async (desigId: number) => {
    setDesigMsg('');
    setDesigError('');
    const trimmed = editingDesigName.trim();
    if (!trimmed) {
      setDesigError(isEn ? 'Designation name cannot be empty.' : 'পদবির নাম খালি রাখা যাবে না।');
      return;
    }

    setDesigSaving(true);
    try {
      const res = await apiFetch(`/api/designations/${desigId}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: trimmed}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDesigError(data.error || (isEn ? 'Could not update designation.' : 'পদবি আপডেট করা যায়নি।'));
        return;
      }
      setEditingDesigId(null);
      setEditingDesigName('');
      setDesigMsg(
        isEn
          ? `Designation renamed to "${trimmed}" (including assigned staff).`
          : `পদবির নাম "${trimmed}" হিসেবে আপডেট করা হয়েছে (যুক্ত কর্মীসহ)।`
      );
      await onRefresh();
    } catch {
      setDesigError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setDesigSaving(false);
    }
  };

  const handleDeleteDesignationClick = (desig: Designation) => {
    setDesigMsg('');
    setDesigError('');
    if (desig.employeeCount > 0) {
      setDesigError(
        isEn
          ? `Protection Guard: Designation "${desig.name}" cannot be deleted! It currently has ${desig.employeeCount} employee(s) (Active: ${desig.activeCount}, Inactive: ${desig.inactiveCount}). Please reassign them before deleting.`
          : `সুরক্ষা গার্ড: "${desig.name}" পদবিটি ডিলিট করা যাবে না! এর অধীনে বর্তমানে ${desig.employeeCount} জন কর্মী (সক্রিয়: ${desig.activeCount}, নিষ্ক্রিয়: ${desig.inactiveCount}) যুক্ত আছেন। ডিলিট করতে হলে প্রথমে কর্মীদের অন্য পদবিতে স্থানান্তর করুন।`
      );
      return;
    }
    setDeleteDesigTarget(desig);
  };

  const confirmDeleteDesignation = async () => {
    if (!deleteDesigTarget) return;
    setDeletingDesig(true);
    setDesigError('');
    setDesigMsg('');
    try {
      const res = await apiFetch(`/api/designations/${deleteDesigTarget.id}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setDesigError(data.error || (isEn ? 'Could not delete designation.' : 'পদবি মুছে ফেলা যায়নি।'));
        setDeleteDesigTarget(null);
        return;
      }
      setDesigMsg(
        isEn
          ? `Designation "${deleteDesigTarget.name}" has been deleted.`
          : `পদবি "${deleteDesigTarget.name}" মুছে ফেলা হয়েছে।`
      );
      setDeleteDesigTarget(null);
      await onRefresh();
    } catch {
      setDesigError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      setDeleteDesigTarget(null);
    } finally {
      setDeletingDesig(false);
    }
  };

  // Salary Grade CRUD + Sync + Reset Handlers
  const openAddGradeModal = () => {
    const divGrades = salaryGrades.filter((g) => g.category === activeDivision);
    const maxSort = divGrades.reduce((m, g) => Math.max(m, g.sortOrder || 0), 0);
    setEditingGrade(null);
    setGradeForm(emptyGradeForm(activeDivision, maxSort + 1));
    setGradeFormError('');
    setGradeModalOpen(true);
  };

  const openEditGradeModal = (grade: SalaryGrade) => {
    setEditingGrade(grade);
    setGradeForm({
      category: grade.category,
      gradeName: grade.gradeName,
      designationHint: grade.designationHint || '',
      basicSalary: String(grade.basicSalary),
      houseRent: String(grade.houseRent),
      medicalAllowance: String(grade.medicalAllowance),
      transportAllowance: String(grade.transportAllowance),
      otherAllowance: String(grade.otherAllowance),
      sortOrder: String(grade.sortOrder || 1),
    });
    setGradeFormError('');
    setGradeModalOpen(true);
  };

  const applyGazetteAllowanceSplitToGrade = () => {
    const basic = Math.max(0, Number(gradeForm.basicSalary) || 0);
    setGradeForm((prev) => ({
      ...prev,
      houseRent: String(Math.round(basic * 0.5)),
      medicalAllowance: '750',
      transportAllowance: '450',
      otherAllowance: '1250',
    }));
  };

  const handleSaveGrade = async (e: FormEvent) => {
    e.preventDefault();
    setGradeFormError('');
    setGradeMsg('');
    setGradeError('');

    const trimmedName = gradeForm.gradeName.trim();
    if (!trimmedName) {
      setGradeFormError(isEn ? 'Grade name is required.' : 'গ্রেডের নাম অবশ্যই লিখতে হবে।');
      return;
    }

    const nums = [
      {label: isEn ? 'Basic Salary' : 'মূল বেতন', val: Number(gradeForm.basicSalary)},
      {label: isEn ? 'House Rent' : 'বাড়িভাড়া', val: Number(gradeForm.houseRent)},
      {label: isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা', val: Number(gradeForm.medicalAllowance)},
      {label: isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা', val: Number(gradeForm.transportAllowance)},
      {label: isEn ? 'Food / Other Allowance' : 'খাদ্য/অন্যান্য ভাতা', val: Number(gradeForm.otherAllowance)},
    ];
    for (const item of nums) {
      if (!Number.isFinite(item.val) || item.val < 0) {
        setGradeFormError(
          isEn ? `${item.label} cannot be negative.` : `${item.label} ঋণাত্মক হতে পারবে না।`
        );
        return;
      }
    }

    setGradeSaving(true);
    try {
      const payload = {
        category: gradeForm.category,
        gradeName: trimmedName,
        designationHint: gradeForm.designationHint.trim(),
        basicSalary: Number(gradeForm.basicSalary) || 0,
        houseRent: Number(gradeForm.houseRent) || 0,
        medicalAllowance: Number(gradeForm.medicalAllowance) || 0,
        transportAllowance: Number(gradeForm.transportAllowance) || 0,
        otherAllowance: Number(gradeForm.otherAllowance) || 0,
        sortOrder: Math.max(1, Math.round(Number(gradeForm.sortOrder) || 1)),
      };

      const url = editingGrade ? `/api/salary-grades/${editingGrade.id}` : '/api/salary-grades';
      const method = editingGrade ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setGradeFormError(data.error || (isEn ? 'Could not save salary grade.' : 'গ্রেড সংরক্ষণ করা যায়নি।'));
        return;
      }
      setActiveDivision(gradeForm.category);
      setGradeModalOpen(false);
      setGradeMsg(
        editingGrade
          ? isEn
            ? `Salary grade "${trimmedName}" updated. Click "Sync Salaries" below if you want to apply changes to assigned employees.`
            : `"${trimmedName}" বেতন গ্রেড আপডেট করা হয়েছে। যুক্ত কর্মীদের বেতন আপডেট করতে চাইলে নিচের আপডেট বাটনে ক্লিক করুন।`
          : isEn
            ? `New salary grade "${trimmedName}" has been added.`
            : `নতুন বেতন গ্রেড "${trimmedName}" যুক্ত করা হয়েছে।`
      );
      await onRefresh();
    } catch {
      setGradeFormError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setGradeSaving(false);
    }
  };

  const confirmDeleteGrade = async () => {
    if (!deleteGradeTarget) return;
    setDeletingGrade(true);
    setGradeMsg('');
    setGradeError('');
    try {
      const res = await apiFetch(`/api/salary-grades/${deleteGradeTarget.id}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setGradeError(data.error || (isEn ? 'Could not delete grade.' : 'গ্রেড মুছে ফেলা যায়নি।'));
        setDeleteGradeTarget(null);
        return;
      }
      setGradeMsg(
        isEn
          ? `Grade "${deleteGradeTarget.gradeName}" has been deleted.`
          : `"${deleteGradeTarget.gradeName}" গ্রেডটি মুছে ফেলা হয়েছে।`
      );
      setDeleteGradeTarget(null);
      await onRefresh();
    } catch {
      setGradeError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      setDeleteGradeTarget(null);
    } finally {
      setDeletingGrade(false);
    }
  };

  const confirmSyncGradeEmployees = async () => {
    if (!syncGradeTarget) return;
    setSyncingGrade(true);
    setGradeMsg('');
    setGradeError('');
    try {
      const res = await apiFetch(`/api/salary-grades/${syncGradeTarget.id}/sync-employees`, {
        method: 'POST',
      });
      const data = (await res.json()) as {updatedCount?: number; error?: string};
      if (!res.ok) {
        setGradeError(
          data.error || (isEn ? 'Could not sync salaries for linked employees.' : 'যুক্ত শ্রমিকদের বেতন আপডেট করা যায়নি।')
        );
        setSyncGradeTarget(null);
        return;
      }
      setGradeMsg(
        isEn
          ? `Updated salaries for ${data.updatedCount ?? 0} assigned employee(s) matching grade "${syncGradeTarget.gradeName}".`
          : `"${syncGradeTarget.gradeName}" গ্রেডের নতুন বেতন কাঠামো অনুযায়ী ${data.updatedCount ?? 0} জন যুক্ত শ্রমিক/কর্মচারীর বেতন আপডেট করা হয়েছে।`
      );
      setSyncGradeTarget(null);
      await onRefresh();
    } catch {
      setGradeError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      setSyncGradeTarget(null);
    } finally {
      setSyncingGrade(false);
    }
  };

  const confirmResetGazette = async () => {
    setResettingGazette(true);
    setGradeMsg('');
    setGradeError('');
    try {
      const res = await apiFetch('/api/salary-grades/reset-defaults', {method: 'POST'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setGradeError(data.error || (isEn ? 'Could not reset default grades.' : 'ডিফল্ট গেজেট রিসেট করা যায়নি।'));
        setResetGazetteOpen(false);
        return;
      }
      setGradeMsg(
        isEn
          ? 'Default salary grades have been restored according to labor law & 2023 gazette standards.'
          : 'বাংলাদেশ শ্রম আইন ও ২০২৩ সালের গার্মেন্টস গেজেট অনুযায়ী ডিফল্ট বেতন গ্রেড পুনরায় লোড করা হয়েছে।'
      );
      setResetGazetteOpen(false);
      await onRefresh();
    } catch {
      setGradeError(isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      setResetGazetteOpen(false);
    } finally {
      setResettingGazette(false);
    }
  };

  const allSettingsTabs: Array<{
    id: SettingsTab;
    label: string;
    shortLabel: string;
    icon: typeof Sliders;
  }> = [
    {
      id: 'general',
      label: isEn ? 'Company & Preferences' : 'প্রতিষ্ঠান, ভাষা ও মুদ্রা',
      shortLabel: isEn ? 'Company & Preferences' : 'প্রতিষ্ঠান ও ভাষা',
      icon: Sliders,
    },
    {
      id: 'payroll-defaults',
      label: isEn ? 'Payroll Defaults' : 'ডিফল্ট পেরোল নিয়ম',
      shortLabel: isEn ? 'Payroll Rules' : 'পেরোল নিয়ম',
      icon: Calculator,
    },
    {
      id: 'monthly',
      label: isEn ? 'Monthly Payroll & Holidays' : 'মাসিক বেতন ও সাপ্তাহিক ছুটি',
      shortLabel: isEn ? 'Monthly & Off' : 'মাসিক ও ছুটি',
      icon: CalendarDays,
    },
    {
      id: 'shifts',
      label: isEn ? `Shifts & Schedules (${shifts.length})` : `শিফট ও সময়সূচি (${shifts.length})`,
      shortLabel: isEn ? `Shifts (${shifts.length})` : `শিফট (${shifts.length})`,
      icon: Clock,
    },
    {
      id: 'departments',
      label: isEn ? `Departments (${departments.length})` : `ডিপার্টমেন্ট (${departments.length})`,
      shortLabel: isEn ? `Depts (${departments.length})` : `ডিপার্টমেন্ট (${departments.length})`,
      icon: Building2,
    },
    {
      id: 'designations',
      label: isEn ? `Designations (${designations.length})` : `পদবি (${designations.length})`,
      shortLabel: isEn ? `Roles (${designations.length})` : `পদবি (${designations.length})`,
      icon: Briefcase,
    },
    {
      id: 'grades',
      label: isEn ? `Salary Structure (${salaryGrades.length})` : `বেতন কাঠামো (${salaryGrades.length})`,
      shortLabel: isEn ? `Grades (${salaryGrades.length})` : `গ্রেড (${salaryGrades.length})`,
      icon: Layers,
    },
    {
      id: 'banking',
      label: isEn ? 'Banking & Payment' : 'ব্যাংকিং ও পেমেন্ট',
      shortLabel: isEn ? 'Banking' : 'ব্যাংকিং',
      icon: CreditCard,
    },
    {
      id: 'users',
      label: isEn ? 'Users, Roles & Security' : 'ইউজার, রোল ও সিকিউরিটি',
      shortLabel: isEn ? 'Security' : 'সিকিউরিটি',
      icon: Users,
    },
  ];
  const settingsTabs = allSettingsTabs.filter((tab) => canAccessSettingsTab(effectiveUser, tab.id));

  const settingsGroups: Array<{
    id: string;
    label: string;
    tabs: typeof settingsTabs;
  }> = [
    {
      id: 'policies',
      label: isEn ? 'General & Rules' : 'সাধারণ ও নিয়মাবলী',
      tabs: settingsTabs.filter((t) =>
        ['general', 'payroll-defaults', 'monthly'].includes(t.id)
      ),
    },
    {
      id: 'org',
      label: isEn ? 'Workforce Structure' : 'প্রতিষ্ঠানের কাঠামো',
      tabs: settingsTabs.filter((t) =>
        ['departments', 'designations', 'grades', 'shifts'].includes(t.id)
      ),
    },
    {
      id: 'security',
      label: isEn ? 'Banking & Security' : 'ব্যাংকিং ও নিরাপত্তা',
      tabs: settingsTabs.filter((t) => ['banking', 'users'].includes(t.id)),
    },
  ].filter((g) => g.tabs.length > 0);

  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-6 lg:items-start space-y-5 lg:space-y-0">
      {/* Grouped Settings Sub-Navigation */}
      <aside className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 lg:sticky lg:top-[73px]">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isEn ? 'System Settings' : 'সিস্টেম সেটিংস'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {isEn
              ? 'Company rules, structure, banking & security.'
              : 'নিয়মাবলী, কাঠামো, ব্যাংকিং ও নিরাপত্তা।'}
          </p>
        </div>

        {/* Mobile compact 2-column grid */}
        <div
          role="tablist"
          aria-label={isEn ? 'Settings Sections' : 'সেটিংস বিভাগ'}
          className="grid grid-cols-2 gap-1.5 lg:hidden"
        >
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                title={tab.label}
                onClick={() => handleSelectSettingsTab(tab.id)}
                className={`inline-flex min-h-[38px] min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Desktop vertical grouped tablist */}
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label={isEn ? 'Settings Sections' : 'সেটিংস বিভাগ'}
          className="hidden lg:block space-y-4 border-t border-slate-100 pt-3"
        >
          {settingsGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              <div className="px-2 text-[11px] font-semibold tracking-wide text-slate-400">
                {group.label}
              </div>
              {group.tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectSettingsTab(tab.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                      isActive
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {canAccessNavTab(effectiveUser, 'backup') && (
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onGoToBackup}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isEn ? 'Shortcut: Backup & Restore' : 'শর্টকাট: ব্যাকআপ ও রিস্টোর'}
              </span>
            </button>
          </div>
        )}
      </aside>

      {/* Main Settings Content Column */}
      <div className="min-w-0 space-y-6">

      {/* Department Management Panel */}
      {activeTab === 'departments' && (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Department Management' : 'ডিপার্টমেন্ট ব্যবস্থাপনা (Department Management)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Add or rename departments. Any department with assigned active or inactive employees cannot be deleted.'
                : 'নতুন ডিপার্টমেন্ট যোগ বা নাম পরিবর্তন করুন। কোনো ডিপার্টমেন্টের অধীনে সক্রিয় বা নিষ্ক্রিয় শ্রমিক থাকলে সেটি ডিলিট করা যাবে না।'}
            </p>
          </div>
          <div className="font-mono-num text-xs font-medium text-slate-500">
            {isEn ? `Total Departments: ${departments.length}` : `মোট ডিপার্টমেন্ট: ${departments.length}টি`}
          </div>
        </div>

        {/* Add Department Form */}
        <form onSubmit={handleAddDepartment} className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            placeholder={
              isEn
                ? 'Enter new department name (e.g., Embroidery)...'
                : 'নতুন ডিপার্টমেন্টের নাম লিখুন (যেমন: Embroidery (এমব্রয়ডারি))...'
            }
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={deptSaving}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            {isEn ? 'Add Department' : 'ডিপার্টমেন্ট যোগ করুন'}
          </button>
        </form>

        {deptMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {deptMsg}
          </div>
        )}
        {deptError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{deptError}</span>
          </div>
        )}

        {/* Departments Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">{isEn ? 'Department Name' : 'ডিপার্টমেন্টের নাম'}</th>
                <th className="px-4 py-3 text-right">{isEn ? 'Assigned Staff' : 'যুক্ত শ্রমিক সংখ্যা'}</th>
                <th className="px-4 py-3">{isEn ? 'Deletion Status' : 'ডিলিট সুরক্ষা অবস্থা'}</th>
                <th className="px-4 py-3 text-right">{isEn ? 'Actions' : 'কার্যক্রম'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {departments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sm text-slate-500">
                    {isEn ? 'No departments added yet.' : 'এখনো কোনো ডিপার্টমেন্ট যুক্ত করা হয়নি।'}
                  </td>
                </tr>
              ) : (
                departments.map((dept, idx) => {
                  const isEditing = editingDeptId === dept.id;
                  const isGuarded = dept.employeeCount > 0;
                  return (
                    <tr key={dept.id} className="hover:bg-slate-50/70">
                      <td className="font-mono-num px-4 py-2.5 text-xs text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {isEditing ? (
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={editingDeptName}
                              onChange={(e) => setEditingDeptName(e.target.value)}
                              className="w-full min-w-[180px] max-w-sm rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-sm focus:outline-none"
                              autoFocus
                            />
                            {isGuarded && (
                              <div className="text-[11px] text-slate-500">
                                {isEn
                                  ? `Renaming will automatically update ${dept.employeeCount} assigned employee(s).`
                                  : `নাম পরিবর্তন করলে যুক্ত ${dept.employeeCount} জন শ্রমিকের ডিপার্টমেন্ট স্বয়ংক্রিয়ভাবে আপডেট হবে।`}
                              </div>
                            )}
                          </div>
                        ) : (
                          dept.name
                        )}
                      </td>
                      <td className="font-mono-num px-4 py-2.5 text-right text-xs text-slate-700 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {isEn ? `${dept.employeeCount} staff` : `${dept.employeeCount} জন`}
                        </span>
                        {dept.employeeCount > 0 && (
                          <span className="ml-1.5 text-slate-500">
                            {isEn
                              ? `(Active: ${dept.activeCount} · Inactive: ${dept.inactiveCount})`
                              : `(সক্রিয়: ${dept.activeCount} · নিষ্ক্রিয়: ${dept.inactiveCount})`}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        {isGuarded ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {isEn ? 'Protected (Assigned staff)' : 'সুরক্ষিত (শ্রমিক যুক্ত থাকায় ডিলিট বন্ধ)'}
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            {isEn ? 'Deletable (0 staff)' : 'ডিলিটযোগ্য (০ জন শ্রমিক)'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deptSaving}
                              onClick={() => handleSaveDepartmentRename(dept.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {isEn ? 'Save' : 'সংরক্ষণ'}
                            </button>
                            <button
                              type="button"
                              disabled={deptSaving}
                              onClick={() => {
                                setEditingDeptId(null);
                                setEditingDeptName('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <X className="h-3.5 w-3.5" />
                              {isEn ? 'Cancel' : 'বাতিল'}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setDeptMsg('');
                                setDeptError('');
                                setEditingDeptId(dept.id);
                                setEditingDeptName(dept.name);
                              }}
                              title={isEn ? 'Edit name' : 'নাম এডিট করুন'}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDepartmentClick(dept)}
                              aria-disabled={isGuarded}
                              title={
                                isGuarded
                                  ? isEn
                                    ? `Cannot delete while ${dept.employeeCount} employee(s) are assigned`
                                    : `এই ডিপার্টমেন্টে ${dept.employeeCount} জন শ্রমিক যুক্ত থাকায় ডিলিট করা যাবে না`
                                  : isEn
                                    ? 'Delete department'
                                    : 'ডিপার্টমেন্ট মুছে ফেলুন'
                              }
                              className={`rounded-lg p-1.5 transition-colors ${
                                isGuarded
                                  ? 'text-slate-300 hover:bg-amber-50 hover:text-amber-700'
                                  : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                              }`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Designation Management Panel */}
      {activeTab === 'designations' && (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Designation Management' : 'পদবি ব্যবস্থাপনা (Designation Management)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Add or rename job designations. Any designation with active or inactive employees cannot be deleted.'
                : 'নতুন পদবি যোগ বা নাম পরিবর্তন করুন। কোনো পদবির অধীনে সক্রিয় বা নিষ্ক্রিয় কর্মী থাকলে সেটি ডিলিট করা যাবে না।'}
            </p>
          </div>
          <div className="font-mono-num text-xs font-medium text-slate-500">
            {isEn ? `Total Designations: ${designations.length}` : `মোট পদবি: ${designations.length}টি`}
          </div>
        </div>

        {/* Add Designation Form */}
        <form onSubmit={handleAddDesignation} className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={newDesigName}
            onChange={(e) => setNewDesigName(e.target.value)}
            placeholder={
              isEn
                ? 'Enter new designation name (e.g., Sample Man)...'
                : 'নতুন পদবির নাম লিখুন (যেমন: Sample Man (স্যাম্পল ম্যান))...'
            }
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={desigSaving}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            {isEn ? 'Add Designation' : 'পদবি যোগ করুন'}
          </button>
        </form>

        {desigMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {desigMsg}
          </div>
        )}
        {desigError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{desigError}</span>
          </div>
        )}

        {/* Designations Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">{isEn ? 'Designation Name' : 'পদবির নাম'}</th>
                <th className="px-4 py-3 text-right">{isEn ? 'Assigned Staff' : 'যুক্ত কর্মী সংখ্যা'}</th>
                <th className="px-4 py-3">{isEn ? 'Deletion Status' : 'ডিলিট সুরক্ষা অবস্থা'}</th>
                <th className="px-4 py-3 text-right">{isEn ? 'Actions' : 'কার্যক্রম'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {designations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sm text-slate-500">
                    {isEn ? 'No designations added yet.' : 'এখনো কোনো পদবি যুক্ত করা হয়নি।'}
                  </td>
                </tr>
              ) : (
                designations.map((desig, idx) => {
                  const isEditing = editingDesigId === desig.id;
                  const isGuarded = desig.employeeCount > 0;
                  return (
                    <tr key={desig.id} className="hover:bg-slate-50/70">
                      <td className="font-mono-num px-4 py-2.5 text-xs text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {isEditing ? (
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={editingDesigName}
                              onChange={(e) => setEditingDesigName(e.target.value)}
                              className="w-full min-w-[180px] max-w-sm rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-sm focus:outline-none"
                              autoFocus
                            />
                            {isGuarded && (
                              <div className="text-[11px] text-slate-500">
                                {isEn
                                  ? `Renaming will automatically update ${desig.employeeCount} assigned employee(s).`
                                  : `নাম পরিবর্তন করলে যুক্ত ${desig.employeeCount} জন কর্মীর পদবি স্বয়ংক্রিয়ভাবে আপডেট হবে।`}
                              </div>
                            )}
                          </div>
                        ) : (
                          desig.name
                        )}
                      </td>
                      <td className="font-mono-num px-4 py-2.5 text-right text-xs text-slate-700 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {isEn ? `${desig.employeeCount} staff` : `${desig.employeeCount} জন`}
                        </span>
                        {desig.employeeCount > 0 && (
                          <span className="ml-1.5 text-slate-500">
                            {isEn
                              ? `(Active: ${desig.activeCount} · Inactive: ${desig.inactiveCount})`
                              : `(সক্রিয়: ${desig.activeCount} · নিষ্ক্রিয়: ${desig.inactiveCount})`}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        {isGuarded ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {isEn ? 'Protected (Assigned staff)' : 'সুরক্ষিত (কর্মী যুক্ত থাকায় ডিলিট বন্ধ)'}
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            {isEn ? 'Deletable (0 staff)' : 'ডিলিটযোগ্য (০ জন কর্মী)'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={desigSaving}
                              onClick={() => handleSaveDesignationRename(desig.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              {isEn ? 'Save' : 'সংরক্ষণ'}
                            </button>
                            <button
                              type="button"
                              disabled={desigSaving}
                              onClick={() => {
                                setEditingDesigId(null);
                                setEditingDesigName('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <X className="h-3.5 w-3.5" />
                              {isEn ? 'Cancel' : 'বাতিল'}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setDesigMsg('');
                                setDesigError('');
                                setEditingDesigId(desig.id);
                                setEditingDesigName(desig.name);
                              }}
                              title={isEn ? 'Edit name' : 'নাম এডিট করুন'}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDesignationClick(desig)}
                              aria-disabled={isGuarded}
                              title={
                                isGuarded
                                  ? isEn
                                    ? `Cannot delete while ${desig.employeeCount} employee(s) are assigned`
                                    : `এই পদবিতে ${desig.employeeCount} জন কর্মী যুক্ত থাকায় ডিলিট করা যাবে না`
                                  : isEn
                                    ? 'Delete designation'
                                    : 'পদবি মুছে ফেলুন'
                              }
                              className={`rounded-lg p-1.5 transition-colors ${
                                isGuarded
                                  ? 'text-slate-300 hover:bg-amber-50 hover:text-amber-700'
                                  : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                              }`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Three-Division Salary Grade Panel */}
      {activeTab === 'grades' && (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn
                  ? 'Salary Structure & Gazette Grades (Worker, Staff & Officer)'
                  : 'শ্রম আইন ও গার্মেন্টস গেজেট অনুযায়ী বেতন কাঠামো (শ্রমিক, কর্মচারী ও কর্মকর্তা)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Edit, add, or remove grades and allowances across Schedule A (Workers), Schedule B (Staff), and Officers divisions.'
                : 'তফসিল ‘ক’ (শ্রমিক), তফসিল ‘খ’ (কর্মচারী) এবং কর্মকর্তা (Officer) বিভাগের গ্রেড ও বেতন-ভাতা এডিট, যোগ বা মুছে ফেলুন।'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setResetGazetteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-600" />
              {isEn ? 'Reset Default Grades' : 'ডিফল্ট গ্রেড রিসেট'}
            </button>
            <button
              type="button"
              onClick={openAddGradeModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {isEn ? 'Add New Grade' : 'নতুন গ্রেড যোগ করুন'}
            </button>
          </div>
        </div>

        {/* Division Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setActiveDivision('worker')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeDivision === 'worker'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn
                ? `Workers Division — Schedule A (${workerGradesCount})`
                : `শ্রমিক বিভাগ — তফসিল ‘ক’ (${workerGradesCount})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveDivision('staff')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeDivision === 'staff'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn
                ? `Staff Division — Schedule B (${staffGradesCount})`
                : `কর্মচারী বিভাগ — তফসিল ‘খ’ (${staffGradesCount})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveDivision('officer')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeDivision === 'officer'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn
                ? `Officers Division (${officerGradesCount})`
                : `কর্মকর্তা বিভাগ — Officer (${officerGradesCount})`}
            </button>
          </div>
          <div className="text-xs text-slate-500">
            {isEn
              ? 'Selecting a grade during employee entry auto-fills its salary breakdown.'
              : 'নতুন এন্ট্রির সময় এই গ্রেডগুলো সিলেক্ট করলে বেতন-ভাতা স্বয়ংক্রিয়ভাবে বসে যাবে।'}
          </div>
        </div>

        {gradeMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {gradeMsg}
          </div>
        )}
        {gradeError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{gradeError}</span>
          </div>
        )}

        {/* Salary Grades Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-3">{isEn ? 'Order' : 'ক্রম'}</th>
                <th className="px-3 py-3">{isEn ? 'Grade & Designation Guide' : 'গ্রেড ও পদবি নির্দেশিকা'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Basic' : 'মূল বেতন'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'House Rent' : 'বাড়িভাড়া'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Medical' : 'চিকিৎসা'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Transport' : 'যাতায়াত'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Food / Other' : 'খাদ্য/অন্যান্য'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Assigned Staff' : 'যুক্ত জনবল'}</th>
                <th className="px-3 py-3 text-right">{isEn ? 'Actions' : 'কার্যক্রম'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleGrades.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-6 text-center text-sm text-slate-500">
                    {isEn
                      ? 'No salary grades added in this division yet.'
                      : 'এই বিভাগে এখনো কোনো গ্রেড যুক্ত করা হয়নি।'}
                  </td>
                </tr>
              ) : (
                visibleGrades.map((grade) => {
                  const gross = calculateGrossSalary(grade);
                  const linkedCount = grade.employeeCount ?? 0;
                  return (
                    <tr key={grade.id} className="hover:bg-slate-50/70">
                      <td className="font-mono-num px-3 py-2.5 text-xs text-slate-500">
                        {grade.sortOrder}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{grade.gradeName}</div>
                        {grade.designationHint && (
                          <div className="text-xs text-slate-500">{grade.designationHint}</div>
                        )}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(grade.basicSalary, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(grade.houseRent, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(grade.medicalAllowance, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(grade.transportAllowance, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(grade.otherAllowance, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right font-bold text-teal-700 whitespace-nowrap">
                        {formatBDT(gross, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-xs text-slate-700 whitespace-nowrap">
                        {isEn ? `${linkedCount} staff` : `${linkedCount} জন`}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={linkedCount === 0}
                            onClick={() => setSyncGradeTarget(grade)}
                            title={
                              linkedCount > 0
                                ? isEn
                                  ? `Update salaries for ${linkedCount} assigned employee(s) in this grade`
                                  : `এই গ্রেডে যুক্ত ${linkedCount} জন শ্রমিক/কর্মচারীর বেতন আপডেট করুন`
                                : isEn
                                  ? 'No employees assigned to this grade yet'
                                  : 'এই গ্রেডে এখনো কোনো শ্রমিক যুক্ত নেই'
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <RefreshCw className="h-3 w-3" />
                            {isEn ? 'Sync Salaries' : 'বেতন আপডেট'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditGradeModal(grade)}
                            title={isEn ? 'Edit grade' : 'গ্রেড এডিট করুন'}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteGradeTarget(grade)}
                            title={isEn ? 'Delete grade' : 'গ্রেড মুছে ফেলুন'}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Shifts & Schedules Management Tab */}
      {activeTab === 'shifts' && (
        <SettingsShiftsTab
          shifts={shifts}
          employees={employees}
          departments={departments}
          monthConfig={monthConfig}
          settings={settings}
          onRefresh={onRefresh}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      )}

      {/* Monthly Salary & Holiday Settings Tab */}
      {activeTab === 'monthly' && (
        <MonthlySalarySettingsView
          settings={settings}
          monthConfig={monthConfig}
          auditLogs={auditLogs}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          onChangeMonthYear={onChangeMonthYear}
          onRefresh={onRefresh}
        />
      )}

      {/* Add / Edit Salary Grade Modal */}
      {gradeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {editingGrade
                  ? isEn
                    ? 'Edit Salary Grade'
                    : 'বেতন গ্রেড সম্পাদনা করুন'
                  : isEn
                    ? 'Add New Salary Grade'
                    : 'নতুন বেতন গ্রেড যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setGradeModalOpen(false)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGrade} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                {gradeFormError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    {gradeFormError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Division *' : 'বিভাগ *'}
                    </label>
                    <select
                      value={gradeForm.category}
                      onChange={(e) =>
                        setGradeForm({...gradeForm, category: e.target.value as StaffCategory})
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      <option value="worker">
                        {isEn ? 'Workers Division (Schedule A)' : 'শ্রমিক বিভাগ (তফসিল ‘ক’)'}
                      </option>
                      <option value="staff">
                        {isEn ? 'Staff Division (Schedule B)' : 'কর্মচারী বিভাগ (তফসিল ‘খ’)'}
                      </option>
                      <option value="officer">
                        {isEn ? 'Officers Division (Executive)' : 'কর্মকর্তা বিভাগ (Officer)'}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Sort Order' : 'ক্রম (Sort Order)'}
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={gradeForm.sortOrder}
                      onChange={(e) => setGradeForm({...gradeForm, sortOrder: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Grade Name *' : 'গ্রেডের নাম *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={gradeForm.gradeName}
                      onChange={(e) => setGradeForm({...gradeForm, gradeName: e.target.value})}
                      placeholder={
                        isEn ? 'e.g., Grade-1 or Staff Grade-2' : 'যেমন: গ্রেড-১ বা স্টাফ গ্রেড-২'
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Designation Guide (Optional)' : 'পদবি নির্দেশিকা (ঐচ্ছিক)'}
                    </label>
                    <input
                      type="text"
                      value={gradeForm.designationHint}
                      onChange={(e) =>
                        setGradeForm({...gradeForm, designationHint: e.target.value})
                      }
                      placeholder={
                        isEn
                          ? 'e.g., Senior Operator / Pattern Master'
                          : 'যেমন: সিনিয়র অপারেটর / প্যাটার্ন মাস্টার'
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="text-xs text-slate-600">
                      {isEn ? 'Gross Salary:' : 'মোট বেতন (Gross):'}{' '}
                      <span className="font-mono-num text-sm font-bold text-teal-700">
                        {formatBDT(previewGradeGross, settings.currency)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={applyGazetteAllowanceSplitToGrade}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {isEn
                        ? 'Apply 50% House Rent & Standard Allowances'
                        : 'মূল বেতনের ৫০% বাড়িভাড়া ও আদর্শ ভাতা বসান'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {isEn ? `Basic Salary (${currSym}) *` : `মূল বেতন (${currSym}) *`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={gradeForm.basicSalary}
                        onChange={(e) => setGradeForm({...gradeForm, basicSalary: e.target.value})}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {isEn ? `House Rent (${currSym})` : `বাড়িভাড়া (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={gradeForm.houseRent}
                        onChange={(e) => setGradeForm({...gradeForm, houseRent: e.target.value})}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {isEn ? `Medical Allowance (${currSym})` : `চিকিৎসা ভাতা (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={gradeForm.medicalAllowance}
                        onChange={(e) =>
                          setGradeForm({...gradeForm, medicalAllowance: e.target.value})
                        }
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {isEn ? `Transport Allowance (${currSym})` : `যাতায়াত ভাতা (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={gradeForm.transportAllowance}
                        onChange={(e) =>
                          setGradeForm({...gradeForm, transportAllowance: e.target.value})
                        }
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {isEn ? `Food & Other Allowance (${currSym})` : `খাদ্য ও অন্যান্য ভাতা (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={gradeForm.otherAllowance}
                        onChange={(e) =>
                          setGradeForm({...gradeForm, otherAllowance: e.target.value})
                        }
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setGradeModalOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={gradeSaving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {gradeSaving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : editingGrade
                      ? isEn
                        ? 'Save Update'
                        : 'আপডেট সংরক্ষণ করুন'
                      : isEn
                        ? 'Add Grade'
                        : 'গ্রেড যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteGradeTarget)}
        title={isEn ? 'Delete Salary Grade?' : 'বেতন গ্রেড মুছে ফেলবেন?'}
        message={
          isEn
            ? `Are you sure you want to delete grade "${deleteGradeTarget?.gradeName}"? Linked employees will keep their current salaries, but the grade link will be removed.`
            : `আপনি কি নিশ্চিত যে আপনি "${deleteGradeTarget?.gradeName}" গ্রেডটি মুছে ফেলতে চান? যুক্ত শ্রমিকদের বর্তমান বেতন অপরিবর্তিত থাকবে, তবে গ্রেড সংযোগটি বিচ্ছিন্ন হবে।`
        }
        confirmLabel={isEn ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন'}
        language={settings.language}
        loading={deletingGrade}
        onConfirm={confirmDeleteGrade}
        onCancel={() => setDeleteGradeTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(syncGradeTarget)}
        title={isEn ? 'Sync Salaries for Assigned Employees?' : 'যুক্ত কর্মীদের বেতন আপডেট করবেন?'}
        message={
          isEn
            ? `The current salary structure of "${syncGradeTarget?.gradeName}" (Total ${syncGradeTarget ? formatBDT(calculateGrossSalary(syncGradeTarget), settings.currency) : ''}) will be applied to ${syncGradeTarget?.employeeCount ?? 0} assigned employee profile(s). Continue?`
            : `"${syncGradeTarget?.gradeName}" গ্রেডের বর্তমান বেতন কাঠামো (মোট ${syncGradeTarget ? formatBDT(calculateGrossSalary(syncGradeTarget), settings.currency) : ''}) এই গ্রেডে যুক্ত ${syncGradeTarget?.employeeCount ?? 0} জন শ্রমিক/কর্মচারী/কর্মকর্তার প্রোফাইলে প্রয়োগ করা হবে। আপনি কি নিশ্চিত?`
        }
        confirmLabel={isEn ? 'Yes, Update Salaries' : 'হ্যাঁ, সবার বেতন আপডেট করুন'}
        language={settings.language}
        loading={syncingGrade}
        onConfirm={confirmSyncGradeEmployees}
        onCancel={() => setSyncGradeTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteDeptTarget)}
        title={isEn ? 'Delete Department?' : 'ডিপার্টমেন্ট মুছে ফেলবেন?'}
        message={
          isEn
            ? `Are you sure you want to permanently delete department "${deleteDeptTarget?.name}"?`
            : `আপনি কি নিশ্চিত যে আপনি "${deleteDeptTarget?.name}" ডিপার্টমেন্টটি স্থায়ীভাবে মুছে ফেলতে চান?`
        }
        confirmLabel={isEn ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন'}
        language={settings.language}
        loading={deletingDept}
        onConfirm={confirmDeleteDepartment}
        onCancel={() => setDeleteDeptTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteDesigTarget)}
        title={isEn ? 'Delete Designation?' : 'পদবি মুছে ফেলবেন?'}
        message={
          isEn
            ? `Are you sure you want to permanently delete designation "${deleteDesigTarget?.name}"?`
            : `আপনি কি নিশ্চিত যে আপনি "${deleteDesigTarget?.name}" পদবিটি স্থায়ীভাবে মুছে ফেলতে চান?`
        }
        confirmLabel={isEn ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন'}
        language={settings.language}
        loading={deletingDesig}
        onConfirm={confirmDeleteDesignation}
        onCancel={() => setDeleteDesigTarget(null)}
      />

      <ConfirmDialog
        open={resetGazetteOpen}
        title={isEn ? 'Reset Default Salary Grades?' : 'ডিফল্ট বেতন গ্রেড রিসেট করবেন?'}
        message={
          isEn
            ? 'This will restore default grades for Workers (Schedule A), Staff (Schedule B), and Officers (existing grades will revert to default values).'
            : 'এটি শ্রমিক (তফসিল ‘ক’), কর্মচারী (তফসিল ‘খ’) ও কর্মকর্তা বিভাগের ডিফল্ট গ্রেডগুলো পুনরায় সেট করবে (আগের গ্রেডগুলোর বেতন ডিফল্ট মানে ফিরে যাবে)।'
        }
        confirmLabel={isEn ? 'Yes, Reset' : 'হ্যাঁ, রিসেট করুন'}
        language={settings.language}
        loading={resettingGazette}
        onConfirm={confirmResetGazette}
        onCancel={() => setResetGazetteOpen(false)}
      />

      {/* Company & Preferences Tab */}
      {activeTab === 'general' && (
        <form onSubmit={handleSaveCompany} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-base font-semibold text-slate-900">
              {isEn ? 'Company Profile & App Preferences' : 'প্রতিষ্ঠানের পরিচিতি, ভাষা ও মুদ্রা'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Used on payslips, printed reports, and across the entire application.'
                : 'এই তথ্যগুলো স্যালারি স্লিপ, প্রিন্ট রিপোর্ট এবং পুরো অ্যাপ্লিকেশনে প্রদর্শিত হয়।'}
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

          {/* Organization / Company Profile */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn
                  ? 'Company / Factory Name *'
                  : 'প্রতিষ্ঠানের নাম / কোম্পানির নাম *'}
              </label>
              <input
                type="text"
                required
                value={form.factoryName}
                onChange={(e) => setForm({...form, factoryName: e.target.value})}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn
                  ? 'Company / Factory Address'
                  : 'প্রতিষ্ঠানের ঠিকানা / কোম্পানির ঠিকানা'}
              </label>
              <input
                type="text"
                value={form.factoryAddress}
                onChange={(e) => setForm({...form, factoryAddress: e.target.value})}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Factory Logo */}
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-5">
            {form.factoryLogo ? (
              <img
                src={form.factoryLogo}
                alt="Factory Logo"
                className="h-16 w-16 rounded-lg border border-slate-200 object-contain"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400">
                {isEn ? 'No Logo' : 'লোগো নেই'}
              </div>
            )}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                {isEn ? 'Company Logo (shown on payslips & reports)' : 'প্রতিষ্ঠানের লোগো (স্যালারি স্লিপ ও রিপোর্টে প্রদর্শনের জন্য)'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  {isEn ? 'Upload Logo' : 'লোগো আপলোড করুন'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {form.factoryLogo && (
                  <button
                    type="button"
                    onClick={() => setForm({...form, factoryLogo: ''})}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {isEn ? 'Remove' : 'সরান'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Language & Currency Preferences */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Application Language' : 'অ্যাপ্লিকেশনের ভাষা (Language)'}
              </label>
              <select
                value={form.language}
                onChange={(e) => setForm({...form, language: e.target.value as AppLanguage})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="en">English</option>
                <option value="bn">বাংলা (Bengali)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Currency' : 'মুদ্রা (Currency)'}
              </label>
              <select
                value={isCustomCurrency ? 'CUSTOM' : (form.currency || 'BDT').toUpperCase()}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'CUSTOM') {
                    setIsCustomCurrency(true);
                    const currentIsPreset = CURRENCY_OPTIONS.some(
                      (c) => c.code === (form.currency || '').toUpperCase()
                    );
                    setForm({
                      ...form,
                      currency: currentIsPreset ? '' : form.currency,
                    });
                  } else {
                    setIsCustomCurrency(false);
                    setForm({...form, currency: val, currencySymbol: ''});
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {isEn ? c.labelEn : c.labelBn}
                  </option>
                ))}
                <option value="CUSTOM">
                  {isEn ? 'Custom Currency...' : 'কাস্টম কারেন্সি...'}
                </option>
              </select>
            </div>

            {isCustomCurrency && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Custom Currency Code *' : 'কাস্টম কারেন্সি কোড *'}
                </label>
                <input
                  type="text"
                  maxLength={12}
                  required
                  placeholder={isEn ? 'e.g., AUD, CAD, JPY' : 'যেমন: AUD, CAD, JPY'}
                  value={form.currency}
                  onChange={(e) => setForm({...form, currency: e.target.value.toUpperCase()})}
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm uppercase"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Currency Symbol Override (Optional)' : 'কারেন্সি চিহ্ন / সিম্বল (ঐচ্ছিক)'}
              </label>
              <input
                type="text"
                maxLength={10}
                placeholder={
                  isEn
                    ? `Default: ${getCurrencySymbol(form.currency || 'BDT', '')}`
                    : `ডিফল্ট: ${getCurrencySymbol(form.currency || 'BDT', '')}`
                }
                value={form.currencySymbol ?? ''}
                onChange={(e) => setForm({...form, currencySymbol: e.target.value})}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving
                ? isEn
                  ? 'Saving...'
                  : 'সংরক্ষণ হচ্ছে...'
                : isEn
                  ? 'Save Company & Preferences'
                  : 'প্রতিষ্ঠান ও পছন্দ সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      )}

      {/* Global Payroll Defaults Tab */}
      {activeTab === 'payroll-defaults' && (
        <form onSubmit={handleSavePayrollDefaults} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-col gap-3 rounded-lg border border-teal-200 bg-teal-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Info className="h-4 w-4 shrink-0 text-teal-700 mt-0.5" />
              <div className="text-xs text-teal-900">
                <div className="font-semibold">
                  {isEn ? 'Global Template Rules for Future Months' : 'নতুন মাসের জন্য ডিফল্ট পেরোল নিয়মাবলি'}
                </div>
                <p className="mt-0.5 text-teal-800">
                  {isEn
                    ? `These rules initialize automatically whenever a new month is opened. To customize ${activeMonthLabel} specifically, open Monthly Payroll & Holidays.`
                    : `নতুন কোনো মাস তৈরি হলে এই নিয়মগুলো স্বয়ংক্রিয়ভাবে সেট হয়। শুধুমাত্র ${activeMonthLabel} মাসের নিয়ম বদলাতে 'মাসিক বেতন ও সাপ্তাহিক ছুটি' ট্যাব ব্যবহার করুন।`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectSettingsTab('monthly')}
              className="shrink-0 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap"
            >
              {isEn ? `Configure ${activeMonthLabel}` : `${activeMonthLabel} সেটিংস দেখুন`}
            </button>
          </div>

          {defaultsMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {defaultsMsg}
            </div>
          )}
          {defaultsError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {defaultsError}
            </div>
          )}

          {/* Default Weekly Holiday */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              {isEn
                ? 'Default Weekly Holidays (applied to new months)'
                : 'ডিফল্ট সাপ্তাহিক ছুটি (নতুন মাসের জন্য)'}
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {(isEn ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS).map((name, idx) => {
                const active = form.defaultWeeklyHolidays.includes(idx);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleHoliday(idx)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payroll Defaults Grid */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default OT Calculation Method' : 'ডিফল্ট OT হিসাব পদ্ধতি'}
              </label>
              <select
                value={form.otFormulaMode}
                onChange={(e) => setForm({...form, otFormulaMode: e.target.value as OtFormulaMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="fixed_rate">{isEn ? 'Fixed OT Rate' : 'নির্দিষ্ট OT Rate'}</option>
                <option value="basic_based">
                  {isEn ? 'Basic-Based: (Basic ÷ 208) × 2' : 'মূল বেতন ভিত্তিক: (Basic ÷ 208) × 2'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? `Default Regular OT Rate (${formCurrSym} / hr)` : `ডিফল্ট Regular OT Rate (${formCurrSym} / ঘণ্টা)`}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.regularOtRate}
                onChange={(e) => setForm({...form, regularOtRate: Number(e.target.value) || 0})}
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Holiday OT Method' : 'ডিফল্ট Holiday OT পদ্ধতি'}
              </label>
              <select
                value={form.holidayOtMode}
                onChange={(e) => setForm({...form, holidayOtMode: e.target.value as HolidayOtMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="multiplier">{isEn ? 'Multiplier' : 'গুণিতক (Multiplier)'}</option>
                <option value="fixed">{isEn ? 'Fixed Rate' : 'নির্দিষ্ট হার (Fixed Rate)'}</option>
              </select>
            </div>

            {form.holidayOtMode === 'multiplier' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Default Holiday OT Multiplier' : 'ডিফল্ট Holiday OT গুণিতক'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.holidayOtMultiplier}
                  onChange={(e) =>
                    setForm({...form, holidayOtMultiplier: Number(e.target.value) || 0})
                  }
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? `Default Holiday OT Rate (${formCurrSym} / hr)` : `ডিফল্ট Holiday OT Rate (${formCurrSym} / ঘণ্টা)`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.holidayOtRate}
                  onChange={(e) => setForm({...form, holidayOtRate: Number(e.target.value) || 0})}
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Payable Days Rule' : 'ডিফল্ট Payable Days (কর্তনের দিন)'}
              </label>
              <select
                value={form.payableDaysMode}
                onChange={(e) => setForm({...form, payableDaysMode: e.target.value as PayableDaysMode})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="fixed_30">{isEn ? 'Fixed 30 Days' : '৩০ দিন নির্দিষ্ট'}</option>
                <option value="calendar_days">{isEn ? 'Month Calendar Days' : 'মাসের মোট দিন'}</option>
                <option value="working_days">{isEn ? 'Total Working Days' : 'মোট কর্মদিবস'}</option>
                <option value="custom">{isEn ? 'Custom Days' : 'কাস্টম দিন'}</option>
              </select>
            </div>

            {form.payableDaysMode === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Default Custom Payable Days' : 'ডিফল্ট কাস্টম Payable Days'}
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={form.customPayableDays}
                  onChange={(e) =>
                    setForm({...form, customPayableDays: Number(e.target.value) || 30})
                  }
                  className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn ? 'Default Absence Deduction Basis' : 'ডিফল্ট অনুপস্থিতি কর্তন ভিত্তি'}
              </label>
              <select
                value={form.deductionBasis}
                onChange={(e) => setForm({...form, deductionBasis: e.target.value as DeductionBasis})}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="basic">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic Salary)'}</option>
                <option value="gross">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross Salary)'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isEn
                  ? `Default Attendance Bonus (${formCurrSym} / month)`
                  : `ডিফল্ট হাজিরা বোনাস (${formCurrSym} / মাস)`}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.defaultAttendanceBonus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultAttendanceBonus: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {isEn
                  ? 'Automatically applied if the employee has no custom amount and zero absences.'
                  : 'কর্মীর নিজস্ব পরিমাণ না থাকলে ও অনুপস্থিতি না থাকলে স্বয়ংক্রিয়ভাবে প্রযোজ্য।'}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.attendanceDeductionEnabled}
                onChange={(e) => setForm({...form, attendanceDeductionEnabled: e.target.checked})}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              {isEn
                ? 'Enable attendance deduction by default for absences & half-days'
                : 'ডিফল্টভাবে অনুপস্থিতি অনুযায়ী বেতন কর্তন (Attendance Deduction) চালু রাখুন'}
            </label>

            {!monthConfig.isLocked ? (
              <label className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm font-medium text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyDefaultsToActiveMonth}
                  onChange={(e) => setApplyDefaultsToActiveMonth(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-300 text-teal-700"
                />
                {isEn
                  ? `Also apply these rules immediately to the active month (${activeMonthLabel})`
                  : `এই নিয়মগুলো বর্তমান সক্রিয় মাসেও (${activeMonthLabel}) এখনই প্রয়োগ করুন`}
              </label>
            ) : (
              <p className="text-xs text-slate-500 px-1">
                {isEn
                  ? `${activeMonthLabel} is locked, so saved defaults will apply to future unlocked months.`
                  : `${activeMonthLabel} মাস লক করা আছে; তাই এই ডিফল্ট নিয়মগুলো ভবিষ্যতের আনলক করা মাসে প্রযোজ্য হবে।`}
              </p>
            )}
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={defaultsSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {defaultsSaving
                ? isEn
                  ? 'Saving...'
                  : 'সংরক্ষণ হচ্ছে...'
                : isEn
                  ? 'Save Payroll Defaults'
                  : 'ডিফল্ট পেরোল নিয়ম সংরক্ষণ করুন'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'payroll-defaults' && (
        <div className="mt-6">
          <SettingsComplianceTab settings={settings} onRefresh={onRefresh} />
        </div>
      )}

      {activeTab === 'banking' && canAccessSettingsTab(effectiveUser, 'banking') && (
        <SettingsBankingTab
          settings={settings}
          paymentMethods={paymentMethods}
          companyPaymentAccounts={companyPaymentAccounts}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'users' && canAccessSettingsTab(effectiveUser, 'users') && currentUser && (
        <UserManagementTab
          language={settings.language}
          currentUser={currentUser}
          departments={departments}
          settings={settings}
          onRefresh={onRefresh}
          onCurrentUserUpdated={onCurrentUserUpdated}
        />
      )}
      </div>
    </div>
  );
}
