import type {Dispatch, FormEvent, SetStateAction} from 'react';
import {X} from 'lucide-react';
import {formatBDT} from '../../shared/formatters';
import {STAFF_CATEGORY_LABELS, type AppSettings, type SalaryGrade, type StaffCategory} from '../../shared/payrollEngine';

export interface GradeFormState {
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

interface SalaryGradeModalProps {
  open: boolean;
  isEn: boolean;
  currSym: string;
  form: AppSettings;
  editingGrade: SalaryGrade | null;
  gradeForm: GradeFormState;
  setGradeForm: Dispatch<SetStateAction<GradeFormState>>;
  gradeFormError: string;
  gradeSaving: boolean;
  previewGradeGross: number;
  onApplyGazetteSplit: () => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export default function SalaryGradeModal({
  open,
  isEn,
  currSym,
  form,
  editingGrade,
  gradeForm,
  setGradeForm,
  gradeFormError,
  gradeSaving,
  previewGradeGross,
  onApplyGazetteSplit: applyGazetteAllowanceSplitToGrade,
  onSubmit: handleSaveGrade,
  onClose,
}: SalaryGradeModalProps) {
  if (!open) return null;
  const setGradeModalOpen = (next: boolean) => { if (!next) onClose(); };
  return (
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
                        {formatBDT(previewGradeGross, form.currency)}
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
  );
}
