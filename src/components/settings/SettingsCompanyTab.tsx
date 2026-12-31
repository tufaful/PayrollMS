import type {ChangeEvent, Dispatch, FormEvent, SetStateAction} from 'react';
import {Save, Trash2, Upload} from 'lucide-react';
import {CURRENCY_OPTIONS, getCurrencySymbol} from '../../shared/formatters';
import type {AppLanguage, AppSettings} from '../../shared/payrollEngine';

interface SettingsCompanyTabProps {
  isEn: boolean;
  form: AppSettings;
  setForm: Dispatch<SetStateAction<AppSettings>>;
  isCustomCurrency: boolean;
  setIsCustomCurrency: (next: boolean) => void;
  saving: boolean;
  message: string;
  errorMsg: string;
  onLogoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: FormEvent) => void;
}

export default function SettingsCompanyTab({
  isEn,
  form,
  setForm,
  isCustomCurrency,
  setIsCustomCurrency,
  saving,
  message,
  errorMsg,
  onLogoUpload: handleLogoUpload,
  onSubmit: handleSaveCompany,
}: SettingsCompanyTabProps) {
  return (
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
  );
}
