import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Edit2,
  Moon,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import {apiFetch} from '../utils/authClient';
import {
  BENGALI_WEEKDAYS_SHORT,
  calculateShiftDurationHours,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatMonthLabel,
  formatShiftTime12h,
  getCurrencySymbol,
  SHIFT_COLOR_STYLES,
} from '../shared/formatters';
import {
  type AppSettings,
  type Department,
  type Employee,
  type MonthConfig,
  type ShiftColorKey,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import HelpTooltip from './HelpTooltip';
import {useEscapeKey} from '../hooks/useEscapeKey';

interface SettingsShiftsTabProps {
  shifts: ShiftDefinition[];
  employees: Employee[];
  departments: Department[];
  monthConfig: MonthConfig;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

interface ShiftFormState {
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: string;
  graceMinutes: string;
  isNightShift: boolean;
  nightAllowanceRate: string;
  colorKey: ShiftColorKey;
  sortOrder: string;
}

const emptyShiftForm = (nextOrder: number): ShiftFormState => ({
  code: '',
  name: '',
  startTime: '08:00',
  endTime: '17:00',
  breakMinutes: '60',
  graceMinutes: '15',
  isNightShift: false,
  nightAllowanceRate: '100',
  colorKey: 'teal',
  sortOrder: String(nextOrder),
});

export default function SettingsShiftsTab({
  shifts,
  employees,
  departments,
  monthConfig,
  settings,
  onRefresh,
  onOpenEmployeeProfile,
}: SettingsShiftsTabProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency, settings.currencySymbol);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Shift Add / Edit modal
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftDefinition | null>(null);
  const [shiftForm, setShiftForm] = useState<ShiftFormState>(() => emptyShiftForm(1));
  const [shiftFormError, setShiftFormError] = useState('');
  const [shiftSaving, setShiftSaving] = useState(false);

  // Shift Delete
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<ShiftDefinition | null>(null);
  const [deletingShift, setDeletingShift] = useState(false);

  // View Shift Members Modal
  const [viewMembersShift, setViewMembersShift] = useState<ShiftDefinition | null>(null);
  const [memberSearch, setMemberSearch] = useState('');

  // Bulk Employee Shift Assignment Modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkDeptFilter, setBulkDeptFilter] = useState('ALL');
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkSelectedEmpIds, setBulkSelectedEmpIds] = useState<string[]>([]);
  const [bulkTargetShiftId, setBulkTargetShiftId] = useState<string>('');
  const [bulkOffDays, setBulkOffDays] = useState<number[]>([5]); // Default Friday (5)
  const [bulkApplyToCurrentMonth, setBulkApplyToCurrentMonth] = useState(true);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState('');

  useEscapeKey(shiftModalOpen && !shiftSaving, () => setShiftModalOpen(false));
  useEscapeKey(Boolean(viewMembersShift), () => setViewMembersShift(null));
  useEscapeKey(bulkModalOpen && !bulkSaving, () => setBulkModalOpen(false));

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active'),
    [employees]
  );

  const durationPreview = useMemo(() => {
    return calculateShiftDurationHours(
      shiftForm.startTime,
      shiftForm.endTime,
      Number(shiftForm.breakMinutes) || 0,
      settings.language
    );
  }, [shiftForm.startTime, shiftForm.endTime, shiftForm.breakMinutes, settings.language]);

  const openAddShiftModal = () => {
    setEditingShift(null);
    setShiftForm(emptyShiftForm(shifts.length + 1));
    setShiftFormError('');
    setShiftModalOpen(true);
  };

  const openEditShiftModal = (shift: ShiftDefinition) => {
    setEditingShift(shift);
    setShiftForm({
      code: shift.code,
      name: shift.name,
      startTime: shift.startTime,
      endTime: shift.endTime,
      breakMinutes: String(shift.breakMinutes ?? 60),
      graceMinutes: String(shift.graceMinutes ?? 0),
      isNightShift: shift.isNightShift,
      nightAllowanceRate: String(shift.nightAllowanceRate ?? 0),
      colorKey: shift.colorKey || 'teal',
      sortOrder: String(shift.sortOrder || 1),
    });
    setShiftFormError('');
    setShiftModalOpen(true);
  };

  const handleSaveShift = async (e: FormEvent) => {
    e.preventDefault();
    setShiftFormError('');
    const code = shiftForm.code.trim().toUpperCase();
    const name = shiftForm.name.trim();

    if (!code || !name) {
      setShiftFormError(
        isEn
          ? 'Shift code and shift name are required.'
          : 'শিফট কোড এবং নাম অবশ্যই পূরণ করতে হবে।'
      );
      return;
    }

    const nightRate = Number(shiftForm.nightAllowanceRate);
    if (shiftForm.isNightShift && (!Number.isFinite(nightRate) || nightRate < 0)) {
      setShiftFormError(
        isEn
          ? 'Night allowance rate cannot be negative.'
          : 'নাইট ভাতার পরিমাণ ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    setShiftSaving(true);
    try {
      const url = editingShift ? `/api/shifts/${editingShift.id}` : '/api/shifts';
      const method = editingShift ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          code,
          name,
          startTime: shiftForm.startTime,
          endTime: shiftForm.endTime,
          breakMinutes: Math.max(0, Number(shiftForm.breakMinutes) || 0),
          graceMinutes: Math.max(0, Number(shiftForm.graceMinutes) || 0),
          isNightShift: shiftForm.isNightShift,
          nightAllowanceRate: shiftForm.isNightShift ? nightRate : 0,
          colorKey: shiftForm.colorKey,
          sortOrder: Math.max(1, Number(shiftForm.sortOrder) || 1),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setShiftFormError(
          data.error || (isEn ? 'Failed to save shift.' : 'শিফট সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setShiftModalOpen(false);
      setStatusMsg(
        editingShift
          ? isEn
            ? `Shift "${code}" updated successfully.`
            : `শিফট "${code}" সফলভাবে আপডেট করা হয়েছে।`
          : isEn
            ? `New shift "${code}" created.`
            : `নতুন শিফট "${code}" তৈরি করা হয়েছে।`
      );
      await onRefresh();
    } catch {
      setShiftFormError(
        isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setShiftSaving(false);
    }
  };

  const confirmDeleteShift = async () => {
    if (!deleteShiftTarget) return;
    setDeletingShift(true);
    setErrorMsg('');
    try {
      const res = await apiFetch(`/api/shifts/${deleteShiftTarget.id}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Failed to delete shift.' : 'শিফট মুছে ফেলা যায়নি।')
        );
      } else {
        setStatusMsg(
          isEn
            ? `Shift "${deleteShiftTarget.code}" deleted.`
            : `শিফট "${deleteShiftTarget.code}" মুছে ফেলা হয়েছে।`
        );
        await onRefresh();
      }
      setDeleteShiftTarget(null);
    } catch {
      setErrorMsg(
        isEn ? 'Lost connection to server.' : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'
      );
      setDeleteShiftTarget(null);
    } finally {
      setDeletingShift(false);
    }
  };

  // Filtered employees for bulk assignment modal
  const bulkCandidateEmployees = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase();
    return activeEmployees.filter((e) => {
      if (bulkDeptFilter !== 'ALL' && e.department !== bulkDeptFilter) return false;
      if (!q) return true;
      return (
        e.employeeId.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q)
      );
    });
  }, [activeEmployees, bulkDeptFilter, bulkSearch]);

  const openBulkModal = (initialShiftId?: number) => {
    setBulkDeptFilter('ALL');
    setBulkSearch('');
    setBulkTargetShiftId(
      initialShiftId != null
        ? String(initialShiftId)
        : shifts[0]
          ? String(shifts[0].id)
          : ''
    );
    setBulkOffDays([5]); // Friday default
    setBulkApplyToCurrentMonth(true);
    setBulkError('');
    // By default, select all active candidates
    setBulkSelectedEmpIds(activeEmployees.map((e) => e.employeeId));
    setBulkModalOpen(true);
  };

  const toggleBulkEmployee = (empId: string) => {
    setBulkSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const toggleSelectAllCandidates = () => {
    const candidateIds = bulkCandidateEmployees.map((e) => e.employeeId);
    const allSelected = candidateIds.every((id) => bulkSelectedEmpIds.includes(id));
    if (allSelected) {
      setBulkSelectedEmpIds((prev) => prev.filter((id) => !candidateIds.includes(id)));
    } else {
      setBulkSelectedEmpIds((prev) => Array.from(new Set([...prev, ...candidateIds])));
    }
  };

  const toggleBulkOffDay = (dayIdx: number) => {
    setBulkOffDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort()
    );
  };

  const handleSaveBulkAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (bulkSelectedEmpIds.length === 0) {
      setBulkError(
        isEn ? 'Please select at least one employee.' : 'কমপক্ষে একজন কর্মী নির্বাচন করুন।'
      );
      return;
    }
    setBulkSaving(true);
    setBulkError('');
    try {
      const res = await apiFetch('/api/shifts/bulk-assign', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeIds: bulkSelectedEmpIds,
          defaultShiftId: bulkTargetShiftId ? Number(bulkTargetShiftId) : null,
          defaultOffDays: bulkOffDays,
          applyToRosterMonth: bulkApplyToCurrentMonth
            ? {year: monthConfig.year, month: monthConfig.month}
            : null,
        }),
      });
      const data = (await res.json()) as {error?: string; updatedCount?: number};
      if (!res.ok) {
        setBulkError(data.error || (isEn ? 'Bulk assignment failed.' : 'বাল্ক অ্যাসাইনমেন্ট ব্যর্থ হয়েছে।'));
        return;
      }
      setBulkModalOpen(false);
      const count = data.updatedCount ?? bulkSelectedEmpIds.length;
      const monthLabelStr = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);
      setStatusMsg(
        isEn
          ? `Successfully updated default shift & weekly off days for ${count} employee(s)${
              bulkApplyToCurrentMonth ? ` and applied to the ${monthLabelStr} roster.` : '.'
            }`
          : `সফলভাবে ${count} জন কর্মীর ডিফল্ট শিফট ও সাপ্তাহিক ছুটি আপডেট করা হয়েছে${
              bulkApplyToCurrentMonth ? ` এবং ${monthLabelStr} মাসের রোস্টারে প্রয়োগ করা হয়েছে।` : '।'
            }`
      );
      await onRefresh();
    } catch {
      setBulkError(
        isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setBulkSaving(false);
    }
  };

  // Members of viewed shift
  const membersOfViewedShift = useMemo(() => {
    if (!viewMembersShift) return [];
    const q = memberSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (e.defaultShiftId !== viewMembersShift.id) return false;
      if (!q) return true;
      return (
        e.employeeId.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q)
      );
    });
  }, [viewMembersShift, employees, memberSearch]);

  return (
    <div className="space-y-6">
      {/* Shift Management Header Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn
                  ? 'Shift Policies & Working Schedules'
                  : 'শিফট ব্যবস্থাপনা ও কাজের সময়সূচি (Shift Policies)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Configure factory work shifts, schedules, breaks, grace/late time, and night allowances. Assign shifts and weekly off days to employees in one click.'
                : 'ফ্যাক্টরির কাজের শিফট তৈরি, সময়সূচি, বিরতি, লেট/গ্রেস টাইম এবং নাইট ভাতা নির্ধারণ করুন। এখান থেকে এক ক্লিকে কর্মীদের মাঝে শিফট ও ছুটি বরাদ্দ করা যায়।'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => openBulkModal()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <Users className="h-4 w-4 text-teal-700 shrink-0" />
              {isEn ? 'Bulk Assign Shifts & Off Days' : 'একসাথে কর্মীদের শিফট ও ছুটি বরাদ্দ'}
            </button>
            <button
              type="button"
              onClick={openAddShiftModal}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="h-4 w-4 shrink-0" />
              {isEn ? 'Create New Shift' : 'নতুন শিফট তৈরি করুন'}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
            <span>{statusMsg}</span>
            <button
              type="button"
              onClick={() => setStatusMsg('')}
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-rose-700 hover:text-rose-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Shifts Table */}
        {shifts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <Clock className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {isEn ? 'No shifts created yet' : 'কোনো শিফট এখনো তৈরি করা হয়নি'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Add your first shift to manage daily factory operations.'
                : 'ফ্যাক্টরির দৈনিক কার্যক্রম পরিচালনার জন্য প্রথম শিফট যোগ করুন।'}
            </p>
            <button
              type="button"
              onClick={openAddShiftModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              {isEn ? 'Add First Shift' : 'প্রথম শিফট যোগ করুন'}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3.5 py-3">{isEn ? 'Code' : 'কোড'}</th>
                  <th className="px-3.5 py-3">{isEn ? 'Shift Name' : 'শিফটের নাম'}</th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    {isEn ? 'Schedule (12-hr)' : 'সময়সূচি (১২ ঘণ্টা)'}
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap text-center">
                    {isEn ? 'Work Hours & Break' : 'কাজের সময় ও বিরতি'}
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap text-center">
                    {isEn ? 'Grace / Late Time' : 'গ্রেস / লেট টাইম'}
                  </th>
                  <th className="px-3.5 py-3 whitespace-nowrap">
                    {isEn ? 'Type & Night Allowance' : 'ধরন ও নাইট ভাতা'}
                  </th>
                  <th className="px-3.5 py-3 text-right whitespace-nowrap">
                    {isEn ? 'Assigned Staff' : 'নিয়োজিত কর্মী'}
                  </th>
                  <th className="px-3.5 py-3 text-right">{isEn ? 'Actions' : 'কার্যক্রম'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shifts.map((shift) => {
                  const style = SHIFT_COLOR_STYLES[shift.colorKey] || SHIFT_COLOR_STYLES.teal;
                  const duration = calculateShiftDurationHours(
                    shift.startTime,
                    shift.endTime,
                    shift.breakMinutes,
                    settings.language
                  );
                  return (
                    <tr key={shift.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center justify-center rounded border px-2.5 py-1 font-mono-num text-xs font-bold ${style.cellClass}`}
                        >
                          {shift.code}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-semibold text-slate-900">{shift.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {isEn ? `Order: ${shift.sortOrder}` : `সিরিয়াল: ${shift.sortOrder}`}
                        </div>
                      </td>
                      <td className="font-mono-num px-3.5 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {formatShiftTime12h(shift.startTime)} – {formatShiftTime12h(shift.endTime)}
                      </td>
                      <td className="px-3.5 py-3 text-center whitespace-nowrap">
                        <div className="font-mono-num font-semibold text-slate-800">
                          {duration.formattedDuration}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {isEn ? `Break: ${shift.breakMinutes} min` : `বিরতি: ${shift.breakMinutes} মি.`}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-center whitespace-nowrap">
                        <span className="font-mono-num inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">
                          {shift.graceMinutes
                            ? isEn
                              ? `${shift.graceMinutes} min`
                              : `${shift.graceMinutes} মিনিট`
                            : isEn
                              ? '0 min'
                              : '০ মিনিট'}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 text-xs whitespace-nowrap">
                        {shift.isNightShift ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-indigo-800">
                            <Moon className="h-3.5 w-3.5" />
                            {isEn
                              ? `Night Shift · ${formatBDT(shift.nightAllowanceRate, settings.currency)} / night`
                              : `নাইট শিফট · ${formatBDT(shift.nightAllowanceRate, settings.currency)} / রাত`}
                          </span>
                        ) : (
                          <span className="text-slate-600">
                            {isEn ? 'Regular Day Shift' : 'সাধারণ দিন শিফট'}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setMemberSearch('');
                            setViewMembersShift(shift);
                          }}
                          title={isEn ? 'View employees in this shift' : 'এই শিফটের কর্মী তালিকা দেখুন'}
                          className="font-mono-num inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 hover:border-teal-600 hover:text-teal-700"
                        >
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          <span>{shift.employeeCount ?? 0} {isEn ? 'staff' : 'জন'}</span>
                        </button>
                      </td>
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openBulkModal(shift.id)}
                            title={isEn ? 'Assign employees to this shift' : 'এই শিফটে কর্মী বরাদ্দ করুন'}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-teal-50 hover:text-teal-700"
                          >
                            <Users className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditShiftModal(shift)}
                            title={isEn ? 'Edit shift' : 'শিফট এডিট করুন'}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteShiftTarget(shift)}
                            title={isEn ? 'Delete shift' : 'শিফট মুছে ফেলুন'}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Shift Modal */}
      {shiftModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">
                  {editingShift
                    ? isEn
                      ? `Edit Shift — ${editingShift.code}`
                      : `শিফট সম্পাদনা — ${editingShift.code}`
                    : isEn
                      ? 'Create New Custom Shift'
                      : 'নতুন কাস্টম শিফট তৈরি'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShiftModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveShift} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {shiftFormError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {shiftFormError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Shift Code *' : 'শিফট কোড *'}
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      placeholder={isEn ? 'e.g. D, E, N, S1' : 'যেমন: D, E, N, S1'}
                      value={shiftForm.code}
                      onChange={(e) =>
                        setShiftForm({...shiftForm, code: e.target.value.toUpperCase()})
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm uppercase focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Shift Name *' : 'শিফটের নাম *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isEn ? 'e.g. Morning Shift / Special Day Shift' : 'যেমন: সকাল শিফট / স্পেশাল ডে শিফট'}
                      value={shiftForm.name}
                      onChange={(e) => setShiftForm({...shiftForm, name: e.target.value})}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Start Time' : 'শুরুর সময় (Start Time)'}
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftForm.startTime}
                      onChange={(e) => setShiftForm({...shiftForm, startTime: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'End Time' : 'শেষের সময় (End Time)'}
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftForm.endTime}
                      onChange={(e) => setShiftForm({...shiftForm, endTime: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <span>{isEn ? 'Break (Minutes)' : 'বিরতি (Break Minutes)'}</span>
                      <HelpTooltip
                        text={
                          isEn
                            ? 'Unpaid meal/rest break deducted from the total shift span when calculating net work hours.'
                            : 'শিফটের মোট সময় থেকে খাবার/বিশ্রামের বিরতি বাদ দিয়ে নিট কাজের ঘণ্টা হিসাব করা হয়।'
                        }
                        ariaLabel={isEn ? 'Break minutes info' : 'বিরতি মিনিট তথ্য'}
                      />
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="300"
                      step="5"
                      value={shiftForm.breakMinutes}
                      onChange={(e) => setShiftForm({...shiftForm, breakMinutes: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <span>
                        {isEn ? 'Grace / Late Time (Minutes)' : 'লেট / গ্রেস টাইম (Grace Minutes)'}
                      </span>
                      <HelpTooltip
                        align="right"
                        text={
                          isEn
                            ? 'Allowed minutes after shift start before an employee is marked Late. For example, 15 min on a 08:00 shift means 08:15 is on time.'
                            : 'শিফট শুরুর পর কত মিনিট পর্যন্ত দেরিতে এলেও লেট ধরা হবে না। যেমন ০৮:০০ শিফটে ১৫ মিনিট হলে ০৮:১৫ পর্যন্ত সময়মতো ধরা হয়।'
                        }
                        ariaLabel={isEn ? 'Grace minutes info' : 'গ্রেস টাইম তথ্য'}
                      />
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="180"
                      step="5"
                      placeholder={isEn ? 'e.g. 15 minutes' : 'যেমন: ১৫ মিনিট'}
                      value={shiftForm.graceMinutes}
                      onChange={(e) => setShiftForm({...shiftForm, graceMinutes: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Duration Live Preview Badge */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs flex items-center justify-between">
                  <span className="text-slate-600">
                    {isEn ? 'Calculated Net Work Hours:' : 'হিসাবকৃত নিট কাজের সময়:'}
                  </span>
                  <span className="font-mono-num font-bold text-teal-800">
                    {durationPreview.formattedDuration} ({durationPreview.netHoursDecimal}{' '}
                    {isEn ? 'hrs' : 'ঘণ্টা'})
                  </span>
                </div>

                {/* Night shift toggle & allowance */}
                <div className="space-y-3 rounded-lg border border-slate-200 p-3.5 bg-slate-50">
                  <div className="flex items-center gap-1.5">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={shiftForm.isNightShift}
                        onChange={(e) =>
                          setShiftForm({...shiftForm, isNightShift: e.target.checked})
                        }
                        className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                      />
                      {isEn ? 'This is a Night Shift' : 'এটি একটি নাইট শিফট (Night Shift)'}
                    </label>
                    <HelpTooltip
                      text={
                        isEn
                          ? 'Enables automatic cross-day punch pairing (evening IN paired with next morning OUT) and unlocks per-night allowance calculation.'
                          : 'এটি চালু করলে রাতের IN পাঞ্চের সাথে পরদিন সকালের OUT পাঞ্চ স্বয়ংক্রিয়ভাবে জোড়া লাগবে এবং প্রতি রাতের নাইট ভাতা হিসাব করা যাবে।'
                      }
                      ariaLabel={isEn ? 'Night shift info' : 'নাইট শিফট তথ্য'}
                    />
                  </div>

                  {shiftForm.isNightShift && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn
                          ? `Night Allowance per Night (${currSym})`
                          : `প্রতি রাতের নাইট ভাতা (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={shiftForm.nightAllowanceRate}
                        onChange={(e) =>
                          setShiftForm({...shiftForm, nightAllowanceRate: e.target.value})
                        }
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isEn
                          ? 'When employees work in this shift, monthly night allowance will be added based on their present nights.'
                          : 'কর্মীরা এই শিফটে কাজ করলে উপস্থিতি অনুযায়ী এই হারে মাসিক নাইট ভাতা যুক্ত হবে।'}
                      </p>
                    </div>
                  )}
                </div>

                {/* Color Scheme Picker */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {isEn ? 'Select Shift Color' : 'শিফটের রঙ নির্বাচন করুন'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      Object.keys(SHIFT_COLOR_STYLES) as ShiftColorKey[]
                    ).map((cKey) => {
                      const c = SHIFT_COLOR_STYLES[cKey];
                      const active = shiftForm.colorKey === cKey;
                      return (
                        <button
                          key={cKey}
                          type="button"
                          onClick={() => setShiftForm({...shiftForm, colorKey: cKey})}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-100 text-slate-900 font-bold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`h-3 w-3 rounded-full ${c.swatchClass}`} />
                          <span className="truncate">{isEn ? c.labelEn : c.labelBn}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Sort Order' : 'সিরিয়াল নম্বর (Sort Order)'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={shiftForm.sortOrder}
                    onChange={(e) => setShiftForm({...shiftForm, sortOrder: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setShiftModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={shiftSaving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {shiftSaving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : isEn
                      ? 'Save Shift'
                      : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Shift Members Modal */}
      {viewMembersShift && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {viewMembersShift.name} ({viewMembersShift.code}) —{' '}
                  {isEn ? 'Assigned Employees' : 'নিয়োজিত কর্মী'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? `${viewMembersShift.employeeCount ?? 0} employee(s) assigned to this shift by default.`
                    : `ডিফল্টভাবে এই শিফটে মোট ${viewMembersShift.employeeCount ?? 0} জন কর্মী যুক্ত আছেন।`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewMembersShift(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder={isEn ? 'Search ID, name or department...' : 'আইডি, নাম বা ডিপার্টমেন্ট খুঁজুন...'}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
              />
              <span className="font-mono-num text-xs text-slate-500 whitespace-nowrap">
                {membersOfViewedShift.length} {isEn ? 'staff' : 'জন'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {membersOfViewedShift.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {isEn ? 'No employees found.' : 'কোনো কর্মী পাওয়া যায়নি।'}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">{isEn ? 'ID & Name' : 'আইডি ও নাম'}</th>
                        <th className="px-3 py-2">
                          {isEn ? 'Department & Designation' : 'ডিপার্টমেন্ট ও পদবি'}
                        </th>
                        <th className="px-3 py-2">{isEn ? 'Line / Section' : 'লাইন / সেকশন'}</th>
                        <th className="px-3 py-2 whitespace-nowrap">
                          {isEn ? 'Default Off Days' : 'ডিফল্ট ছুটি'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {membersOfViewedShift.map((emp) => {
                        const offDays =
                          emp.defaultOffDays && emp.defaultOffDays.length > 0
                            ? emp.defaultOffDays
                            : [5];
                        return (
                          <tr key={emp.id} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2">
                              <div>
                                <ClickableWorkerTrigger
                                  employeeId={emp.employeeId}
                                  label={emp.employeeId}
                                  variant="id"
                                  language={settings.language}
                                  onOpenProfile={onOpenEmployeeProfile}
                                />
                              </div>
                              <div>
                                <ClickableWorkerTrigger
                                  employeeId={emp.employeeId}
                                  label={emp.name}
                                  variant="name"
                                  language={settings.language}
                                  onOpenProfile={onOpenEmployeeProfile}
                                  className="text-slate-600"
                                />
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-800">{emp.department}</div>
                              <div className="text-slate-500 text-[11px]">{emp.designation}</div>
                            </td>
                            <td className="px-3 py-2 text-slate-600">{emp.section || '—'}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <div className="flex flex-wrap gap-1">
                                {offDays.map((d) => (
                                  <span
                                    key={d}
                                    className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800"
                                  >
                                    {(isEn ? ENGLISH_WEEKDAYS_SHORT : BENGALI_WEEKDAYS_SHORT)[d]}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  const s = viewMembersShift;
                  setViewMembersShift(null);
                  openBulkModal(s.id);
                }}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                {isEn ? '+ Assign More Employees to This Shift' : '+ এই শিফটে আরও কর্মী যুক্ত করুন'}
              </button>
              <button
                type="button"
                onClick={() => setViewMembersShift(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Close' : 'বন্ধ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Employee Shift Assignment Modal */}
      {bulkModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">
                  {isEn
                    ? 'Bulk Assign Shifts & Weekly Off Days'
                    : 'একসাথে কর্মীদের শিফট ও সাপ্তাহিক ছুটি বরাদ্দ'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBulkAssignment} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {bulkError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {bulkError}
                  </div>
                )}

                {/* Target Shift & Target Off Days */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Select Default Shift *' : 'নির্ধারিত ডিফল্ট শিফট নির্বাচন করুন *'}
                    </label>
                    <select
                      value={bulkTargetShiftId}
                      onChange={(e) => setBulkTargetShiftId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">
                        {isEn ? '-- Unassigned (None) --' : '-- শিফট অনির্ধারিত (কোনোটি নয়) --'}
                      </option>
                      {shifts.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name} ({formatShiftTime12h(s.startTime)}–
                          {formatShiftTime12h(s.endTime)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Default Weekly Off Days' : 'ডিফল্ট সাপ্তাহিক ছুটি (Weekly Off Days)'}
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {(isEn ? ENGLISH_WEEKDAYS_SHORT : BENGALI_WEEKDAYS_SHORT).map((name, idx) => {
                        const active = bulkOffDays.includes(idx);
                        return (
                          <button
                            key={name}
                            type="button"
                            onClick={() => toggleBulkOffDay(idx)}
                            className={`rounded border px-2 py-1 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-sky-600 bg-sky-600 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Apply to current month roster checkbox */}
                <label className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-medium text-teal-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkApplyToCurrentMonth}
                    onChange={(e) => setBulkApplyToCurrentMonth(e.target.checked)}
                    className="h-4 w-4 rounded border-teal-300 text-teal-700"
                  />
                  {isEn ? (
                    <span>
                      Also apply this shift &amp; weekly off days immediately to the{' '}
                      <strong>{formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}</strong> roster
                    </span>
                  ) : (
                    <span>
                      বর্তমান <strong>{formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}</strong> মাসের রোস্টার ক্যালেন্ডারেও এই শিফট ও সাপ্তাহিক ছুটি এখনই প্রয়োগ করুন
                    </span>
                  )}
                </label>

                {/* Filter and selection tools for employees */}
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      {isEn
                        ? `Select Target Employees (${bulkSelectedEmpIds.length} selected)`
                        : `লক্ষ্যভুক্ত কর্মী নির্বাচন করুন (${bulkSelectedEmpIds.length} জন নির্বাচিত)`}
                    </label>
                    <button
                      type="button"
                      onClick={toggleSelectAllCandidates}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      {bulkCandidateEmployees.every((e) =>
                        bulkSelectedEmpIds.includes(e.employeeId)
                      )
                        ? isEn
                          ? 'Deselect all in list'
                          : 'এই তালিকার সবার নির্বাচন বাদ দিন'
                        : isEn
                          ? 'Select all in list'
                          : 'এই তালিকার সবাইকে নির্বাচন করুন'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={bulkDeptFilter}
                      onChange={(e) => setBulkDeptFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">
                        {isEn
                          ? `All Departments (${activeEmployees.length} staff)`
                          : `সকল ডিপার্টমেন্ট (${activeEmployees.length} জন)`}
                      </option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={bulkSearch}
                        onChange={(e) => setBulkSearch(e.target.value)}
                        placeholder={isEn ? 'Search ID or name...' : 'আইডি বা নাম খুঁজুন...'}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Employee list container */}
                  <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {bulkCandidateEmployees.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        {isEn ? 'No matching employees found.' : 'কোনো কর্মী মেলেনি।'}
                      </div>
                    ) : (
                      bulkCandidateEmployees.map((emp) => {
                        const checked = bulkSelectedEmpIds.includes(emp.employeeId);
                        const curShift = shifts.find((s) => s.id === emp.defaultShiftId);
                        return (
                          <div
                            key={emp.id}
                            onClick={() => toggleBulkEmployee(emp.employeeId)}
                            className={`flex items-center justify-between p-2.5 text-xs hover:bg-slate-50 cursor-pointer ${
                              checked ? 'bg-teal-50/40' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBulkEmployee(emp.employeeId)}
                                onClick={(e) => e.stopPropagation()}
                                className="h-4 w-4 rounded border-slate-300 text-teal-700"
                              />
                              <div>
                                <ClickableWorkerTrigger
                                  employeeId={emp.employeeId}
                                  label={emp.employeeId}
                                  variant="id"
                                  language={settings.language}
                                  onOpenProfile={onOpenEmployeeProfile}
                                />
                                {' — '}
                                <ClickableWorkerTrigger
                                  employeeId={emp.employeeId}
                                  label={emp.name}
                                  variant="name"
                                  language={settings.language}
                                  onOpenProfile={onOpenEmployeeProfile}
                                  className="text-slate-800"
                                />
                                <span className="text-slate-400"> ({emp.department})</span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {curShift ? (
                                <span className="font-mono-num text-[11px] font-semibold text-slate-700">
                                  {isEn ? `Current: ${curShift.code}` : `বর্তমান: ${curShift.code}`}
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  {isEn ? 'Current: None' : 'বর্তমান: নেই'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving || bulkSelectedEmpIds.length === 0}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {bulkSaving
                    ? isEn
                      ? 'Applying...'
                      : 'প্রয়োগ হচ্ছে...'
                    : isEn
                      ? `Assign to ${bulkSelectedEmpIds.length} Employee(s)`
                      : `${bulkSelectedEmpIds.length} জন কর্মীকে বরাদ্দ করুন`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Shift Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteShiftTarget)}
        title={
          isEn
            ? `Delete shift "${deleteShiftTarget?.code}"?`
            : `"${deleteShiftTarget?.code}" শিফটটি মুছে ফেলতে চান?`
        }
        message={
          isEn
            ? `Are you sure you want to delete the shift "${deleteShiftTarget?.name}"? Employees using it as their default shift will become unassigned, but no employee records will be deleted.`
            : `আপনি কি নিশ্চিত যে "${deleteShiftTarget?.name}" শিফটটি মুছে ফেলতে চান? এটি মুছে ফেললে যে সকল কর্মীর ডিফল্ট শিফট এটি ছিল তাদের শিফট অনির্ধারিত হবে, তবে কোনো কর্মী মুছে যাবে না।`
        }
        confirmLabel={isEn ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন'}
        cancelLabel={isEn ? 'Keep Shift' : 'না, রাখুন'}
        language={settings.language}
        danger={true}
        loading={deletingShift}
        onConfirm={confirmDeleteShift}
        onCancel={() => setDeleteShiftTarget(null)}
      />
    </div>
  );
}
