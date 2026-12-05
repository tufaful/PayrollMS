import {AlertTriangle, Check, KeyRound, LogOut, X} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {AppLanguage, AuthUser} from '../shared/payrollEngine';
import {apiFetch, checkPasswordStrength, setAccessToken} from '../utils/authClient';

interface ChangePasswordModalProps {
  open: boolean;
  language: AppLanguage;
  forced?: boolean;
  username?: string;
  onClose: () => void;
  onPasswordChanged?: (newToken: string, updatedUser: AuthUser) => void;
  onSignOut?: () => void;
}

export default function ChangePasswordModal({
  open,
  language,
  forced = false,
  username,
  onClose,
  onPasswordChanged,
  onSignOut,
}: ChangePasswordModalProps) {
  const isEn = language === 'en';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!open) return null;

  const strength = checkPasswordStrength(newPassword);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!strength.valid) {
      setErrorMsg(isEn ? strength.errorEn : strength.errorBn);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(isEn ? 'New passwords do not match.' : 'নতুন পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({currentPassword, newPassword}),
      });
      const data = (await res.json()) as {
        success?: boolean;
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Could not update password.' : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।')
        );
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (data.token) {
        setAccessToken(data.token);
      }
      if (data.token && data.user) {
        onPasswordChanged?.(data.token, data.user);
      }
      if (!forced) {
        setSuccessMsg(
          isEn ? 'Password updated successfully.' : 'আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।'
        );
      }
    } catch {
      setErrorMsg(isEn ? 'Server connection failed.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!forced) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">
              {forced
                ? isEn
                  ? 'Password Reset Required'
                  : 'পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক'
                : isEn
                  ? 'Change Password'
                  : 'পাসওয়ার্ড পরিবর্তন করুন'}
            </h3>
          </div>
          {!forced && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {forced && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
            <div>
              <p className="font-semibold">
                {username
                  ? isEn
                    ? `Signed in as "${username}"`
                    : `"${username}" অ্যাকাউন্টে সাইন ইন করা হয়েছে`
                  : isEn
                    ? 'Temporary or reset password active'
                    : 'অস্থায়ী বা রিসেট পাসওয়ার্ড সক্রিয়'}
              </p>
              <p className="mt-0.5 text-amber-800">
                {isEn
                  ? 'An administrator required a password update before you can access the payroll workspace.'
                  : 'অ্যাডমিন আপনার পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করেছেন। সিস্টেম ব্যবহার করার আগে নতুন শক্তিশালী পাসওয়ার্ড সেট করুন।'}
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {forced
                ? isEn
                  ? 'Current / Temporary Password'
                  : 'বর্তমান / অস্থায়ী পাসওয়ার্ড'
                : isEn
                  ? 'Current Password'
                  : 'বর্তমান পাসওয়ার্ড'}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isEn
                ? 'New Password (8+ chars, letter + number)'
                : 'নতুন পাসওয়ার্ড (৮+ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)'}
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 ${
                  strength.hasMinLength && strength.hasMaxLength
                    ? 'text-emerald-700 font-medium'
                    : 'text-slate-500'
                }`}
              >
                <Check className="h-3 w-3" />
                {isEn ? '8+ chars' : '৮+ অক্ষর'}
              </span>
              <span
                className={`inline-flex items-center gap-1 ${
                  strength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                }`}
              >
                <Check className="h-3 w-3" />
                {isEn ? 'Letter (A-Z)' : 'অক্ষর (A-Z)'}
              </span>
              <span
                className={`inline-flex items-center gap-1 ${
                  strength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                }`}
              >
                <Check className="h-3 w-3" />
                {isEn ? 'Number (0-9)' : 'সংখ্যা (0-9)'}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isEn ? 'Confirm New Password' : 'নতুন পাসওয়ার্ড নিশ্চিত করুন'}
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            {forced ? (
              onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {isEn ? 'Sign Out' : 'লগআউট'}
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Close' : 'বন্ধ করুন'}
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving
                ? isEn
                  ? 'Updating...'
                  : 'আপডেট হচ্ছে...'
                : isEn
                  ? 'Update Password'
                  : 'পাসওয়ার্ড আপডেট করুন'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
