import {useEffect, useState} from 'react';
import {Plus, Save, Trash2, ShieldCheck, Landmark, ClockAlert} from 'lucide-react';
import {getCurrencySymbol} from '../shared/formatters';
import {
  DEFAULT_LATE_POLICY_CONFIG,
  DEFAULT_PF_CONFIG,
  DEFAULT_TAX_CONFIG,
  type AppSettings,
  type LatePolicyConfig,
  type PfConfig,
  type TaxConfig,
  type TaxSlab,
} from '../shared/payrollEngine';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';

interface SettingsComplianceTabProps {
  settings: AppSettings;
  onRefresh: () => Promise<void>;
}

export default function SettingsComplianceTab({
  settings,
  onRefresh,
}: SettingsComplianceTabProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency, settings.currencySymbol);

  const [taxConfig, setTaxConfig] = useState<TaxConfig>(() => ({
    ...DEFAULT_TAX_CONFIG,
    ...(settings.taxConfig || {}),
    slabs:
      settings.taxConfig?.slabs && settings.taxConfig.slabs.length > 0
        ? settings.taxConfig.slabs.map((s) => ({...s}))
        : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s})),
  }));
  const [pfConfig, setPfConfig] = useState<PfConfig>(() => ({
    ...DEFAULT_PF_CONFIG,
    ...(settings.pfConfig || {}),
  }));
  const [latePolicyConfig, setLatePolicyConfig] = useState<LatePolicyConfig>(() => ({
    ...DEFAULT_LATE_POLICY_CONFIG,
    ...(settings.latePolicyConfig || {}),
  }));

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setTaxConfig({
      ...DEFAULT_TAX_CONFIG,
      ...(settings.taxConfig || {}),
      slabs:
        settings.taxConfig?.slabs && settings.taxConfig.slabs.length > 0
          ? settings.taxConfig.slabs.map((s) => ({...s}))
          : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s})),
    });
    setPfConfig({
      ...DEFAULT_PF_CONFIG,
      ...(settings.pfConfig || {}),
    });
    setLatePolicyConfig({
      ...DEFAULT_LATE_POLICY_CONFIG,
      ...(settings.latePolicyConfig || {}),
    });
  }, [settings.taxConfig, settings.pfConfig, settings.latePolicyConfig]);

  const updateSlab = (index: number, patch: Partial<TaxSlab>) => {
    setTaxConfig((prev) => {
      const next = prev.slabs.map((slab, i) => (i === index ? {...slab, ...patch} : slab));
      return {...prev, slabs: next};
    });
  };

  const addSlab = () => {
    setTaxConfig((prev) => {
      const slabs = [...prev.slabs];
      const insertAt = slabs.length > 0 && slabs[slabs.length - 1].upToAnnualAmount === null
        ? slabs.length - 1
        : slabs.length;
      slabs.splice(insertAt, 0, {upToAnnualAmount: 300000, ratePercent: 10});
      return {...prev, slabs};
    });
  };

  const removeSlab = (index: number) => {
    setTaxConfig((prev) => ({
      ...prev,
      slabs: prev.slabs.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async () => {
    setMsg('');
    setErr('');
    if (pfConfig.employeeContributionPercent < 0 || pfConfig.employerContributionPercent < 0) {
      setErr(
        isEn
          ? 'PF contribution percentages cannot be negative.'
          : 'পিএফ অবদানের শতকরা হার ঋণাত্মক হতে পারবে না।'
      );
      return;
    }
    if (latePolicyConfig.lateDaysPerPenalty < 1) {
      setErr(
        isEn
          ? 'Late days per penalty must be at least 1.'
          : 'পেনাল্টির জন্য ন্যূনতম ১ দিন দেরি নির্ধারণ করুন।'
      );
      return;
    }
    const verified = await ensureReauthenticated({
      actionLabel: isEn ? 'Save Compliance & Tax Rules' : 'কমপ্লায়েন্স ও কর নিয়ম সংরক্ষণ',
    });
    if (!verified) {
      setErr(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          taxConfig,
          pfConfig,
          latePolicyConfig,
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(
          json.error ||
            (isEn ? 'Failed to save compliance rules.' : 'কমপ্লায়েন্স নিয়ম সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setMsg(
        isEn
          ? 'Tax/TDS, Provident Fund, and Late Penalty policies saved.'
          : 'আয়কর (TDS), প্রভিডেন্ট ফান্ড (PF) এবং লেইট পেনাল্টি নীতি সংরক্ষিত হয়েছে।'
      );
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving.' : 'সংরক্ষণের সময় নেটওয়ার্ক ত্রুটি ঘটেছে।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
      <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            {isEn
              ? 'Statutory Compliance & Attendance Penalty Policy'
              : 'স্ট্যাটুটরি কমপ্লায়েন্স ও লেইট পেনাল্টি নীতি'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {isEn
              ? 'Configure Income Tax (TDS) slabs, Provident Fund (PF) contributions, and late arrival deduction rules. Disabled items keep payroll unchanged.'
              : 'আয়কর (TDS) স্ল্যাব, প্রভিডেন্ট ফান্ড (PF) ও দেরিতে আসার বেতন কর্তনের নিয়ম সেট করুন। বন্ধ থাকলে বর্তমান বেতনের হিসাবে কোনো পরিবর্তন হবে না।'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving
            ? isEn
              ? 'Saving...'
              : 'সংরক্ষণ হচ্ছে...'
            : isEn
              ? 'Save Compliance Rules'
              : 'কমপ্লায়েন্স নীতি সংরক্ষণ করুন'}
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {err}
        </div>
      )}

      {/* 1. Income Tax / TDS */}
      <section className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                {isEn ? 'Income Tax / TDS (Progressive Slabs)' : 'আয়কর / TDS (প্রগ্রেসিভ স্ল্যাব)'}
              </h4>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Annualized salary above the exemption threshold is taxed progressively and divided by 12.'
                  : 'বার্ষিক করমুক্ত সীমার উপরের আয়ের ওপর স্ল্যাব অনুযায়ী কর হিসাব করে ১২ দিয়ে ভাগ করে মাসিক কর্তন হয়।'}
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={taxConfig.enabled}
              onChange={(e) => setTaxConfig({...taxConfig, enabled: e.target.checked})}
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            {isEn ? 'Enable Auto TDS' : 'অটো TDS চালু করুন'}
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Taxable Salary Basis' : 'করযোগ্য বেতনের ভিত্তি'}
            </label>
            <select
              value={taxConfig.basis}
              onChange={(e) =>
                setTaxConfig({
                  ...taxConfig,
                  basis: e.target.value === 'basic' ? 'basic' : 'gross',
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="gross">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</option>
              <option value="basic">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn
                ? `Annual Tax-Free Exemption (${currSym})`
                : `বার্ষিক করমুক্ত সীমা (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1000"
              value={taxConfig.annualExemptionAmount}
              onChange={(e) =>
                setTaxConfig({
                  ...taxConfig,
                  annualExemptionAmount: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn
                ? `Female Exemption (${currSym})`
                : `মহিলা করমুক্ত সীমা (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1000"
              value={taxConfig.femaleAnnualExemptionAmount ?? ''}
              placeholder={String(taxConfig.annualExemptionAmount)}
              onChange={(e) =>
                setTaxConfig({
                  ...taxConfig,
                  femaleAnnualExemptionAmount:
                    e.target.value.trim() === ''
                      ? undefined
                      : Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Tax Rebate (%)' : 'কর রেয়াত / রিবেট (%)'}
            </label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={taxConfig.rebatePercent ?? 0}
              onChange={(e) =>
                setTaxConfig({
                  ...taxConfig,
                  rebatePercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={Boolean(taxConfig.includeBonusAndOtInAnnual)}
              onChange={(e) =>
                setTaxConfig({...taxConfig, includeBonusAndOtInAnnual: e.target.checked})
              }
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            {isEn
              ? 'Include this month OT & Bonus in annual projection'
              : 'বার্ষিক আয়ের প্রক্ষেপণে চলতি মাসের ওটি ও বোনাস যোগ করুন'}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={Boolean(taxConfig.prorateByAttendance)}
              onChange={(e) =>
                setTaxConfig({...taxConfig, prorateByAttendance: e.target.checked})
              }
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            {isEn
              ? 'Prorate TDS by attendance / earned days'
              : 'হাজিরা / অর্জিত দিন অনুযায়ী TDS আনুপাতিক হারে কাটুন'}
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              {isEn ? 'Tax Slabs (band width above previous slab)' : 'কর স্ল্যাব (পূর্ববর্তী স্ল্যাবের উপরের অংশ)'}
            </span>
            <button
              type="button"
              onClick={addSlab}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {isEn ? 'Add Slab' : 'স্ল্যাব যোগ করুন'}
            </button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold">#</th>
                  <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold">
                    {isEn ? `Band Amount (${currSym}, blank = rest)` : `স্ল্যাব পরিমাণ (${currSym}, খালি = অবশিষ্ট)`}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold">
                    {isEn ? 'Tax Rate (%)' : 'করের হার (%)'}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-2 text-right font-semibold">
                    {isEn ? 'Action' : 'অ্যাকশন'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {taxConfig.slabs.map((slab, idx) => (
                  <tr key={idx} className="border-b border-slate-100 last:border-b-0">
                    <td className="px-3 py-2 font-mono-num text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        step="1000"
                        value={slab.upToAnnualAmount ?? ''}
                        placeholder={isEn ? 'And above (unlimited)' : 'এবং এর উপরে (সীমাহীন)'}
                        onChange={(e) =>
                          updateSlab(idx, {
                            upToAnnualAmount:
                              e.target.value.trim() === ''
                                ? null
                                : Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="font-mono-num w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={slab.ratePercent}
                        onChange={(e) =>
                          updateSlab(idx, {
                            ratePercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="font-mono-num w-28 rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {taxConfig.slabs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSlab(idx)}
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                          title={isEn ? 'Remove slab' : 'স্ল্যাব মুছুন'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            {isEn
              ? 'Tip: Individual employees can be marked Tax Exempt or given a fixed monthly TDS override inside Employee Profile.'
              : 'টিপস: কর্মীর প্রোফাইলে গিয়ে নির্দিষ্ট কাউকে করমুক্ত (Tax Exempt) বা স্থায়ী মাসিক TDS নির্ধারণ করা যাবে।'}
          </p>
        </div>
      </section>

      {/* 2. Provident Fund (PF) */}
      <section className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-teal-700" />
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                {isEn ? 'Provident Fund (PF)' : 'প্রভিডেন্ট ফান্ড (PF)'}
              </h4>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Monthly employee share is deducted in payroll; both shares post to PF Ledger on month lock and settle in F&F.'
                  : 'কর্মীর অংশ বেতন থেকে কর্তন হয়; মাস লক করলে কর্মী ও কোম্পানির উভয় অংশ PF লেজারে জমা হয় এবং F&F-এ একসাথে হিসাব হয়।'}
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={pfConfig.enabled}
              onChange={(e) => setPfConfig({...pfConfig, enabled: e.target.checked})}
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            {isEn ? 'Enable PF Deduction' : 'PF কর্তন চালু করুন'}
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Calculation Basis' : 'হিসাবের ভিত্তি'}
            </label>
            <select
              value={pfConfig.basis}
              onChange={(e) =>
                setPfConfig({...pfConfig, basis: e.target.value === 'gross' ? 'gross' : 'basic'})
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="basic">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</option>
              <option value="gross">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Employee Share (%)' : 'কর্মীর অংশ (%)'}
            </label>
            <input
              type="number"
              min="0"
              max="50"
              step="0.5"
              value={pfConfig.employeeContributionPercent}
              onChange={(e) =>
                setPfConfig({
                  ...pfConfig,
                  employeeContributionPercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Employer Share (%)' : 'কোম্পানির অংশ (%)'}
            </label>
            <input
              type="number"
              min="0"
              max="50"
              step="0.5"
              value={pfConfig.employerContributionPercent}
              onChange={(e) =>
                setPfConfig({
                  ...pfConfig,
                  employerContributionPercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer pt-1 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={Boolean(pfConfig.prorateByAttendance)}
            onChange={(e) =>
              setPfConfig({...pfConfig, prorateByAttendance: e.target.checked})
            }
            className="h-4 w-4 rounded border-slate-300 text-teal-700"
          />
          {isEn
            ? 'Prorate PF contribution by attendance / earned days (synced with Salary Sheet & Lock auto-posting)'
            : 'হাজিরা / অর্জিত দিন অনুযায়ী PF আনুপাতিক হারে হিসাব করুন (স্যালারি শিট ও লক অটো-পোস্টিংয়ে সমন্বিত)'}
        </label>
      </section>

      {/* 3. Late Penalty Policy */}
      <section className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ClockAlert className="h-4 w-4 text-teal-700" />
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                {isEn ? 'Late Arrival Penalty Policy' : 'লেইট পেনাল্টি নীতি (দেরিতে আসার কর্তন)'}
              </h4>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Automatically deduct salary when an employee accumulates late attendance days (e.g., 3 late days = 1 day deduction).'
                  : 'মাসে নির্দিষ্ট সংখ্যক দিন দেরি করলে স্বয়ংক্রিয়ভাবে বেতন কর্তন হবে (যেমন ৩ দিন দেরি = ১ দিনের বেতন)।'}
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={latePolicyConfig.enabled}
              onChange={(e) =>
                setLatePolicyConfig({...latePolicyConfig, enabled: e.target.checked})
              }
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            {isEn ? 'Enable Late Penalty' : 'লেইট পেনাল্টি চালু করুন'}
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Late Days per Penalty Unit' : 'কত দিন দেরিতে ১ পেনাল্টি'}
            </label>
            <input
              type="number"
              min="1"
              max="31"
              step="1"
              value={latePolicyConfig.lateDaysPerPenalty}
              onChange={(e) =>
                setLatePolicyConfig({
                  ...latePolicyConfig,
                  lateDaysPerPenalty: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Deduct Days per Unit' : 'প্রতি ইউনিটে কর্তন দিন'}
            </label>
            <input
              type="number"
              min="0"
              max="5"
              step="0.25"
              value={latePolicyConfig.deductDaysPerPenalty}
              onChange={(e) =>
                setLatePolicyConfig({
                  ...latePolicyConfig,
                  deductDaysPerPenalty: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Salary Basis' : 'বেতনের ভিত্তি'}
            </label>
            <select
              value={latePolicyConfig.basis}
              onChange={(e) =>
                setLatePolicyConfig({
                  ...latePolicyConfig,
                  basis: e.target.value === 'gross' ? 'gross' : 'basic',
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="basic">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</option>
              <option value="gross">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Max Penalty Days / Month' : 'মাসে সর্বোচ্চ কর্তন দিন'}
            </label>
            <input
              type="number"
              min="0"
              max="30"
              step="0.5"
              value={latePolicyConfig.maxPenaltyDaysPerMonth ?? ''}
              placeholder={isEn ? 'No limit' : 'সীমা নেই'}
              onChange={(e) =>
                setLatePolicyConfig({
                  ...latePolicyConfig,
                  maxPenaltyDaysPerMonth:
                    e.target.value.trim() === '' ? null : Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
