import {ArrowLeft, Check, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {AuthUser} from '../shared/payrollEngine';
import {
  checkPasswordStrength,
  loginWithPassword,
  setupInitialAdmin,
  verifyTwoFactorLogin,
} from '../utils/authClient';

interface AuthGateViewProps {
  needsSetup: boolean;
  factoryName: string;
  initialLanguage: 'en' | 'bn';
  noticeMessage?: string;
  onAuthenticated: (user: AuthUser) => void;
}

export default function AuthGateView({
  needsSetup,
  factoryName,
  initialLanguage,
  noticeMessage,
  onAuthenticated,
}: AuthGateViewProps) {
  const [lang, setLang] = useState<'en' | 'bn'>(initialLanguage);
  const isEn = lang === 'en';

  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [displayName, setDisplayName] = useState(needsSetup ? 'System Admin' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Two-Factor Step-2 Challenge State
  const [challengeToken, setChallengeToken] = useState('');
  const [challengeUsername, setChallengeUsername] = useState('');
  const [backupRemaining, setBackupRemaining] = useState(0);
  const [otpCode, setOtpCode] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const pwStrength = checkPasswordStrength(password);
  const is2faStep = Boolean(challengeToken) && !needsSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (is2faStep) {
      const cleanCode = otpCode.trim();
      if (!cleanCode) {
        setErrorMsg(
          useRecoveryMode
            ? isEn
              ? 'Please enter an 8-character backup recovery code.'
              : 'অনুগ্রহ করে ৮-অক্ষরের ব্যাকআপ রিকভারি কোড লিখুন।'
            : isEn
              ? 'Please enter the 6-digit code from your authenticator app.'
              : 'অনুগ্রহ করে Authenticator অ্যাপের ৬-ডিজিট কোড লিখুন।'
        );
        return;
      }
      setSubmitting(true);
      try {
        const res = await verifyTwoFactorLogin({
          challengeToken,
          code: cleanCode,
          isRecoveryCode: useRecoveryMode,
        });
        onAuthenticated(res.user);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Two-factor verification failed.'
              : '২-ধাপের যাচাই ব্যর্থ হয়েছে।'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setErrorMsg(
        isEn
          ? 'Please enter both username and password.'
          : 'অনুগ্রহ করে ইউজারনেম এবং পাসওয়ার্ড লিখুন।'
      );
      return;
    }

    if (needsSetup) {
      if (!pwStrength.valid) {
        setErrorMsg(isEn ? pwStrength.errorEn : pwStrength.errorBn);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg(
          isEn
            ? 'Passwords do not match.'
            : 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      if (needsSetup) {
        const result = await setupInitialAdmin({
          username: cleanUsername,
          displayName: displayName.trim() || 'System Admin',
          password,
        });
        onAuthenticated(result.user);
      } else {
        const result = await loginWithPassword({
          username: cleanUsername,
          password,
        });
        if ('requires2fa' in result && result.requires2fa) {
          setChallengeToken(result.challengeToken);
          setChallengeUsername(result.username);
          setBackupRemaining(result.backupCodesRemaining || 0);
          setOtpCode('');
          setUseRecoveryMode(false);
          setPassword('');
        } else if ('user' in result) {
          onAuthenticated(result.user);
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Authentication failed.'
            : 'লগইন সম্পন্ন করা যায়নি।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Language Bar */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between pt-2">
        <div className="text-sm font-bold tracking-tight text-slate-900 truncate">
          Corporate Payroll
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              lang === 'en'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLang('bn')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              lang === 'bn'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      {/* Center Auth Surface */}
      <div className="mx-auto my-8 w-full max-w-md">
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{factoryName || 'Corporate HR & Payroll'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {needsSetup
                  ? isEn
                    ? 'Initial Setup'
                    : 'প্রাথমিক সেটআপ'
                  : is2faStep
                    ? isEn
                      ? `2FA Verification · @${challengeUsername}`
                      : `২এফএ যাচাই · @${challengeUsername}`
                    : isEn
                      ? 'Role-Secured Access'
                      : 'সুরক্ষিত প্রবেশ'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 border border-teal-100">
                {needsSetup || is2faStep ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {needsSetup
                    ? isEn
                      ? 'Create Initial Admin Account'
                      : 'প্রাথমিক অ্যাডমিন অ্যাকাউন্ট তৈরি করুন'
                    : is2faStep
                      ? isEn
                        ? 'Two-Factor Verification'
                        : '২-ধাপের নিরাপত্তা যাচাই'
                      : isEn
                        ? 'Sign In to Payroll System'
                        : 'পেরোল সিস্টেমে সাইন ইন করুন'}
                </h1>
              </div>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              {needsSetup
                ? isEn
                  ? 'No administrator account exists on this server yet. Claim your primary Admin account below to lock access and manage roles.'
                  : 'এই সার্ভারে এখনো কোনো অ্যাডমিন অ্যাকাউন্ট নেই। সিস্টেম সুরক্ষিত করতে এবং ইউজার ও রোল পরিচালনা করতে নিচে প্রথম অ্যাডমিন অ্যাকাউন্ট তৈরি করুন।'
                : is2faStep
                  ? useRecoveryMode
                    ? isEn
                      ? 'Enter one of your saved 8-character single-use backup recovery codes.'
                      : 'আপনার সংরক্ষিত ৮-অক্ষরের যেকোনো একটি অব্যবহৃত ব্যাকআপ রিকভারি কোড লিখুন।'
                    : isEn
                      ? 'Open your Authenticator app and enter the 6-digit verification code for your account.'
                      : 'আপনার Authenticator অ্যাপ খুলে অ্যাকাউন্টের বর্তমান ৬-ডিজিটের কোডটি লিখুন।'
                  : isEn
                    ? 'Enter your authorized account credentials to access your assigned workspace and departments.'
                    : 'আপনার নির্ধারিত ওয়ার্কস্পেস ও ডিপার্টমেন্টে প্রবেশ করতে অনুমোদিত ইউজারনেম ও পাসওয়ার্ড দিন।'}
            </p>
          </div>

          {noticeMessage && !errorMsg && !is2faStep && (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
            >
              {noticeMessage}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {is2faStep ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {useRecoveryMode
                      ? isEn
                        ? 'Backup Recovery Code'
                        : 'ব্যাকআপ রিকভারি কোড'
                      : isEn
                        ? '6-Digit Verification Code'
                        : '৬-ডিজিটের যাচাইকরণ কোড'}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    inputMode={useRecoveryMode ? 'text' : 'numeric'}
                    autoComplete="one-time-code"
                    maxLength={useRecoveryMode ? 16 : 7}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder={useRecoveryMode ? 'XXXX-XXXX' : '000000'}
                    className="font-mono-num min-h-[46px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-lg font-semibold tracking-[0.25em] text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryMode((prev) => !prev);
                      setOtpCode('');
                      setErrorMsg('');
                    }}
                    className="font-medium text-teal-700 hover:underline"
                  >
                    {useRecoveryMode
                      ? isEn
                        ? 'Use Authenticator 6-digit code instead'
                        : 'Authenticator ৬-ডিজিট কোড ব্যবহার করুন'
                      : isEn
                        ? `Use backup recovery code (${backupRemaining} left)`
                        : `ব্যাকআপ রিকভারি কোড ব্যবহার করুন (${backupRemaining}টি বাকি)`}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setChallengeToken('');
                      setChallengeUsername('');
                      setOtpCode('');
                      setErrorMsg('');
                    }}
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {isEn ? 'Back' : 'ফিরে যান'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting
                    ? isEn
                      ? 'Verifying...'
                      : 'যাচাই হচ্ছে...'
                    : isEn
                      ? 'Verify & Sign In'
                      : 'যাচাই করে প্রবেশ করুন'}
                </button>
              </>
            ) : (
              <>
                {needsSetup && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isEn ? 'Full Name' : 'পূর্ণ নাম'}
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={
                        isEn ? 'e.g. Managing Director / System Admin' : 'যেমন: সিস্টেম অ্যাডমিন'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Username' : 'ইউজারনেম'}
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={
                      isEn ? 'Enter username (e.g. admin)' : 'ইউজারনেম লিখুন (যেমন: admin)'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Password' : 'পাসওয়ার্ড'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        needsSetup
                          ? isEn
                            ? '8+ chars with letters & numbers'
                            : 'কমপক্ষে ৮ অক্ষর (অক্ষর ও সংখ্যা)'
                          : isEn
                            ? 'Enter password'
                            : 'পাসওয়ার্ড লিখুন'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3.5 pr-10 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                      aria-label={
                        showPassword
                          ? isEn
                            ? 'Hide password'
                            : 'পাসওয়ার্ড লুকান'
                          : isEn
                            ? 'Show password'
                            : 'পাসওয়ার্ড দেখুন'
                      }
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {needsSetup && password.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasMinLength && pwStrength.hasMaxLength
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '8+ characters' : '৮+ অক্ষর'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '1 letter' : '১টি অক্ষর'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          pwStrength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '1 number' : '১টি সংখ্যা'}
                      </span>
                    </div>
                  )}
                </div>

                {needsSetup && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isEn ? 'Confirm Password' : 'পাসওয়ার্ড নিশ্চিত করুন'}
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={isEn ? 'Re-enter password' : 'আবার পাসওয়ার্ডটি লিখুন'}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {needsSetup ? <UserPlus className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
                  {submitting
                    ? isEn
                      ? 'Please wait...'
                      : 'অপেক্ষা করুন...'
                    : needsSetup
                      ? isEn
                        ? 'Create Admin Account & Sign In'
                        : 'অ্যাডমিন অ্যাকাউন্ট তৈরি ও প্রবেশ করুন'
                      : isEn
                        ? 'Sign In'
                        : 'সাইন ইন করুন'}
                </button>
              </>
            )}
          </form>
        </div>
      </div>

      {/* Quiet Footer */}
      <div className="mx-auto w-full max-w-md pb-2 text-center text-xs text-slate-400">
        {isEn
          ? 'Corporate HR, Attendance & Payroll Management System'
          : 'কর্পোরেট বেতন, হাজিরা ও মানবসম্পদ ব্যবস্থাপনা সিস্টেম'}
      </div>
    </div>
  );
}
