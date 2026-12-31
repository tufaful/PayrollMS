import {Eye, EyeOff, Lock, ShieldCheck, X} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {AppLanguage} from '../shared/payrollEngine';
import {reauthenticateSession} from '../utils/authClient';

interface ReauthModalProps {
  open: boolean;
  language: AppLanguage;
  username: string;
  requires2fa: boolean;
  freshRequired?: boolean;
  actionLabel?: string;
  onCancel: () => void;
  onVerified: (result: {reauthToken: string; expiresAt: string}) => void;
}

export default function ReauthModal({
  open,
  language,
  username,
  requires2fa,
  freshRequired = false,
  actionLabel,
  onCancel,
  onVerified,
}: ReauthModalProps) {
  const isEn = language === 'en';
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEscapeKey(open && !submitting, onCancel);

  useEffect(() => {
    if (open) {
      setPassword('');
      setCode('');
      setShowPassword(false);
      setErrorMsg('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!password) {
      setErrorMsg(isEn ? 'Enter your current password.' : 'বর্তমান পাসওয়ার্ড লিখুন।');
      return;
    }
    if (requires2fa && !code.trim()) {
      setErrorMsg(
        isEn
          ? 'Enter your 6-digit authenticator or backup code.'
          : '৬-ডিজিটের Authenticator বা ব্যাকআপ কোড লিখুন।'
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await reauthenticateSession({
        password,
        code: requires2fa ? code.trim() : undefined,
      });
      onVerified({reauthToken: result.reauthToken, expiresAt: result.expiresAt});
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Verification failed. Please check your password.'
            : 'যাচাই ব্যর্থ হয়েছে। পাসওয়ার্ড আবার পরীক্ষা করুন।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-900/55 p-3 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-teal-100 bg-teal-50 text-teal-700">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Confirm Your Identity' : 'নিরাপত্তা যাচাই করুন'}
              </h3>
              <div className="mt-0.5 text-xs text-slate-500">
                <span>@{username}</span>
                <span aria-hidden="true"> · </span>
                <span>
                  {freshRequired
                    ? isEn
                      ? 'Immediate verification required'
                      : 'তাৎক্ষণিক যাচাই আবশ্যক'
                    : isEn
                      ? 'Sensitive Payroll Action'
                      : 'স্পর্শকাতর অপারেশন'}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={isEn ? 'Cancel' : 'বাতিল'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-slate-600">
          {actionLabel
            ? actionLabel
            : freshRequired
              ? isEn
                ? 'For data protection, enter your current password immediately before restoring or resetting database records.'
                : 'ডাটা সুরক্ষার জন্য ডাটাবেস রিস্টোর বা রিসেট করার ঠিক আগে আপনার বর্তমান পাসওয়ার্ড পুনরায় দিন।'
              : isEn
                ? 'Enter your current password to authorize this sensitive operation. Once verified, your session remains authorized for 5 minutes.'
                : 'এই স্পর্শকাতর কাজটি অনুমোদন করতে আপনার বর্তমান পাসওয়ার্ড দিন। একবার যাচাই করলে পরবর্তী ৫ মিনিট বারবার চাইবে না।'}
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isEn ? 'Current Password' : 'বর্তমান পাসওয়ার্ড'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isEn ? 'Enter your password' : 'পাসওয়ার্ড লিখুন'}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-3.5 pr-10 py-2 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? (isEn ? 'Hide' : 'লুকান') : isEn ? 'Show' : 'দেখুন'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {requires2fa && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isEn
                  ? 'Authenticator 6-Digit Code (or Backup Code)'
                  : 'Authenticator ৬-ডিজিট কোড (বা ব্যাকআপ কোড)'}
              </label>
              <input
                type="text"
                required
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={isEn ? 'e.g. 123456 or XXXX-XXXX' : 'যেমন: 123456 বা XXXX-XXXX'}
                className="font-mono-num min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm tracking-wider text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {isEn ? 'Cancel' : 'বাতিল'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              {submitting
                ? isEn
                  ? 'Verifying...'
                  : 'যাচাই হচ্ছে...'
                : isEn
                  ? 'Verify & Continue'
                  : 'যাচাই করে এগিয়ে যান'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
