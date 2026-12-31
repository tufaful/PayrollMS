import {
  Briefcase,
  Camera,
  Copy,
  CreditCard,
  FileText,
  GraduationCap,
  HeartHandshake,
  IdCard,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {apiFetch} from '../utils/authClient';
import {compressImageToDataUrl} from '../utils/imageCompression';
import {
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatShiftTime12h,
  getCurrencySymbol,
} from '../shared/formatters';
import {
  BLOOD_GROUP_OPTIONS,
  calculateAge,
  calculateGrossSalary,
  EDUCATION_OPTIONS,
  EDUCATION_OPTIONS_EN,
  formatStructuredBankSummary,
  GENDER_OPTIONS,
  getDefaultOtEligibilityForCategory,
  getEmployeeGradeVariance,
  normalizeStaffCategory,
  parseLegacyBankInfo,
  type AppSettings,
  type Department,
  type Designation,
  type Employee,
  type EmployeeGender,
  type EmployeeStatus,
  type EmploymentType,
  type MaritalStatus,
  type PaymentMethodDefinition,
  type SalaryGrade,
  type ShiftDefinition,
  type StaffCategory,
} from '../shared/payrollEngine';
import EmployeeDocumentsPanel from './EmployeeDocumentsPanel';
import SearchableWorkerSelect from './SearchableWorkerSelect';

export interface EmployeeFormState {
  employeeId: string;
  punchCardId: string;
  name: string;
  guardianName: string;
  mobile: string;
  photo: string;
  dob: string;
  gender: EmployeeGender;
  bloodGroup: string;
  nidNumber: string;
  presentAddress: string;
  permanentAddress: string;
  staffCategory: StaffCategory;
  salaryGradeId: string;
  defaultShiftId: string;
  defaultOffDays: number[];
  department: string;
  designation: string;
  section: string;
  joiningDate: string;
  basicSalary: string;
  houseRent: string;
  medicalAllowance: string;
  transportAllowance: string;
  otherAllowance: string;
  bankInfo: string;
  paymentMethodId: string;
  bankName: string;
  branchName: string;
  accountHolderName: string;
  accountNumber: string;
  routingNumber: string;
  status: EmployeeStatus;
  emergencyContactName: string;
  emergencyContactMobile: string;
  emergencyContactRelation: string;
  nomineeName: string;
  nomineeRelation: string;
  nomineeMobile: string;
  nomineeNid: string;
  education: string;
  experienceDetails: string;
  isNightAllowanceEligible: boolean;
  isAttendanceBonusEligible: boolean;
  attendanceBonusAmount: string;
  isPfEnrolled: boolean;
  isTaxExempt: boolean;
  monthlyTaxOverride: string;
  isOvertimeEligible: boolean;
  email: string;
  maritalStatus: MaritalStatus;
  nationality: string;
  passportOrBirthNo: string;
  religion: string;
  employmentType: EmploymentType;
  confirmationDate: string;
  contractEndDate: string;
  noticePeriodDays: string;
  workLocation: string;
  reportingManagerId: string;
  tinNumber: string;
  taxZone: string;
  pfJoinDate: string;
  pfMemberId: string;
}

const pickDefaultDesignation = (designations: Designation[]): string => {
  const operator = designations.find(
    (d) =>
      d.name.toLowerCase().includes('operator') &&
      !d.name.toLowerCase().includes('senior') &&
      !d.name.toLowerCase().includes('junior')
  );
  return operator?.name || designations[0]?.name || '';
};

const buildEmptyForm = (
  nextIdNum: number,
  defaultDepartment: string,
  defaultDesignation: string,
  defaultShiftId = ''
): EmployeeFormState => ({
  employeeId: `EMP-${nextIdNum}`,
  punchCardId: '',
  name: '',
  guardianName: '',
  mobile: '',
  photo: '',
  dob: '',
  gender: '',
  bloodGroup: '',
  nidNumber: '',
  presentAddress: '',
  permanentAddress: '',
  staffCategory: 'worker',
  salaryGradeId: '',
  defaultShiftId,
  defaultOffDays: [],
  department: defaultDepartment,
  designation: defaultDesignation,
  section: '',
  joiningDate: new Date().toISOString().slice(0, 10),
  basicSalary: '8000',
  houseRent: '4000',
  medicalAllowance: '750',
  transportAllowance: '450',
  otherAllowance: '1250',
  bankInfo: '',
  paymentMethodId: '',
  bankName: '',
  branchName: '',
  accountHolderName: '',
  accountNumber: '',
  routingNumber: '',
  status: 'Active',
  emergencyContactName: '',
  emergencyContactMobile: '',
  emergencyContactRelation: '',
  nomineeName: '',
  nomineeRelation: '',
  nomineeMobile: '',
  nomineeNid: '',
  education: '',
  experienceDetails: '',
  isNightAllowanceEligible: true,
  isAttendanceBonusEligible: true,
  attendanceBonusAmount: '',
  isPfEnrolled: true,
  isTaxExempt: false,
  monthlyTaxOverride: '',
  isOvertimeEligible: getDefaultOtEligibilityForCategory('worker'),
  email: '',
  maritalStatus: '',
  nationality: '',
  passportOrBirthNo: '',
  religion: '',
  employmentType: 'permanent',
  confirmationDate: '',
  contractEndDate: '',
  noticePeriodDays: '',
  workLocation: '',
  reportingManagerId: '',
  tinNumber: '',
  taxZone: '',
  pfJoinDate: '',
  pfMemberId: '',
});

const buildFormFromEmployee = (emp: Employee): EmployeeFormState => ({
  employeeId: emp.employeeId,
  punchCardId: emp.punchCardId || '',
  name: emp.name,
  guardianName: emp.guardianName || '',
  mobile: emp.mobile || '',
  photo: emp.photo || '',
  dob: emp.dob || '',
  gender: emp.gender || '',
  bloodGroup: emp.bloodGroup || '',
  nidNumber: emp.nidNumber || '',
  presentAddress: emp.presentAddress || '',
  permanentAddress: emp.permanentAddress || '',
  staffCategory: normalizeStaffCategory(emp.staffCategory),
  salaryGradeId: emp.salaryGradeId ? String(emp.salaryGradeId) : '',
  defaultShiftId: emp.defaultShiftId ? String(emp.defaultShiftId) : '',
  defaultOffDays: Array.isArray(emp.defaultOffDays) ? emp.defaultOffDays : [],
  department: emp.department,
  designation: emp.designation,
  section: emp.section || '',
  joiningDate: emp.joiningDate,
  basicSalary: String(emp.basicSalary),
  houseRent: String(emp.houseRent),
  medicalAllowance: String(emp.medicalAllowance),
  transportAllowance: String(emp.transportAllowance),
  otherAllowance: String(emp.otherAllowance),
  bankInfo: emp.bankInfo || '',
  paymentMethodId: emp.paymentMethodId != null ? String(emp.paymentMethodId) : '',
  bankName: emp.bankName || '',
  branchName: emp.branchName || '',
  accountHolderName: emp.accountHolderName || '',
  accountNumber: emp.accountNumber || '',
  routingNumber: emp.routingNumber || '',
  status: emp.status,
  emergencyContactName: emp.emergencyContactName || '',
  emergencyContactMobile: emp.emergencyContactMobile || '',
  emergencyContactRelation: emp.emergencyContactRelation || '',
  nomineeName: emp.nomineeName || '',
  nomineeRelation: emp.nomineeRelation || '',
  nomineeMobile: emp.nomineeMobile || '',
  nomineeNid: emp.nomineeNid || '',
  education: emp.education || '',
  experienceDetails: emp.experienceDetails || '',
  isNightAllowanceEligible: emp.isNightAllowanceEligible !== false,
  isAttendanceBonusEligible: emp.isAttendanceBonusEligible !== false,
  attendanceBonusAmount:
    emp.attendanceBonusAmount != null ? String(emp.attendanceBonusAmount) : '',
  isPfEnrolled: emp.isPfEnrolled !== false,
  isTaxExempt: Boolean(emp.isTaxExempt),
  monthlyTaxOverride:
    emp.monthlyTaxOverride != null ? String(emp.monthlyTaxOverride) : '',
  isOvertimeEligible: emp.isOvertimeEligible !== false,
  email: emp.email || '',
  maritalStatus: (emp.maritalStatus as MaritalStatus) || '',
  nationality: emp.nationality || '',
  passportOrBirthNo: emp.passportOrBirthNo || '',
  religion: emp.religion || '',
  employmentType: (emp.employmentType as EmploymentType) || 'permanent',
  confirmationDate: emp.confirmationDate || '',
  contractEndDate: emp.contractEndDate || '',
  noticePeriodDays: emp.noticePeriodDays != null ? String(emp.noticePeriodDays) : '',
  workLocation: emp.workLocation || '',
  reportingManagerId: emp.reportingManagerId || '',
  tinNumber: emp.tinNumber || '',
  taxZone: emp.taxZone || '',
  pfJoinDate: emp.pfJoinDate || '',
  pfMemberId: emp.pfMemberId || '',
});

interface EmployeeFormModalProps {
  open: boolean;
  editingEmployee: Employee | null;
  employees: Employee[];
  managedDepartments: Department[];
  managedDesignations: Designation[];
  salaryGrades: SalaryGrade[];
  shifts: ShiftDefinition[];
  paymentMethods?: PaymentMethodDefinition[];
  settings: AppSettings;
  onClose: () => void;
  onSaved: (savedEmployeeId: string) => Promise<void>;
}

export default function EmployeeFormModal({
  open,
  editingEmployee,
  employees,
  managedDepartments,
  managedDesignations,
  salaryGrades,
  shifts,
  paymentMethods = [],
  settings,
  onClose,
  onSaved,
}: EmployeeFormModalProps) {
  const isEn = settings.language === 'en';
  const currencySymbol = getCurrencySymbol(settings.currency);
  const [form, setForm] = useState<EmployeeFormState>(() =>
    editingEmployee
      ? buildFormFromEmployee(editingEmployee)
      : buildEmptyForm(
          1001 + employees.length,
          managedDepartments[0]?.name || '',
          pickDefaultDesignation(managedDesignations)
        )
  );
  const [formError, setFormError] = useState('');
  const topErrorRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [photoCompressionNote, setPhotoCompressionNote] = useState('');

  useEscapeKey(open && !saving, onClose);

  useEffect(() => {
    if (formError) {
      topErrorRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
  }, [formError]);

  const selectablePaymentMethods = useMemo(
    () =>
      paymentMethods.filter(
        (m) => m.isActive || String(m.id) === form.paymentMethodId
      ),
    [paymentMethods, form.paymentMethodId]
  );
  const selectedPaymentMethod = useMemo(
    () => paymentMethods.find((m) => String(m.id) === form.paymentMethodId) || null,
    [paymentMethods, form.paymentMethodId]
  );

  useEffect(() => {
    if (!open) return;
    if (editingEmployee) {
      const next = buildFormFromEmployee(editingEmployee);
      if (!next.paymentMethodId && paymentMethods.length > 0) {
        const legacy = parseLegacyBankInfo(editingEmployee.bankInfo);
        const matched =
          paymentMethods.find((m) => m.code === legacy.methodCode) ||
          paymentMethods.find((m) => m.category === 'cash');
        if (matched) {
          next.paymentMethodId = String(matched.id);
          next.bankName = next.bankName || legacy.bankName || (matched.category === 'mfs' ? matched.nameEn : '');
          next.accountNumber = next.accountNumber || legacy.accountNumber;
          next.accountHolderName = next.accountHolderName || editingEmployee.name;
        }
      }
      setForm(next);
    } else {
      const maxNum = employees.reduce((max, e) => {
        const m = /\d+/.exec(e.employeeId);
        const n = m ? Number(m[0]) : 1000;
        return Math.max(max, n);
      }, 1000);
      setForm(
        buildEmptyForm(
          maxNum + 1,
          managedDepartments[0]?.name || '',
          pickDefaultDesignation(managedDesignations),
          shifts[0] ? String(shifts[0].id) : ''
        )
      );
    }
    setFormError('');
    setPhotoCompressionNote('');
  }, [open, editingEmployee, employees, managedDepartments, managedDesignations, shifts]);

  const gradeById = useMemo(() => {
    const map = new Map<number, SalaryGrade>();
    salaryGrades.forEach((g) => map.set(g.id, g));
    return map;
  }, [salaryGrades]);

  const gradesForSelectedCategory = useMemo(
    () =>
      salaryGrades
        .filter((g) => g.category === form.staffCategory)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
    [salaryGrades, form.staffCategory]
  );

  const selectedGrade = useMemo(() => {
    if (!form.salaryGradeId) return null;
    return gradeById.get(Number(form.salaryGradeId)) || null;
  }, [form.salaryGradeId, gradeById]);

  const liveAge = useMemo(() => calculateAge(form.dob), [form.dob]);

  const duplicateIdWarning = useMemo(() => {
    const idTrim = form.employeeId.trim().toLowerCase();
    if (!idTrim) return '';
    const conflict = employees.find(
      (e) => e.employeeId.toLowerCase() === idTrim && e.id !== editingEmployee?.id
    );
    return conflict
      ? isEn
        ? `Warning: Employee ID '${form.employeeId}' is already assigned to ${conflict.name}!`
        : `সতর্কতা: '${form.employeeId}' আইডিটি ইতিমধ্যেই ${conflict.name}-এর জন্য ব্যবহৃত হয়েছে!`
      : '';
  }, [form.employeeId, employees, editingEmployee, isEn]);

  const previewGross = calculateGrossSalary({
    basicSalary: Number(form.basicSalary) || 0,
    houseRent: Number(form.houseRent) || 0,
    medicalAllowance: Number(form.medicalAllowance) || 0,
    transportAllowance: Number(form.transportAllowance) || 0,
    otherAllowance: Number(form.otherAllowance) || 0,
  });

  if (!open) return null;

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setPhotoCompressionNote('');
    setCompressingPhoto(true);
    try {
      const result = await compressImageToDataUrl(file, {
        maxDimension: 360,
        quality: 0.8,
        maxOriginalBytes: 8_000_000,
      });
      setForm((prev) => ({...prev, photo: result.dataUrl}));
      const kb = Math.max(1, Math.round(result.compressedBytes / 1024));
      setPhotoCompressionNote(
        isEn ? `Optimized (${kb} KB)` : `অটো-অপ্টিমাইজড (${kb} KB)`
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to process photo.'
            : 'ছবি প্রক্রিয়াকরণ করা যায়নি।'
      );
    } finally {
      setCompressingPhoto(false);
      e.target.value = '';
    }
  };

  const handleRemovePhoto = () => {
    setForm((prev) => ({...prev, photo: ''}));
    setPhotoCompressionNote('');
  };

  const toggleFormOffDay = (dayIdx: number) => {
    setForm((prev) => {
      const exists = prev.defaultOffDays.includes(dayIdx);
      const next = exists
        ? prev.defaultOffDays.filter((d) => d !== dayIdx)
        : [...prev.defaultOffDays, dayIdx].sort((a, b) => a - b);
      return {...prev, defaultOffDays: next};
    });
  };

  const handleCategoryChange = (nextCategory: StaffCategory) => {
    setForm((prev) => {
      const currentGrade = prev.salaryGradeId ? gradeById.get(Number(prev.salaryGradeId)) : null;
      const keepGrade = currentGrade && currentGrade.category === nextCategory;
      return {
        ...prev,
        staffCategory: nextCategory,
        salaryGradeId: keepGrade ? prev.salaryGradeId : '',
        isOvertimeEligible: editingEmployee
          ? prev.isOvertimeEligible
          : getDefaultOtEligibilityForCategory(nextCategory),
      };
    });
  };

  const handleGradeSelect = (gradeIdStr: string) => {
    if (!gradeIdStr) {
      setForm((prev) => ({...prev, salaryGradeId: ''}));
      return;
    }
    const grade = gradeById.get(Number(gradeIdStr));
    if (!grade) {
      setForm((prev) => ({...prev, salaryGradeId: ''}));
      return;
    }
    setForm((prev) => ({
      ...prev,
      staffCategory: grade.category,
      isOvertimeEligible: editingEmployee
        ? prev.isOvertimeEligible
        : getDefaultOtEligibilityForCategory(grade.category),
      salaryGradeId: String(grade.id),
      basicSalary: String(grade.basicSalary),
      houseRent: String(grade.houseRent),
      medicalAllowance: String(grade.medicalAllowance),
      transportAllowance: String(grade.transportAllowance),
      otherAllowance: String(grade.otherAllowance),
    }));
  };

  const applyRmgGazetteSplit = () => {
    const basic = Math.max(0, Number(form.basicSalary) || 0);
    setForm((prev) => ({
      ...prev,
      houseRent: String(Math.round(basic * 0.5)),
      medicalAllowance: '750',
      transportAllowance: '450',
      otherAllowance: '1250',
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!form.employeeId.trim() || !form.name.trim()) {
      setFormError(
        isEn
          ? 'Employee ID and Full Name are required.'
          : 'কর্মী আইডি এবং কর্মীর নাম অবশ্যই পূরণ করতে হবে।'
      );
      return;
    }
    if (!form.department.trim()) {
      setFormError(
        isEn
          ? 'Please select a department (add one in Settings first if empty).'
          : 'অনুগ্রহ করে একটি ডিপার্টমেন্ট নির্বাচন করুন (প্রথমে সেটিংস থেকে ডিপার্টমেন্ট যোগ করুন)।'
      );
      return;
    }
    if (!form.designation.trim()) {
      setFormError(
        isEn
          ? 'Please select a designation (add one in Settings first if empty).'
          : 'অনুগ্রহ করে একটি পদবি নির্বাচন করুন (প্রথমে সেটিংস থেকে পদবি যোগ করুন)।'
      );
      return;
    }
    if (duplicateIdWarning) {
      setFormError(duplicateIdWarning);
      return;
    }

    const nums = [
      {label: isEn ? 'Basic Salary' : 'মূল বেতন', val: Number(form.basicSalary)},
      {label: isEn ? 'House Rent' : 'বাড়িভাড়া', val: Number(form.houseRent)},
      {label: isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা', val: Number(form.medicalAllowance)},
      {label: isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা', val: Number(form.transportAllowance)},
      {label: isEn ? 'Other Allowance' : 'অন্যান্য ভাতা', val: Number(form.otherAllowance)},
    ];
    for (const n of nums) {
      if (!Number.isFinite(n.val) || n.val < 0) {
        setFormError(isEn ? `${n.label} cannot be negative.` : `${n.label} ঋণাত্মক হতে পারবে না।`);
        return;
      }
    }
    if (form.attendanceBonusAmount.trim() !== '') {
      const bonusNum = Number(form.attendanceBonusAmount);
      if (!Number.isFinite(bonusNum) || bonusNum < 0) {
        setFormError(
          isEn
            ? 'Custom attendance bonus amount cannot be negative.'
            : 'নির্ধারিত হাজিরা বোনাসের পরিমাণ ঋণাত্মক হতে পারবে না।'
        );
        return;
      }
    }

    setSaving(true);
    try {
      const trimmedId = form.employeeId.trim();
      const payload = {
        ...form,
        employeeId: trimmedId,
        punchCardId: form.punchCardId.trim(),
        name: form.name.trim(),
        guardianName: form.guardianName.trim(),
        mobile: form.mobile.trim(),
        photo: form.photo,
        dob: form.dob,
        gender: form.gender,
        bloodGroup: form.bloodGroup,
        nidNumber: form.nidNumber.trim(),
        presentAddress: form.presentAddress.trim(),
        permanentAddress: form.permanentAddress.trim(),
        staffCategory: form.staffCategory,
        salaryGradeId: form.salaryGradeId ? Number(form.salaryGradeId) : null,
        defaultShiftId: form.defaultShiftId ? Number(form.defaultShiftId) : null,
        defaultOffDays: form.defaultOffDays,
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactMobile: form.emergencyContactMobile.trim(),
        emergencyContactRelation: form.emergencyContactRelation.trim(),
        nomineeName: form.nomineeName.trim(),
        nomineeRelation: form.nomineeRelation.trim(),
        nomineeMobile: form.nomineeMobile.trim(),
        nomineeNid: form.nomineeNid.trim(),
        education: form.education.trim(),
        experienceDetails: form.experienceDetails.trim(),
        bankInfo: (() => {
          const pmId = form.paymentMethodId ? Number(form.paymentMethodId) : null;
          if (pmId && paymentMethods.length > 0) {
            return formatStructuredBankSummary(
              {
                paymentMethodId: pmId,
                bankName: form.bankName.trim(),
                accountNumber: form.accountNumber.trim(),
                bankInfo: form.bankInfo.trim(),
              },
              paymentMethods
            );
          }
          return form.bankInfo.trim();
        })(),
        paymentMethodId: form.paymentMethodId ? Number(form.paymentMethodId) : null,
        bankName:
          selectedPaymentMethod?.category === 'cash'
            ? ''
            : form.bankName.trim() || (selectedPaymentMethod?.category === 'mfs' ? selectedPaymentMethod.nameEn : ''),
        branchName: selectedPaymentMethod?.category === 'cash' ? '' : form.branchName.trim(),
        accountHolderName:
          selectedPaymentMethod?.category === 'cash' ? '' : form.accountHolderName.trim(),
        accountNumber: selectedPaymentMethod?.category === 'cash' ? '' : form.accountNumber.trim(),
        routingNumber: selectedPaymentMethod?.category === 'cash' ? '' : form.routingNumber.trim(),
        basicSalary: Number(form.basicSalary) || 0,
        houseRent: Number(form.houseRent) || 0,
        medicalAllowance: Number(form.medicalAllowance) || 0,
        transportAllowance: Number(form.transportAllowance) || 0,
        otherAllowance: Number(form.otherAllowance) || 0,
        isNightAllowanceEligible: form.isNightAllowanceEligible,
        isAttendanceBonusEligible: form.isAttendanceBonusEligible,
        attendanceBonusAmount:
          form.attendanceBonusAmount.trim() === ''
            ? null
            : Number(form.attendanceBonusAmount),
        isPfEnrolled: form.isPfEnrolled,
        isTaxExempt: form.isTaxExempt,
        monthlyTaxOverride:
          form.monthlyTaxOverride.trim() === ''
            ? null
            : Math.max(0, Number(form.monthlyTaxOverride) || 0),
        isOvertimeEligible: form.isOvertimeEligible,
        email: form.email.trim(),
        maritalStatus: form.maritalStatus,
        nationality: form.nationality.trim(),
        passportOrBirthNo: form.passportOrBirthNo.trim(),
        religion: form.religion.trim(),
        employmentType: form.employmentType,
        confirmationDate: form.confirmationDate,
        contractEndDate: form.contractEndDate,
        noticePeriodDays:
          form.noticePeriodDays.trim() === ''
            ? null
            : Math.min(365, Math.max(0, Math.floor(Number(form.noticePeriodDays) || 0))),
        workLocation: form.workLocation.trim(),
        reportingManagerId:
          form.reportingManagerId && form.reportingManagerId.toLowerCase() !== trimmedId.toLowerCase()
            ? form.reportingManagerId
            : '',
        tinNumber: form.tinNumber.trim(),
        taxZone: form.taxZone.trim(),
        pfJoinDate: form.pfJoinDate,
        pfMemberId: form.pfMemberId.trim(),
      };

      const url = editingEmployee ? `/api/employees/${editingEmployee.id}` : '/api/employees';
      const method = editingEmployee ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setFormError(data.error || (isEn ? 'Failed to save employee.' : 'সংরক্ষণ করা যায়নি।'));
        return;
      }
      await onSaved(trimmedId);
    } catch {
      setFormError(
        isEn ? 'Unable to connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              {isEn
                ? editingEmployee
                  ? 'Update Employee Profile'
                  : 'New Employee Onboarding & Registration'
                : editingEmployee
                  ? 'কর্মীর তথ্য আপডেট করুন'
                  : 'নতুন কর্মী নিয়োগ ও নিবন্ধন'}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Complete service profile & compliance documentation under labor law'
                : 'বাংলাদেশ শ্রম আইন ও কমপ্লায়েন্স নীতি অনুসারে পূর্ণাঙ্গ সার্ভিস প্রোফাইল ও নথি'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {(formError || duplicateIdWarning) && (
              <div
                ref={topErrorRef}
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                {formError || duplicateIdWarning}
              </div>
            )}

            {/* Section 1: Basic Identification, Photo & Biometric ID */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                <IdCard className="h-4 w-4 text-teal-700 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? '1. Basic Identification, Photo & Biometric ID'
                    : '১. প্রাথমিক পরিচিতি, ছবি ও বায়োমেট্রিক আইডি'}
                </h4>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 items-start">
                {/* Passport Photo Uploader */}
                <div className="flex flex-col items-center sm:items-start shrink-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Passport Size Photo' : 'পাসপোর্ট সাইজ ছবি'}
                  </label>
                  <div className="relative group">
                    {form.photo ? (
                      <div className="relative">
                        <img
                          src={form.photo}
                          alt={isEn ? 'Employee photo' : 'কর্মীর ছবি'}
                          className="h-28 w-28 rounded-xl object-cover border-2 border-teal-600 shadow-sm"
                        />
                        {photoCompressionNote && (
                          <div className="mt-1 text-center text-[11px] font-medium text-teal-700">
                            {photoCompressionNote}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={handleRemovePhoto}
                          className="mt-1.5 inline-flex w-full items-center justify-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700"
                        >
                          <Trash2 className="h-3 w-3" />
                          {isEn ? 'Remove Photo' : 'ছবি মুছুন'}
                        </button>
                      </div>
                    ) : (
                      <label
                        htmlFor="worker-photo-file-input"
                        className="group flex h-28 w-28 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-teal-600 hover:bg-teal-50/40 transition-colors p-2 text-center"
                      >
                        <Camera className="h-7 w-7 text-slate-400 group-hover:text-teal-700 mb-1" />
                        <span className="text-[11px] font-semibold text-slate-700 group-hover:text-teal-800 leading-tight">
                          {compressingPhoto
                            ? isEn
                              ? 'Optimizing...'
                              : 'অপ্টিমাইজ হচ্ছে...'
                            : isEn
                              ? 'Upload Photo'
                              : 'ছবি আপলোড'}
                        </span>
                        <span className="text-[11px] text-slate-400 mt-0.5">
                          {isEn ? 'Auto-compressed' : 'অটো-কম্প্রেসড'}
                        </span>
                        <input
                          id="worker-photo-file-input"
                          type="file"
                          accept="image/*"
                          disabled={compressingPhoto}
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Inputs Grid */}
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Employee ID *' : 'কর্মীর আইডি (Employee ID) *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={form.employeeId}
                      onChange={(e) => setForm({...form, employeeId: e.target.value})}
                      placeholder="EMP-1009"
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Biometric / Punch Card ID' : 'বায়োমেট্রিক / পাঞ্চ কার্ড আইডি'}
                    </label>
                    <input
                      type="text"
                      value={form.punchCardId}
                      onChange={(e) => setForm({...form, punchCardId: e.target.value})}
                      placeholder={isEn ? 'ZKTeco / Biometric ID, e.g. 1001' : 'ZKTeco / বায়োমেট্রিক আইডি, যেমন: 1001'}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Mobile Number' : 'মোবাইল নম্বর'}
                    </label>
                    <input
                      type="text"
                      value={form.mobile}
                      onChange={(e) => setForm({...form, mobile: e.target.value})}
                      placeholder="017XX-XXXXXX"
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Employee Full Name *' : 'কর্মীর পূর্ণ নাম (বাংলা / English) *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({...form, name: e.target.value})}
                      placeholder={
                        isEn
                          ? 'e.g., Farhana Rahman'
                          : 'যেমন: ফারহানা রহমান (Farhana Rahman)'
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Father / Spouse Name' : 'পিতা / স্বামীর নাম'}
                    </label>
                    <input
                      type="text"
                      value={form.guardianName}
                      onChange={(e) => setForm({...form, guardianName: e.target.value})}
                      placeholder={isEn ? 'Guardian name' : 'অভিভাবকের নাম'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Date of Birth' : 'জন্ম তারিখ'}
                      </label>
                      {liveAge !== null && (
                        <span className="text-[11px] font-bold text-teal-800">
                          {isEn ? `Age: ${liveAge} yrs` : `বয়স: ${liveAge} বছর`}
                        </span>
                      )}
                    </div>
                    <input
                      type="date"
                      value={form.dob}
                      onChange={(e) => setForm({...form, dob: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                    {liveAge !== null && liveAge < 18 && (
                      <div className="mt-1.5 flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                        {isEn
                          ? 'Labor Law Alert: Age is under 18 (Adolescent Worker)!'
                          : 'শ্রম আইন সতর্কতা: বয়স ১৮ বছরের কম (কিশোর শ্রমিক)!'}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Gender' : 'লিঙ্গ (Gender)'}
                    </label>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm({...form, gender: e.target.value as EmployeeGender})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">{isEn ? 'Select' : 'নির্বাচন করুন'}</option>
                      {GENDER_OPTIONS.map((g) => (
                        <option key={g.value} value={g.value}>
                          {isEn ? g.labelEn : g.labelBn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Blood Group' : 'রক্তের গ্রুপ (Blood Group)'}
                    </label>
                    <select
                      value={form.bloodGroup}
                      onChange={(e) => setForm({...form, bloodGroup: e.target.value})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">{isEn ? 'Unspecified' : 'অনির্ধারিত'}</option>
                      {BLOOD_GROUP_OPTIONS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Email Address' : 'ইমেইল ঠিকানা'}
                    </label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({...form, email: e.target.value})}
                      placeholder="name@company.com"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Marital Status' : 'বৈবাহিক অবস্থা'}
                    </label>
                    <select
                      value={form.maritalStatus}
                      onChange={(e) => setForm({...form, maritalStatus: e.target.value as MaritalStatus})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">{isEn ? 'Select' : 'নির্বাচন করুন'}</option>
                      <option value="Single">{isEn ? 'Single' : 'অবিবাহিত'}</option>
                      <option value="Married">{isEn ? 'Married' : 'বিবাহিত'}</option>
                      <option value="Divorced">{isEn ? 'Divorced' : 'তালাকপ্রাপ্ত'}</option>
                      <option value="Widowed">{isEn ? 'Widowed' : 'বিধবা / বিপত্নীক'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Nationality' : 'জাতীয়তা'}
                    </label>
                    <input
                      type="text"
                      value={form.nationality}
                      onChange={(e) => setForm({...form, nationality: e.target.value})}
                      placeholder={isEn ? 'e.g., Bangladeshi' : 'যেমন: বাংলাদেশী'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Religion' : 'ধর্ম'}
                    </label>
                    <input
                      type="text"
                      value={form.religion}
                      onChange={(e) => setForm({...form, religion: e.target.value})}
                      placeholder={isEn ? 'Optional' : 'ঐচ্ছিক'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Passport / Birth Reg. No.' : 'পাসপোর্ট / জন্ম নিবন্ধন নম্বর'}
                    </label>
                    <input
                      type="text"
                      value={form.passportOrBirthNo}
                      onChange={(e) => setForm({...form, passportOrBirthNo: e.target.value})}
                      placeholder={isEn ? 'Optional secondary ID number' : 'ঐচ্ছিক বিকল্প পরিচয়পত্র নম্বর'}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Employment, Department & Roster Shift */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                <Briefcase className="h-4 w-4 text-teal-700 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? '2. Employment, Department & Roster Shift'
                    : '২. কর্মসংস্থান, ডিপার্টমেন্ট ও রোস্টার শিফট'}
                </h4>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Joining Date' : 'যোগদানের তারিখ'}
                  </label>
                  <input
                    type="date"
                    value={form.joiningDate}
                    onChange={(e) => setForm({...form, joiningDate: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Department *' : 'ডিপার্টমেন্ট *'}
                  </label>
                  <select
                    required
                    value={form.department}
                    onChange={(e) => setForm({...form, department: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    {managedDepartments.length === 0 ? (
                      <option value="">
                        {isEn
                          ? 'Add a department in Settings first'
                          : 'সেটিংস থেকে প্রথমে ডিপার্টমেন্ট যোগ করুন'}
                      </option>
                    ) : (
                      <>
                        {!managedDepartments.some((d) => d.name === form.department) &&
                          form.department && <option value={form.department}>{form.department}</option>}
                        {managedDepartments.map((d) => (
                          <option key={d.id} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Designation *' : 'পদবি (Designation) *'}
                  </label>
                  <select
                    required
                    value={form.designation}
                    onChange={(e) => setForm({...form, designation: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    {managedDesignations.length === 0 ? (
                      <option value="">
                        {isEn
                          ? 'Add a designation in Settings first'
                          : 'সেটিংস থেকে প্রথমে পদবি যোগ করুন'}
                      </option>
                    ) : (
                      <>
                        {!managedDesignations.some((d) => d.name === form.designation) &&
                          form.designation && <option value={form.designation}>{form.designation}</option>}
                        {managedDesignations.map((d) => (
                          <option key={d.id} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Section / Unit' : 'সেকশন / ইউনিট'}
                  </label>
                  <input
                    type="text"
                    value={form.section}
                    onChange={(e) => setForm({...form, section: e.target.value})}
                    placeholder={isEn ? 'e.g., Unit-A / Branch-01 / Floor-2' : 'যেমন: ইউনিট-এ / শাখা-০১ / ফ্লোর-২'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Default Duty Shift' : 'ডিফল্ট ডিউটি শিফট'}
                  </label>
                  <select
                    value={form.defaultShiftId}
                    onChange={(e) => setForm({...form, defaultShiftId: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">{isEn ? 'Shift Unassigned' : 'শিফট অনির্ধারিত'}</option>
                    {shifts.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        [{s.code}] {s.name} ({formatShiftTime12h(s.startTime)} –{' '}
                        {formatShiftTime12h(s.endTime)})
                        {s.isNightShift
                          ? isEn
                            ? ` · Night Allow. ${currencySymbol}${s.nightAllowanceRate}/night`
                            : ` · নাইট ভাতা ${currencySymbol}${s.nightAllowanceRate}/রাত`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Employment Status' : 'চাকরির অবস্থা'}
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({...form, status: e.target.value as EmployeeStatus})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    <option value="Active">{isEn ? 'Active' : 'Active (কর্মরত)'}</option>
                    <option value="Inactive">
                      {isEn ? 'Inactive (Resigned / Terminated)' : 'Inactive (অব্যাহতিপ্রাপ্ত / বন্ধ)'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Employment Type' : 'নিয়োগের ধরন'}
                  </label>
                  <select
                    value={form.employmentType}
                    onChange={(e) => setForm({...form, employmentType: e.target.value as EmploymentType})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  >
                    <option value="permanent">{isEn ? 'Permanent' : 'স্থায়ী (Permanent)'}</option>
                    <option value="probation">{isEn ? 'Probation' : 'শিক্ষানবিশ (Probation)'}</option>
                    <option value="contractual">{isEn ? 'Contractual' : 'চুক্তিভিত্তিক (Contractual)'}</option>
                    <option value="intern">{isEn ? 'Intern' : 'ইন্টার্ন (Intern)'}</option>
                    <option value="part_time">{isEn ? 'Part-Time' : 'খণ্ডকালীন (Part-Time)'}</option>
                    <option value="daily_wage">{isEn ? 'Daily Wage' : 'দৈনিক মজুরি (Daily Wage)'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Confirmation Date' : 'স্থায়ীকরণের তারিখ'}
                  </label>
                  <input
                    type="date"
                    value={form.confirmationDate}
                    onChange={(e) => setForm({...form, confirmationDate: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Contract End Date' : 'চুক্তির মেয়াদ শেষ'}
                  </label>
                  <input
                    type="date"
                    value={form.contractEndDate}
                    onChange={(e) => setForm({...form, contractEndDate: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Notice Period (Days)' : 'নোটিশ পিরিয়ড (দিন)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="365"
                    step="1"
                    value={form.noticePeriodDays}
                    onChange={(e) => setForm({...form, noticePeriodDays: e.target.value})}
                    placeholder={isEn ? 'e.g., 30 / 60' : 'যেমন: ৩০ / ৬০'}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Work Location / Branch' : 'কর্মস্থল / শাখা'}
                  </label>
                  <input
                    type="text"
                    value={form.workLocation}
                    onChange={(e) => setForm({...form, workLocation: e.target.value})}
                    placeholder={isEn ? 'e.g., Dhaka HQ / Factory Unit-2' : 'যেমন: ঢাকা প্রধান কার্যালয় / ফ্যাক্টরি-২'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Reporting Manager' : 'রিপোর্টিং ম্যানেজার'}
                  </label>
                  <SearchableWorkerSelect
                    employees={employees.filter(
                      (e) =>
                        e.status === 'Active' &&
                        e.employeeId.toLowerCase() !== form.employeeId.trim().toLowerCase()
                    )}
                    value={form.reportingManagerId}
                    onChange={(employeeId) => setForm({...form, reportingManagerId: employeeId})}
                    language={isEn ? 'en' : 'bn'}
                    allowEmpty
                    emptyOptionLabel={isEn ? 'None / Unassigned' : 'নির্ধারিত নয়'}
                    ariaLabel={isEn ? 'Reporting Manager' : 'রিপোর্টিং ম্যানেজার'}
                    className="mt-1"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn
                      ? 'Personal Weekly Off Days (leave blank to use organization default weekly holidays)'
                      : 'ব্যক্তিগত সাপ্তাহিক ছুটি (ফাঁকা রাখলে প্রতিষ্ঠানের সাধারণ সাপ্তাহিক ছুটি কার্যকর)'}
                  </label>
                  <div className="grid grid-cols-7 gap-1">
                    {(isEn ? ENGLISH_WEEKDAYS_SHORT : BENGALI_WEEKDAYS_SHORT).map((dayName, idx) => {
                      const active = form.defaultOffDays.includes(idx);
                      return (
                        <button
                          key={dayName}
                          type="button"
                          onClick={() => toggleFormOffDay(idx)}
                          className={`rounded-lg border px-1.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap text-center ${
                            active
                              ? 'border-teal-700 bg-teal-700 text-white font-bold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {dayName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Labor Category & Salary Structure */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-teal-700 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900">
                    {isEn
                      ? `3. Labor Category & Salary Structure (${currencySymbol} ${settings.currency})`
                      : `৩. শ্রম আইন বিভাগ ও বেতন কাঠামো (${currencySymbol} ${settings.currency})`}
                  </h4>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xs text-slate-600">
                    {isEn ? 'Gross Salary:' : 'মোট বেতন (Gross):'}{' '}
                    <span className="font-mono-num font-bold text-teal-700 text-sm">
                      {formatBDT(previewGross, settings.currency)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={applyRmgGazetteSplit}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {isEn
                      ? 'Set 50% House Rent & Standard Allowances'
                      : 'মূল বেতনের ৫০% বাড়িভাড়া ও আদর্শ ভাতা সেট'}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Labor Law Category *' : 'শ্রম আইন বিভাগ (ক্যাটাগরি) *'}
                    </label>
                    <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        onClick={() => handleCategoryChange('worker')}
                        className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          form.staffCategory === 'worker'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {isEn ? 'Worker' : 'শ্রমিক'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCategoryChange('staff')}
                        className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          form.staffCategory === 'staff'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {isEn ? 'Staff' : 'কর্মচারী'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCategoryChange('officer')}
                        className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          form.staffCategory === 'officer'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {isEn ? 'Officer' : 'কর্মকর্তা'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Salary Grade & Pay Scale (Auto-Fill)' : 'গ্রেড ও বেতন স্কেল নির্বাচন (অটো-ফিল)'}
                    </label>
                    <select
                      value={form.salaryGradeId}
                      onChange={(e) => handleGradeSelect(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">
                        {isEn ? 'Custom Salary (Manual Entry)' : 'কাস্টম বেতন (ম্যানুয়াল এন্ট্রি)'}
                      </option>
                      {gradesForSelectedCategory.map((g) => (
                        <option key={g.id} value={String(g.id)}>
                          {g.gradeName} — {isEn ? 'Gross' : 'মোট'}{' '}
                          {formatBDT(calculateGrossSalary(g), settings.currency)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedGrade ? (
                  (() => {
                    const formVariance = getEmployeeGradeVariance(
                      {
                        basicSalary: Number(form.basicSalary) || 0,
                        houseRent: Number(form.houseRent) || 0,
                        medicalAllowance: Number(form.medicalAllowance) || 0,
                        transportAllowance: Number(form.transportAllowance) || 0,
                        otherAllowance: Number(form.otherAllowance) || 0,
                      },
                      selectedGrade
                    );
                    if (formVariance?.hasCustomVariance) {
                      return (
                        <div className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-900">{selectedGrade.gradeName}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={`font-mono-num font-semibold ${
                              formVariance.isAboveGrade
                                ? 'text-amber-700'
                                : formVariance.isBelowGrade
                                  ? 'text-rose-600'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formVariance.isAboveGrade
                              ? isEn
                                ? `Custom / Incremented Salary (+${formatBDT(formVariance.diffGross, settings.currency)} above grade)`
                                : `কাস্টম / ইনক্রিমেন্ট বেতন (গ্রেডের চেয়ে +${formatBDT(formVariance.diffGross, settings.currency)} বেশি)`
                              : formVariance.isBelowGrade
                                ? isEn
                                  ? `Custom Salary (${formatBDT(formVariance.diffGross, settings.currency)} vs grade)`
                                  : `কাস্টম বেতন (গ্রেডের চেয়ে ${formatBDT(formVariance.diffGross, settings.currency)} কম)`
                                : isEn
                                  ? 'Custom Component Split (same gross as grade)'
                                  : 'গ্রেডের সমান মোট বেতন, তবে উপাদান বিভাজন কাস্টম'}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div className="text-xs text-teal-800">
                        <span className="font-semibold">{selectedGrade.gradeName}</span>{' '}
                        {isEn ? 'matched:' : 'সংযুক্ত:'}{' '}
                        {selectedGrade.designationHint ? `${selectedGrade.designationHint} · ` : ''}
                        {isEn
                          ? 'Matches grade scale exactly (editable below for custom pay).'
                          : 'বেতন-ভাতা গ্রেডের সমান রয়েছে (প্রয়োজনে নিচে পরিবর্তন করলে কাস্টম হিসেবে চিহ্নিত হবে)।'}
                      </div>
                    );
                  })()
                ) : (
                  <div className="text-xs text-slate-500">
                    {isEn
                      ? 'Selecting a preset grade from Settings will automatically populate basic salary and allowances.'
                      : 'সেটিংস থেকে নির্ধারিত গ্রেড সিলেক্ট করলে মূল বেতন ও সকল ভাতা স্বয়ংক্রিয়ভাবে বসে যাবে।'}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    {isEn ? 'Basic Salary *' : 'মূল বেতন *'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.basicSalary}
                    onChange={(e) => setForm({...form, basicSalary: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    {isEn ? 'House Rent' : 'বাড়িভাড়া'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.houseRent}
                    onChange={(e) => setForm({...form, houseRent: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    {isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.medicalAllowance}
                    onChange={(e) => setForm({...form, medicalAllowance: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    {isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.transportAllowance}
                    onChange={(e) => setForm({...form, transportAllowance: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    {isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.otherAllowance}
                    onChange={(e) => setForm({...form, otherAllowance: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isOvertimeEligible}
                      onChange={(e) => setForm({...form, isOvertimeEligible: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-semibold text-slate-700">
                      {isEn ? 'Overtime (OT) Eligible' : 'ওভারটাইম (OT) প্রযোজ্য'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isNightAllowanceEligible}
                      onChange={(e) => setForm({...form, isNightAllowanceEligible: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-semibold text-slate-700">
                      {isEn ? 'Night Allowance Eligible' : 'নাইট ভাতা প্রযোজ্য (Night Allowance Eligible)'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isAttendanceBonusEligible}
                      onChange={(e) => setForm({...form, isAttendanceBonusEligible: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-semibold text-slate-700">
                      {isEn ? 'Attendance Bonus Eligible' : 'হাজিরা বোনাস প্রযোজ্য (Attendance Bonus Eligible)'}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn
                        ? `Custom Attendance Bonus Amount (${currencySymbol})`
                        : `নির্ধারিত হাজিরা বোনাস পরিমাণ (${currencySymbol})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      disabled={!form.isAttendanceBonusEligible}
                      value={form.isAttendanceBonusEligible ? form.attendanceBonusAmount : ''}
                      onChange={(e) => setForm({...form, attendanceBonusAmount: e.target.value})}
                      placeholder={
                        form.isAttendanceBonusEligible
                          ? `${isEn ? 'Default:' : 'ডিফল্ট:'} ${settings.defaultAttendanceBonus}`
                          : isEn
                            ? `Not Eligible (${currencySymbol}0)`
                            : `অপ্রযোজ্য (${currencySymbol}০)`
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div className="flex items-center text-xs text-slate-600 leading-relaxed">
                    {form.isAttendanceBonusEligible ? (
                      isEn ? (
                        <span>
                          Leave blank to use organization default (
                          <span className="font-mono-num font-semibold text-teal-700">
                            {formatBDT(settings.defaultAttendanceBonus, settings.currency)}
                          </span>
                          ). Automatically added to payroll when there are zero absences in the month.
                        </span>
                      ) : (
                        <span>
                          খালি রাখলে প্রতিষ্ঠানের ডিফল্ট (
                          <span className="font-mono-num font-semibold text-teal-700">
                            {formatBDT(settings.defaultAttendanceBonus, settings.currency)}
                          </span>
                          ) প্রযোজ্য হবে। মাসে কোনো অনুপস্থিতি না থাকলে এটি স্বয়ংক্রিয়ভাবে বেতন শীটে যুক্ত হবে।
                        </span>
                      )
                    ) : (
                      <span className="text-slate-500">
                        {isEn
                          ? `Attendance bonus is disabled — this employee will receive ${currencySymbol}0 bonus even with full attendance.`
                          : `হাজিরা বোনাস বন্ধ করা আছে — পূর্ণ হাজিরা থাকলেও এই কর্মীর জন্য হাজিরা বোনাস ${currencySymbol}০ গণনা হবে।`}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPfEnrolled}
                      onChange={(e) => setForm({...form, isPfEnrolled: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-semibold text-slate-700">
                      {isEn ? 'PF Enrolled' : 'প্রভিডেন্ট ফান্ড (PF) সদস্য'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isTaxExempt}
                      onChange={(e) => setForm({...form, isTaxExempt: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className="text-xs font-semibold text-slate-700">
                      {isEn ? 'Tax / TDS Exempt' : 'আয়কর (TDS) মুক্ত'}
                    </span>
                  </label>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isEn
                        ? `Fixed Monthly TDS Override (${currencySymbol})`
                        : `স্থায়ী মাসিক TDS (${currencySymbol})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      disabled={form.isTaxExempt}
                      value={form.isTaxExempt ? '' : form.monthlyTaxOverride}
                      onChange={(e) => setForm({...form, monthlyTaxOverride: e.target.value})}
                      placeholder={isEn ? 'Auto slab' : 'অটো স্ল্যাব'}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isEn ? 'e-TIN Number' : 'ই-টিন নম্বর (e-TIN)'}
                    </label>
                    <input
                      type="text"
                      value={form.tinNumber}
                      onChange={(e) => setForm({...form, tinNumber: e.target.value})}
                      placeholder={isEn ? '12-digit e-TIN' : '১২ সংখ্যার ই-টিন'}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isEn ? 'Tax Zone / Circle' : 'ট্যাক্স জোন / সার্কেল'}
                    </label>
                    <input
                      type="text"
                      value={form.taxZone}
                      onChange={(e) => setForm({...form, taxZone: e.target.value})}
                      placeholder={isEn ? 'e.g., Dhaka Zone-4' : 'যেমন: ঢাকা জোন-৪'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isEn ? 'PF Member ID' : 'PF সদস্য আইডি'}
                    </label>
                    <input
                      type="text"
                      value={form.pfMemberId}
                      onChange={(e) => setForm({...form, pfMemberId: e.target.value})}
                      placeholder={isEn ? 'e.g., PF-2025-001' : 'যেমন: PF-2025-001'}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isEn ? 'PF Join Date' : 'PF যোগদানের তারিখ'}
                    </label>
                    <input
                      type="date"
                      value={form.pfJoinDate}
                      onChange={(e) => setForm({...form, pfJoinDate: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 4: Emergency Contact & Nominee Details */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                <HeartHandshake className="h-4 w-4 text-teal-700 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? '4. Emergency Contact & Nominee Details (Compliance)'
                    : '৪. জরুরি যোগাযোগ ও নমিনির তথ্য (শ্রম আইন কমপ্লায়েন্স)'}
                </h4>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <PhoneCall className="h-3.5 w-3.5 text-rose-600" />
                    {isEn ? 'Emergency Contact Person' : 'জরুরি যোগাযোগ ব্যক্তি (Emergency Contact)'}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Contact Name' : 'যোগাযোগ ব্যক্তির নাম'}
                    </label>
                    <input
                      type="text"
                      value={form.emergencyContactName}
                      onChange={(e) => setForm({...form, emergencyContactName: e.target.value})}
                      placeholder={isEn ? 'e.g., Rafiqul Islam' : 'যেমন: মোঃ রফিকুল ইসলাম'}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Relation to Employee' : 'কর্মীর সাথে সম্পর্ক'}
                      </label>
                      <input
                        type="text"
                        value={form.emergencyContactRelation}
                        onChange={(e) =>
                          setForm({...form, emergencyContactRelation: e.target.value})
                        }
                        placeholder={isEn ? 'Father / Mother / Spouse / Sibling' : 'পিতা / মাতা / স্বামী / স্ত্রী / ভাই'}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Emergency Mobile Number' : 'জরুরি মোবাইল নম্বর'}
                      </label>
                      <input
                        type="text"
                        value={form.emergencyContactMobile}
                        onChange={(e) => setForm({...form, emergencyContactMobile: e.target.value})}
                        placeholder="018XX-XXXXXX"
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                    {isEn
                      ? 'Nominee Details (Mandatory per Labor Law)'
                      : 'নমিনির তথ্য (Nominee Details - শ্রম আইন অনুযায়ী বাধ্যতামূলক)'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Nominee Name' : 'নমিনির নাম'}
                      </label>
                      <input
                        type="text"
                        value={form.nomineeName}
                        onChange={(e) => setForm({...form, nomineeName: e.target.value})}
                        placeholder={isEn ? 'Nominee full name' : 'নমিনির পুরো নাম'}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Relation' : 'সম্পর্ক'}
                      </label>
                      <input
                        type="text"
                        value={form.nomineeRelation}
                        onChange={(e) => setForm({...form, nomineeRelation: e.target.value})}
                        placeholder={isEn ? 'e.g., Spouse / Mother / Child' : 'যেমন: স্ত্রী / মাতা / পুত্র'}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Nominee Mobile' : 'নমিনির মোবাইল'}
                      </label>
                      <input
                        type="text"
                        value={form.nomineeMobile}
                        onChange={(e) => setForm({...form, nomineeMobile: e.target.value})}
                        placeholder="019XX-XXXXXX"
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Nominee NID Number' : 'নমিনির NID নম্বর'}
                      </label>
                      <input
                        type="text"
                        value={form.nomineeNid}
                        onChange={(e) => setForm({...form, nomineeNid: e.target.value})}
                        placeholder={isEn ? 'Nominee NID number' : 'নমিনির এনআইডি নম্বর'}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 5: NID, Education, Experience & Address */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                <GraduationCap className="h-4 w-4 text-teal-700 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? '5. NID, Education, Previous Experience & Address'
                    : '৫. এনআইডি, শিক্ষা, পূর্ব অভিজ্ঞতা ও ঠিকানা'}
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'NID Number' : 'এনআইডি কার্ড নম্বর (NID Number)'}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={30}
                    value={form.nidNumber}
                    onChange={(e) => setForm({...form, nidNumber: e.target.value})}
                    placeholder={isEn ? '10, 13, or 17 digit NID number' : '১০, ১৩ বা ১৭ সংখ্যার এনআইডি নম্বর'}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Educational Qualification' : 'শিক্ষাগত যোগ্যতা (Education)'}
                  </label>
                  <input
                    list="education-list-modal"
                    value={form.education}
                    onChange={(e) => setForm({...form, education: e.target.value})}
                    placeholder={isEn ? 'e.g., HSC / Honors / Diploma / SSC' : 'যেমন: এইচএসসি / স্নাতক / ডিপ্লোমা / এসএসসি'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <datalist id="education-list-modal">
                    {(isEn ? EDUCATION_OPTIONS_EN : EDUCATION_OPTIONS).map((edu) => (
                      <option key={edu} value={edu} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Previous Work Experience' : 'পূর্ব কাজের অভিজ্ঞতা (Previous Experience)'}
                  </label>
                  <input
                    type="text"
                    value={form.experienceDetails}
                    onChange={(e) => setForm({...form, experienceDetails: e.target.value})}
                    placeholder={
                      isEn
                        ? 'e.g., 2 yrs Executive at ABC Ltd.'
                        : 'যেমন: এবিসি লিমিটেডে ২ বছর এক্সিকিউটিভ'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      <CreditCard className="h-4 w-4 text-teal-700" />
                      <span>
                        {isEn
                          ? 'Salary Payment & Banking Details'
                          : 'বেতন পরিশোধ ও ব্যাংকিং তথ্য'}
                      </span>
                    </div>
                    {selectedPaymentMethod && selectedPaymentMethod.category !== 'cash' && form.name.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            accountHolderName: prev.name.trim(),
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800"
                      >
                        <Copy className="h-3 w-3" />
                        {isEn ? 'Use Employee Name as Account Holder' : 'কর্মীর নামই অ্যাকাউন্ট হোল্ডার'}
                      </button>
                    )}
                  </div>

                  {paymentMethods.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          {isEn ? 'Payment Method' : 'পেমেন্ট মাধ্যম'}
                        </label>
                        <select
                          value={form.paymentMethodId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            const nextMethod = paymentMethods.find((m) => String(m.id) === nextId);
                            setForm((prev) => ({
                              ...prev,
                              paymentMethodId: nextId,
                              bankName:
                                nextMethod?.category === 'cash'
                                  ? ''
                                  : nextMethod?.category === 'mfs'
                                    ? nextMethod.nameEn
                                    : prev.bankName,
                              accountHolderName:
                                nextMethod?.category === 'cash'
                                  ? ''
                                  : prev.accountHolderName || prev.name.trim(),
                              accountNumber: nextMethod?.category === 'cash' ? '' : prev.accountNumber,
                              branchName: nextMethod?.category === 'cash' ? '' : prev.branchName,
                              routingNumber: nextMethod?.category === 'cash' ? '' : prev.routingNumber,
                            }));
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                        >
                          <option value="">
                            {isEn ? '-- Select Method --' : '-- মাধ্যম নির্বাচন করুন --'}
                          </option>
                          {selectablePaymentMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {isEn ? m.nameEn : m.nameBn}
                              {!m.isActive ? (isEn ? ' (Inactive)' : ' (নিষ্ক্রিয়)') : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedPaymentMethod?.category === 'cash' ? (
                        <div className="sm:col-span-1 lg:col-span-2 flex items-end pb-1">
                          <p className="text-xs text-slate-600">
                            {isEn
                              ? 'Salary will be disbursed in cash at hand. No bank account or wallet number is required.'
                              : 'বেতন হাতে নগদ পরিশোধ করা হবে। ব্যাংক বা মোবাইল ওয়ালেট নম্বরের প্রয়োজন নেই।'}
                          </p>
                        </div>
                      ) : selectedPaymentMethod ? (
                        <>
                          {(selectedPaymentMethod.requiresBankDetails || selectedPaymentMethod.category === 'bank') && (
                            <>
                              <div>
                                <label className="block text-xs font-semibold text-slate-700">
                                  {isEn ? 'Bank Name' : 'ব্যাংকের নাম'}
                                </label>
                                <input
                                  type="text"
                                  value={form.bankName}
                                  onChange={(e) => setForm({...form, bankName: e.target.value})}
                                  placeholder="e.g., Dutch-Bangla Bank, BRAC Bank"
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-700">
                                  {isEn ? 'Branch Name' : 'শাখার নাম (Branch)'}
                                </label>
                                <input
                                  type="text"
                                  value={form.branchName}
                                  onChange={(e) => setForm({...form, branchName: e.target.value})}
                                  placeholder="e.g., Savar / Ashulia Branch"
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                                />
                              </div>
                            </>
                          )}

                          <div>
                            <label className="block text-xs font-semibold text-slate-700">
                              {isEn ? 'Account / Wallet Holder Name' : 'হিসাবধারীর নাম'}
                            </label>
                            <input
                              type="text"
                              value={form.accountHolderName}
                              onChange={(e) => setForm({...form, accountHolderName: e.target.value})}
                              placeholder={form.name || (isEn ? 'Full name as in bank/MFS' : 'ব্যাংক/ওয়ালেট অনুযায়ী নাম')}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          {selectedPaymentMethod.requiresAccountNumber && (
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                {selectedPaymentMethod.category === 'mfs'
                                  ? isEn
                                    ? `${selectedPaymentMethod.nameEn} Mobile / Wallet No.`
                                    : `${selectedPaymentMethod.nameBn} মোবাইল / ওয়ালেট নম্বর`
                                  : isEn
                                    ? 'Account Number'
                                    : 'অ্যাকাউন্ট নম্বর'}
                              </label>
                              <input
                                type="text"
                                value={form.accountNumber}
                                onChange={(e) => setForm({...form, accountNumber: e.target.value})}
                                placeholder={
                                  selectedPaymentMethod.category === 'mfs'
                                    ? '01XXXXXXXXX'
                                    : 'e.g., 105.101.45892'
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}

                          {(selectedPaymentMethod.requiresBankDetails || selectedPaymentMethod.category === 'bank') && (
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                {isEn ? 'Routing Number' : 'রাউটিং নম্বর (Routing No.)'}
                              </label>
                              <input
                                type="text"
                                value={form.routingNumber}
                                onChange={(e) => setForm({...form, routingNumber: e.target.value})}
                                placeholder="e.g., 090260432"
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="sm:col-span-1 lg:col-span-2 flex items-end pb-1">
                          <p className="text-xs text-slate-500">
                            {isEn
                              ? 'Select a payment method to enter structured Bank or MFS details.'
                              : 'ব্যাংক বা MFS তথ্য দিতে একটি পেমেন্ট মাধ্যম নির্বাচন করুন।'}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={form.bankInfo}
                      onChange={(e) => setForm({...form, bankInfo: e.target.value})}
                      placeholder={
                        isEn
                          ? 'bKash / Nagad / Rocket / Bank Account No. & Branch Name'
                          : 'বিকাশ / নগদ / রকেট / ব্যাংক হিসাব নম্বর ও শাখার নাম'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  )}
                </div>

                <div className="sm:col-span-1 lg:col-span-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Present Address' : 'বর্তমান ঠিকানা (Present Address)'}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={250}
                    value={form.presentAddress}
                    onChange={(e) => setForm({...form, presentAddress: e.target.value})}
                    placeholder={isEn ? 'House, Road, Area, Thana, District' : 'বাড়ি, রোড, এলাকা, থানা, জেলা'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-1 lg:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Permanent Address' : 'স্থায়ী ঠিকানা (Permanent Address)'}
                    </label>
                    {form.presentAddress.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            permanentAddress: prev.presentAddress,
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800"
                      >
                        <Copy className="h-3 w-3" />
                        {isEn ? 'Same as Present Address' : 'বর্তমান ঠিকানার মতোই'}
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    maxLength={250}
                    value={form.permanentAddress}
                    onChange={(e) => setForm({...form, permanentAddress: e.target.value})}
                    placeholder={isEn ? 'Village/Post Office, Upazila, District' : 'গ্রাম/ডাকঘর, উপজেলা, জেলা'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Section 6: Secure Compliance Documents */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                <FileText className="h-4 w-4 text-teal-700 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? '6. Compliance Documents & Attachments'
                    : '৬. ডকুমেন্ট ও নথিপত্র সংরক্ষণ'}
                </h4>
              </div>
              {editingEmployee ? (
                <EmployeeDocumentsPanel
                  employeeId={editingEmployee.employeeId}
                  settings={settings}
                  canManage
                />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
                  {isEn
                    ? 'Save the new employee first, then reopen Edit Profile or Employee Profile to securely upload NID, Appointment Letter, e-TIN, and certificates.'
                    : 'প্রথমে নতুন কর্মীর তথ্য সংরক্ষণ করুন। এরপর প্রোফাইল বা সম্পাদনা মোড খুলে এনআইডি, নিয়োগপত্র, ই-টিন ও অন্যান্য সনদ নিরাপদে আপলোড করতে পারবেন।'}
                </div>
              )}
            </div>
          </div>

          {(formError || duplicateIdWarning) && (
            <div className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800 sm:px-6">
              {formError || duplicateIdWarning}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:px-6">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {isEn ? 'Cancel' : 'বাতিল'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving
                ? isEn
                  ? 'Saving...'
                  : 'সংরক্ষণ হচ্ছে...'
                : editingEmployee
                  ? isEn
                    ? 'Save Changes'
                    : 'আপডেট সংরক্ষণ'
                  : isEn
                    ? 'Add Employee'
                    : 'শ্রমিক যোগ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
