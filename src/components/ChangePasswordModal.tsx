import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {useEffect, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {AppLanguage, AuthUser} from '../shared/payrollEngine';
import {
  apiFetch,
  checkPasswordStrength,
  disableTotp,
  enableTotp,
  regenerateTotpBackupCodes,
  requestTotpSetup,
  setAccessToken,
} from '../utils/authClient';

interface ChangePasswordModalProps {
  open: boolean;
  language: AppLanguage;
  forced?: boolean;
  username?: string;
  currentUser?: AuthUser | null;
  initialTab?: 'password' | '2fa';
  onClose: () => void;
  onPasswordChanged?: (newToken: string, updatedUser: AuthUser) => void;
  onUserUpdated?: (updatedUser: AuthUser) => void;
  onSignOut?: () => void;
}

export default function ChangePasswordModal({
  open,
  language,
  forced = false,
  username,
  currentUser,
  initialTab = 'password',
  onClose,
  onPasswordChanged,
  onUserUpdated,
  onSignOut,
}: ChangePasswordModalProps) {
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<'password' | '2fa'>(initialTab);

  // Password tab state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEscapeKey(open && !saving && !forced, onClose);

  // 2FA tab state
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [totpPassword, setTotpPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpSubmitting, setTotpSubmitting] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [manageMode, setManageMode] = useState<'status' | 'regenerate' | 'disable'>('status');

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setErrorMsg('');
      setSuccessMsg('');
    } else {
      setErrorMsg('');
      setSuccessMsg('');
      setSetupSecret('');
      setSetupToken('');
      setQrDataUrl('');
      setTotpPassword('');
      setTotpCode('');
      setBackupCodes([]);
      setManageMode('status');
      setActiveTab('password');
    }
  }, [open, initialTab]);

  if (!open) return null;

  const strength = checkPasswordStrength(newPassword);
  const is2faEnabled = Boolean(currentUser?.totpEnabled);
  const canManage2fa = !forced && Boolean(currentUser && currentUser.id > 0);

  const handleSubmitPassword = async (e: FormEvent) => {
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

  const handleStart2faSetup = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBackupCodes([]);
    setSetupLoading(true);
    try {
      const setup = await requestTotpSetup();
      const dataUrl = await QRCode.toDataURL(setup.otpauthUri, {
        width: 192,
        margin: 1,
        color: {dark: '#0f172a', light: '#ffffff'},
      });
      setSetupSecret(setup.secret);
      setSetupToken(setup.setupToken);
      setQrDataUrl(dataUrl);
      setTotpPassword('');
      setTotpCode('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to initialize 2FA setup.'
            : '২এফএ সেটআপ শুরু করা যায়নি।'
      );
    } finally {
      setSetupLoading(false);
    }
  };

  const handleConfirmEnable2fa = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setTotpSubmitting(true);
    try {
      const res = await enableTotp({
        setupToken,
        code: totpCode.trim(),
        currentPassword: totpPassword,
      });
      setBackupCodes(res.backupCodes || []);
      setSetupSecret('');
      setSetupToken('');
      setQrDataUrl('');
      setTotpPassword('');
      setTotpCode('');
      onUserUpdated?.(res.user);
      setSuccessMsg(
        isEn
          ? 'Two-Factor Authentication is now active. Save your backup recovery codes below!'
          : '২এফএ (2FA) সফলভাবে চালু হয়েছে। নিচের ব্যাকআপ কোডগুলো নিরাপদে সংরক্ষণ করুন!'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to verify and enable 2FA.'
            : '২এফএ যাচাই করে চালু করা যায়নি।'
      );
    } finally {
      setTotpSubmitting(false);
    }
  };

  const handleManage2faAction = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setTotpSubmitting(true);
    try {
      if (manageMode === 'disable') {
        const res = await disableTotp({
          currentPassword: totpPassword,
          code: totpCode.trim(),
        });
        onUserUpdated?.(res.user);
        setBackupCodes([]);
        setManageMode('status');
        setTotpPassword('');
        setTotpCode('');
        setSuccessMsg(
          isEn ? 'Two-Factor Authentication has been disabled.' : '২এফএ (2FA) বন্ধ করা হয়েছে।'
        );
      } else if (manageMode === 'regenerate') {
        const res = await regenerateTotpBackupCodes({
          currentPassword: totpPassword,
          code: totpCode.trim(),
        });
        onUserUpdated?.(res.user);
        setBackupCodes(res.backupCodes || []);
        setManageMode('status');
        setTotpPassword('');
        setTotpCode('');
        setSuccessMsg(
          isEn
            ? '8 fresh backup recovery codes generated. Previous codes are now invalid.'
            : '৮টি নতুন ব্যাকআপ কোড তৈরি হয়েছে। পুরোনো কোডগুলো বাতিল করা হয়েছে।'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? '2FA update failed.'
            : '২এফএ আপডেট সম্পন্ন করা যায়নি।'
      );
    } finally {
      setTotpSubmitting(false);
    }
  };

  const handleCopySecret = async () => {
    if (!setupSecret) return;
    try {
      await navigator.clipboard.writeText(setupSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyBackupCodes = async () => {
    if (backupCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadBackupCodes = () => {
    if (backupCodes.length === 0) return;
    const text = [
      `Corporate Payroll - 2FA Backup Recovery Codes`,
      `Account: @${currentUser?.username || username || 'user'}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code can be used ONCE if you lose access to your Authenticator app:',
      ...backupCodes.map((c, i) => `${i + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll_2fa_backup_codes_${currentUser?.username || 'user'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            {activeTab === '2fa' ? (
              <ShieldCheck className="h-4.5 w-4.5 text-teal-700" />
            ) : (
              <KeyRound className="h-4 w-4 text-teal-700" />
            )}
            <h3 className="text-base font-bold text-slate-900">
              {forced
                ? isEn
                  ? 'Password Reset Required'
                  : 'পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক'
                : isEn
                  ? 'Account Security'
                  : 'অ্যাকাউন্ট নিরাপত্তা'}
            </h3>
          </div>
          {!forced && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Clean 2-tab switch when not forced password reset */}
        {canManage2fa && (
          <div
            role="tablist"
            aria-label={isEn ? 'Security Options' : 'নিরাপত্তা অপশন'}
            className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'password'}
              onClick={() => {
                setActiveTab('password');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                activeTab === 'password'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? 'Change Password' : 'পাসওয়ার্ড পরিবর্তন'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === '2fa'}
              onClick={() => {
                setActiveTab('2fa');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                activeTab === '2fa'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? 'Two-Factor Auth (2FA)' : '২এফএ নিরাপত্তা (2FA)'}
            </button>
          </div>
        )}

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

        {activeTab === 'password' && (
          <form onSubmit={handleSubmitPassword} className="space-y-3.5">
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
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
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
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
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
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              {forced ? (
                onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {isEn ? 'Sign Out' : 'লগআউট'}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Close' : 'বন্ধ করুন'}
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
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
        )}

        {activeTab === '2fa' && canManage2fa && (
          <div className="space-y-4">
            {/* Unboxed Status Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">
                  {is2faEnabled
                    ? isEn
                      ? 'Authenticator App (TOTP) · Enabled'
                      : 'Authenticator অ্যাপ (2FA) · সক্রিয়'
                    : isEn
                      ? 'Authenticator App (TOTP) · Disabled'
                      : 'Authenticator অ্যাপ (2FA) · বন্ধ আছে'}
                </div>
                <div className="text-slate-500">
                  {is2faEnabled
                    ? isEn
                      ? `${currentUser?.totpBackupCodesRemaining ?? 0} backup recovery codes remaining`
                      : `${currentUser?.totpBackupCodesRemaining ?? 0}টি ব্যাকআপ রিকভারি কোড অবশিষ্ট`
                    : isEn
                      ? 'Optional extra protection for sign-in and sensitive actions'
                      : 'লগইন ও স্পর্শকাতর কাজে অতিরিক্ত সুরক্ষার জন্য চালু করুন'}
                </div>
              </div>
              {is2faEnabled && manageMode === 'status' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode('regenerate');
                      setTotpPassword('');
                      setTotpCode('');
                      setErrorMsg('');
                      setSuccessMsg('');
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {isEn ? 'New Codes' : 'নতুন কোড'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode('disable');
                      setTotpPassword('');
                      setTotpCode('');
                      setErrorMsg('');
                      setSuccessMsg('');
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    {isEn ? 'Disable' : 'বন্ধ করুন'}
                  </button>
                </div>
              )}
            </div>

            {/* Freshly generated Backup Recovery Codes */}
            {backupCodes.length > 0 && (
              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
                <div className="text-xs font-semibold text-amber-950">
                  {isEn
                    ? 'Save these 8 single-use backup recovery codes in a safe place'
                    : 'এই ৮টি একবার-ব্যবহারযোগ্য ব্যাকআপ কোড নিরাপদ স্থানে সংরক্ষণ করুন'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {backupCodes.map((codeItem) => (
                    <div
                      key={codeItem}
                      className="font-mono-num rounded border border-amber-200 bg-white px-2.5 py-1.5 text-center text-xs font-semibold tracking-wider text-slate-900"
                    >
                      {codeItem}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyBackupCodes}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiedCodes ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedCodes ? (isEn ? 'Copied' : 'কপি হয়েছে') : isEn ? 'Copy All' : 'সব কপি করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBackupCodes}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {isEn ? 'Download (.txt)' : 'ডাউনলোড (.txt)'}
                  </button>
                </div>
              </div>
            )}

            {/* Setup 2FA when disabled */}
            {!is2faEnabled && !setupToken && (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-slate-600">
                  {isEn
                    ? 'Use Google Authenticator, Microsoft Authenticator, or Authy on your phone to generate 6-digit verification codes.'
                    : 'আপনার ফোনে Google Authenticator, Microsoft Authenticator অথবা Authy অ্যাপ ব্যবহার করে ৬-ডিজিটের নিরাপত্তা কোড সেটআপ করতে পারবেন।'}
                </p>
                <button
                  type="button"
                  onClick={handleStart2faSetup}
                  disabled={setupLoading}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {setupLoading
                    ? isEn
                      ? 'Generating QR Code...'
                      : 'QR কোড তৈরি হচ্ছে...'
                    : isEn
                      ? 'Set Up Two-Factor Authentication'
                      : '২এফএ (2FA) সেটআপ শুরু করুন'}
                </button>
              </div>
            )}

            {!is2faEnabled && setupToken && (
              <form onSubmit={handleConfirmEnable2fa} className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-4 border-b border-slate-100 pb-4">
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="2FA Authenticator QR Code"
                      referrerPolicy="no-referrer"
                      className="h-40 w-40 shrink-0 rounded-lg border border-slate-200 bg-white p-1.5"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2 text-xs">
                    <div className="font-semibold text-slate-900">
                      {isEn
                        ? '1. Scan QR code in your Authenticator app'
                        : '১. Authenticator অ্যাপ দিয়ে QR কোডটি স্ক্যান করুন'}
                    </div>
                    <p className="text-slate-600">
                      {isEn
                        ? 'Cannot scan? Enter this secret key manually:'
                        : 'স্ক্যান করতে না পারলে নিচের সিক্রেট কোডটি ম্যানুয়ালি লিখুন:'}
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="font-mono-num flex-1 truncate rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800">
                        {setupSecret}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedSecret ? (isEn ? 'Copied' : 'কপি') : isEn ? 'Copy' : 'কপি'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? '2. Current Password' : '২. বর্তমান পাসওয়ার্ড'}
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={totpPassword}
                      onChange={(e) => setTotpPassword(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? '3. 6-Digit App Code' : '৩. অ্যাপের ৬-ডিজিট কোড'}
                    </label>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="000000"
                      className="font-mono-num min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-semibold tracking-[0.2em] focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSetupToken('');
                      setSetupSecret('');
                      setQrDataUrl('');
                      setErrorMsg('');
                    }}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                  <button
                    type="submit"
                    disabled={totpSubmitting}
                    className="min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {totpSubmitting
                      ? isEn
                        ? 'Verifying...'
                        : 'যাচাই হচ্ছে...'
                      : isEn
                        ? 'Verify & Enable 2FA'
                        : 'যাচাই করে চালু করুন'}
                  </button>
                </div>
              </form>
            )}

            {/* Manage Disable / Regenerate Backup Codes when active */}
            {is2faEnabled && manageMode !== 'status' && (
              <form onSubmit={handleManage2faAction} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold text-slate-900">
                  {manageMode === 'disable'
                    ? isEn
                      ? 'Confirm to Disable 2FA'
                      : '২এফএ (2FA) বন্ধ করতে নিশ্চিত করুন'
                    : isEn
                      ? 'Generate 8 Fresh Backup Recovery Codes'
                      : '৮টি নতুন ব্যাকআপ রিকভারি কোড তৈরি করুন'}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Current Password' : 'বর্তমান পাসওয়ার্ড'}
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={totpPassword}
                      onChange={(e) => setTotpPassword(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {manageMode === 'disable'
                        ? isEn
                          ? '6-Digit or Backup Code'
                          : '৬-ডিজিট বা ব্যাকআপ কোড'
                        : isEn
                          ? '6-Digit Authenticator Code'
                          : 'Authenticator ৬-ডিজিট কোড'}
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="one-time-code"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="000000"
                      className="font-mono-num min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tracking-wider focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode('status');
                      setTotpPassword('');
                      setTotpCode('');
                      setErrorMsg('');
                    }}
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                  <button
                    type="submit"
                    disabled={totpSubmitting}
                    className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                      manageMode === 'disable'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                  >
                    {totpSubmitting
                      ? isEn
                        ? 'Processing...'
                        : 'প্রসেস হচ্ছে...'
                      : manageMode === 'disable'
                        ? isEn
                          ? 'Disable 2FA'
                          : '২এফএ বন্ধ করুন'
                        : isEn
                          ? 'Regenerate Codes'
                          : 'নতুন কোড তৈরি করুন'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
