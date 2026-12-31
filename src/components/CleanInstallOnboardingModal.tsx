import {CheckCircle2, Database, Layers, ShieldCheck, Sparkles} from 'lucide-react';
import {useState} from 'react';
import type {AppLanguage} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';

interface CleanInstallOnboardingModalProps {
  open: boolean;
  language: AppLanguage;
  demoDbAvailable: boolean;
  onCompleted: (choice: 'demo' | 'clean', message: string) => Promise<void> | void;
}

export default function CleanInstallOnboardingModal({
  open,
  language,
  demoDbAvailable,
  onCompleted,
}: CleanInstallOnboardingModalProps) {
  const isEn = language === 'en';
  const [busyChoice, setBusyChoice] = useState<'demo' | 'clean' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const handleLoadDemo = async () => {
    setBusyChoice('demo');
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/system/onboarding/load-demo', {
        method: 'POST',
      });
      const data = (await res.json()) as {error?: string; message?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Failed to load demo showcase from demo.db.'
              : 'demo.db থেকে ডেমো ডাটা লোড করা যায়নি।')
        );
        return;
      }
      await onCompleted(
        'demo',
        data.message ||
          (isEn
            ? 'Loaded 100 employees and complete demo showcase from demo.db!'
            : 'demo.db থেকে ১০০ এমপ্লয়ি ও সম্পূর্ণ ডেমো ডাটা সফলভাবে লোড হয়েছে!')
      );
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while loading demo.db showcase.'
          : 'demo.db লোড করার সময় সার্ভার সংযোগ ত্রুটি হয়েছে।'
      );
    } finally {
      setBusyChoice(null);
    }
  };

  const handleSkipClean = async () => {
    setBusyChoice('clean');
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/system/onboarding/skip', {
        method: 'POST',
      });
      const data = (await res.json()) as {error?: string; message?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Failed to save clean installation preference.'
              : 'ফ্রেশ ইন্সটল অপশন সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      await onCompleted(
        'clean',
        data.message ||
          (isEn
            ? 'Started with a fresh clean installation. You can load demo.db anytime in Backup & Restore.'
            : 'ক্লিন ফ্রেশ ইন্সটল হিসেবে শুরু হয়েছে। চাইলে যেকোনো সময় Backup & Restore থেকে demo.db লোড করতে পারবেন।')
      );
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while saving onboarding choice.'
          : 'অনবোর্ডিং অপশন সংরক্ষণ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setBusyChoice(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 overflow-y-auto backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clean-onboarding-title"
    >
      <div className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-7 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start gap-3.5 border-b border-slate-100 pb-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="clean-onboarding-title" className="text-lg font-bold text-slate-900 sm:text-xl">
              {isEn
                ? 'Clean Installation Ready — Choose Your Setup'
                : 'ক্লিন ইন্সটল প্রস্তুত — সেটআপ মোড নির্বাচন করুন'}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {isEn
                ? 'Your system starts strictly clean with zero pre-seeded demo employees. Load the standalone demo.db showcase to explore every module, or skip straight into a fresh company setup.'
                : 'মূল সফটওয়্যারে ডিফল্টভাবে কোনো ডেমো ডাটা যুক্ত নেই। সব মডিউল পরীক্ষা করতে demo.db থেকে সম্পূর্ণ ডেমো লোড করুন অথবা সরাসরি ফ্রেশ ক্লিন ইন্সটলে শুরু করুন।'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* Side-by-side Option Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Option 1: Load demo.db */}
          <div className="flex flex-col justify-between rounded-xl border-2 border-teal-600/80 bg-teal-50/35 p-5 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Database className="h-5 w-5 text-teal-700 shrink-0" />
                  <span>{isEn ? 'Load Demo Data' : 'ডেমো ডাটা লোড'}</span>
                </div>
                <span className="font-mono-num text-xs font-semibold text-teal-800">demo.db</span>
              </div>

              <p className="text-xs leading-relaxed text-slate-600">
                {isEn
                  ? 'Populates the workspace from the standalone demo.db snapshot so every dashboard chart, payroll calculation, and Bank Advice export works right away.'
                  : 'আলাদা demo.db ফাইল থেকে সম্পূর্ণ ডেমো ডাটা লোড করে সকল ড্যাশবোর্ড চার্ট, বেতন হিসাব ও ব্যাংক অ্যাডভাইস তাৎক্ষণিক দেখুন।'}
              </p>

              <ul className="space-y-1.5 text-xs text-slate-700">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0 mt-0.5" />
                  <span>
                    <span className="font-mono-num font-semibold">100</span>{' '}
                    {isEn
                      ? 'Employees across 9 depts, 20 roles & 12 grades'
                      : 'জন কর্মী (৯ ডিপার্টমেন্ট, ২০ পদবি, ১২ গ্রেড)'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Company branding, PNG logo, signatories & 3 Bank/MFS accounts'
                      : 'কোম্পানি প্রোফাইল, PNG লোগো, সিগনেটরি ও ৩টি ব্যাংক/MFS অ্যাকাউন্ট'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Nov 2026 Paid (Locked) + Dec 2026 Active partial disbursement'
                      : 'নভেম্বর ২০২৬ পেইড (লকড) + ডিসেম্বর ২০২৬ আংশিক পরিশোধিত চক্র'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Custom payment method, custom RBAC role & audit trail'
                      : 'কাস্টম পেমেন্ট মেথড, কাস্টম রোল ও অডিট লগ'}
                  </span>
                </li>
              </ul>

              {!demoDbAvailable && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                  {isEn
                    ? 'demo.db file was not found on disk. Place demo.db in samples/ to enable.'
                    : 'সার্ভারে demo.db ফাইল পাওয়া যায়নি।'}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={!demoDbAvailable || busyChoice !== null}
              onClick={handleLoadDemo}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
            >
              <Database className="h-4 w-4" />
              {busyChoice === 'demo'
                ? isEn
                  ? 'Loading demo.db...'
                  : 'demo.db লোড হচ্ছে...'
                : isEn
                  ? 'Load Demo Showcase (demo.db)'
                  : 'ডেমো ডাটা লোড করুন (demo.db)'}
            </button>
          </div>

          {/* Option 2: Skip & Start Fresh Clean Install */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Layers className="h-5 w-5 text-slate-700 shrink-0" />
                <span>{isEn ? 'Fresh Clean Install' : 'ফ্রেশ ক্লিন ইন্সটল'}</span>
              </div>

              <p className="text-xs leading-relaxed text-slate-600">
                {isEn
                  ? 'Skip demo data completely and begin with an empty production database tailored for entering your own factory records.'
                  : 'কোনো ডেমো ডাটা ছাড়া সম্পূর্ণ ফাঁকা প্রোডাকশন ডাটাবেস নিয়ে সরাসরি আপনার নিজস্ব প্রতিষ্ঠানের কাজ শুরু করুন।'}
              </p>

              <ul className="space-y-1.5 text-xs text-slate-700">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-600 shrink-0 mt-0.5" />
                  <span>
                    <span className="font-mono-num font-semibold">0</span>{' '}
                    {isEn
                      ? 'Employees, attendance logs, or sample payroll records'
                      : 'জন কর্মী, হাজিরা বা নমুনা বেতন রেকর্ড'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-600 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Clean default departments, salary grades, shifts & roles preserved'
                      : 'ডিফল্ট ডিপার্টমেন্ট, বেতন গ্রেড, শিফট ও রোল প্রস্তুত থাকবে'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-600 shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'You can still load demo.db later anytime in System → Backup & Restore'
                      : 'পরবর্তীতে যেকোনো সময় Backup & Restore থেকে demo.db লোড করতে পারবেন'}
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled={busyChoice !== null}
              onClick={handleSkipClean}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors"
            >
              {busyChoice === 'clean'
                ? isEn
                  ? 'Configuring Clean Install...'
                  : 'সংরক্ষণ হচ্ছে...'
                : isEn
                  ? 'Skip & Start Fresh Clean'
                  : 'স্কিপ করে ফ্রেশ শুরু করুন'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center">
          {isEn
            ? 'Your active administrator account, password, and sessions remain untouched regardless of which setup option you pick.'
            : 'আপনি যে মোডই বেছে নিন না কেন, আপনার বর্তমান অ্যাডমিন অ্যাকাউন্ট, পাসওয়ার্ড ও সেশন সম্পূর্ণ অপরিবর্তিত থাকবে।'}
        </p>
      </div>
    </div>
  );
}
