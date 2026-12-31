import type {Dispatch, FormEvent, SetStateAction} from 'react';
import {X} from 'lucide-react';
import type {LeaveGenderRule, LeaveTypeDefinition} from '../../shared/payrollEngine';

export interface LeaveTypeFormState {
  code: string;
  nameEn: string;
  nameBn: string;
  defaultQuota: string;
  isPaid: boolean;
  genderRule: LeaveGenderRule;
  allowHalfDay: boolean;
  isActive: boolean;
}

interface LeaveTypesModalProps {
  open: boolean;
  isEn: boolean;
  busy: boolean;
  effectiveLeaveTypes: LeaveTypeDefinition[];
  typeEditingId: number | null;
  setTypeEditingId: (id: number | null) => void;
  typeForm: LeaveTypeFormState;
  setTypeForm: Dispatch<SetStateAction<LeaveTypeFormState>>;
  typeError: string;
  onSubmit: (e: FormEvent) => void;
  onDeleteRequest: (id: number, name: string) => void;
  onClose: () => void;
}

export default function LeaveTypesModal({
  open,
  isEn,
  busy,
  effectiveLeaveTypes,
  typeEditingId,
  setTypeEditingId,
  typeForm,
  setTypeForm,
  typeError,
  onSubmit: handleSaveLeaveType,
  onDeleteRequest,
  onClose,
}: LeaveTypesModalProps) {
  if (!open) return null;
  const setTypesOpen = (next: boolean) => { if (!next) onClose(); };
  const setConfirmAction = (action: {id: number; employeeName: string; action?: string}) =>
    onDeleteRequest(action.id, action.employeeName);
  return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {isEn ? 'Universal Leave Types Configuration' : 'কাস্টম ছুটির ধরন ব্যবস্থাপনা'}
              </h3>
              <button
                type="button"
                onClick={() => setTypesOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {typeError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {typeError}
              </div>
            )}
            <form onSubmit={handleSaveLeaveType} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="text-xs font-semibold text-slate-700">
                {typeEditingId
                  ? isEn ? 'Edit Leave Type' : 'ছুটির ধরন সম্পাদনা'
                  : isEn ? 'Add New Leave Type' : 'নতুন ছুটির ধরন যোগ করুন'}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Code' : 'কোড'}
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(typeEditingId)}
                    value={typeForm.code}
                    onChange={(e) => setTypeForm({...typeForm, code: e.target.value})}
                    placeholder={isEn ? 'e.g., marriage' : 'যেমন marriage'}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Name (English)' : 'নাম (ইংরেজি)'}
                  </label>
                  <input
                    type="text"
                    value={typeForm.nameEn}
                    onChange={(e) => setTypeForm({...typeForm, nameEn: e.target.value})}
                    placeholder={isEn ? 'Name (English)' : 'নাম (ইংরেজি)'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Name (Bengali)' : 'নাম (বাংলা)'}
                  </label>
                  <input
                    type="text"
                    value={typeForm.nameBn}
                    onChange={(e) => setTypeForm({...typeForm, nameBn: e.target.value})}
                    placeholder={isEn ? 'Name (Bengali)' : 'নাম (বাংলা)'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Default Quota (days)' : 'ডিফল্ট কোটা (দিন)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={typeForm.defaultQuota}
                    onChange={(e) => setTypeForm({...typeForm, defaultQuota: e.target.value})}
                    placeholder="0"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Gender Rule' : 'লিঙ্গভিত্তিক নিয়ম'}
                  </label>
                  <select
                    value={typeForm.genderRule}
                    onChange={(e) =>
                      setTypeForm({
                        ...typeForm,
                        genderRule:
                          e.target.value === 'female' || e.target.value === 'male'
                            ? e.target.value
                            : 'all',
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="all">{isEn ? 'All Employees' : 'সকল কর্মী'}</option>
                    <option value="female">{isEn ? 'Female Only' : 'শুধু মহিলা'}</option>
                    <option value="male">{isEn ? 'Male Only' : 'শুধু পুরুষ'}</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-3 pb-2 text-xs text-slate-700">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeForm.isPaid}
                      onChange={(e) => setTypeForm({...typeForm, isPaid: e.target.checked})}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Paid' : 'সবেতন'}
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeForm.allowHalfDay}
                      onChange={(e) => setTypeForm({...typeForm, allowHalfDay: e.target.checked})}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Half-day' : 'হাফ-ডে'}
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeForm.isActive}
                      onChange={(e) => setTypeForm({...typeForm, isActive: e.target.checked})}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Active' : 'সক্রিয়'}
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {typeEditingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypeEditingId(null);
                      setTypeForm({code: '', nameEn: '', nameBn: '', defaultQuota: '0', isPaid: true, genderRule: 'all', allowHalfDay: true, isActive: true});
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  {typeEditingId ? (isEn ? 'Update Type' : 'আপডেট') : isEn ? 'Add Type' : 'যোগ করুন'}
                </button>
              </div>
            </form>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Code' : 'কোড'}</th>
                    <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Name' : 'নাম'}</th>
                    <th className="border-b border-slate-200 px-3 py-2 text-center">{isEn ? 'Quota' : 'কোটা'}</th>
                    <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Pay / Rule' : 'নিয়ম'}</th>
                    <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Actions' : 'অ্যাকশন'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {effectiveLeaveTypes.map((lt) => (
                    <tr key={lt.code}>
                      <td className="px-3 py-2 font-mono-num text-slate-700">{lt.code}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{lt.nameEn}</div>
                        <div className="text-[11px] text-slate-500">{lt.nameBn}</div>
                      </td>
                      <td className="px-3 py-2 text-center font-mono-num">{lt.defaultQuota}</td>
                      <td className="px-3 py-2 text-slate-600">
                        {lt.isPaid ? (isEn ? 'Paid' : 'সবেতন') : isEn ? 'Unpaid' : 'বিনা বেতন'}
                        {lt.genderRule !== 'all' ? ` · ${lt.genderRule}` : ''}
                        {!lt.isActive ? ` · ${isEn ? 'Inactive' : 'বন্ধ'}` : ''}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {lt.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setTypeEditingId(lt.id || null);
                                setTypeForm({
                                  code: lt.code,
                                  nameEn: lt.nameEn,
                                  nameBn: lt.nameBn,
                                  defaultQuota: String(lt.defaultQuota),
                                  isPaid: lt.isPaid,
                                  genderRule: lt.genderRule,
                                  allowHalfDay: lt.allowHalfDay,
                                  isActive: lt.isActive,
                                });
                              }}
                              className="mr-2 text-teal-700 hover:underline"
                            >
                              {isEn ? 'Edit' : 'সম্পাদনা'}
                            </button>
                            {!lt.isSystem && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: lt.id!,
                                    employeeName: isEn ? lt.nameEn : lt.nameBn || lt.nameEn,
                                    action: 'delete_leave_type',
                                  })
                                }
                                className="text-rose-600 hover:underline"
                              >
                                {isEn ? 'Delete' : 'মুছুন'}
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">{isEn ? 'System' : 'সিস্টেম'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
  );
}
