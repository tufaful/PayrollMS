import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import QRCode from 'qrcode';
import {useState, type FormEvent} from 'react';
import type {AuthUser} from '../shared/payrollEngine';
import {
  checkPasswordStrength,
  completeForgotPasswordReset,
  enableTotp,
  loginWithPassword,
  requestTotpSetup,
  setupInitialAdmin,
  verifyForgotPassword2fa,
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

  // Two-Factor Step-2 Challenge State (for existing users signing in)
  const [challengeToken, setChallengeToken] = useState('');
  const [challengeUsername, setChallengeUsername] = useState('');
  const [backupRemaining, setBackupRemaining] = useState(0);
  const [otpCode, setOtpCode] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);

  // Optional 2FA Onboarding State (immediately after initial admin creation)
  const [setup2faUser, setSetup2faUser] = useState<AuthUser | null>(null);
  const [setup2faPhase, setSetup2faPhase] = useState<'choice' | 'scan' | 'backup'>('choice');
  const [setup2faLoading, setSetup2faLoading] = useState(false);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Self-Service Forgot Password via 2FA State
  const [forgotPhase, setForgotPhase] = useState<'none' | 'verify' | 'new_password'>('none');
  const [resetUsername, setResetUsername] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetUseRecovery, setResetUseRecovery] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [successNotice, setSuccessNotice] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const pwStrength = checkPasswordStrength(password);
  const resetPwStrength = checkPasswordStrength(resetNewPassword);
  const isInitial2faStep = Boolean(setup2faUser);
  const isForgotStep = !needsSetup && !isInitial2faStep && forgotPhase !== 'none';
  const is2faStep = Boolean(challengeToken) && !needsSetup && !isInitial2faStep && !isForgotStep;

  const closeForgotFlow = (prefillUsername?: string) => {
    setForgotPhase('none');
    setResetCode('');
    setResetUseRecovery(false);
    setResetToken('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setShowResetPassword(false);
    setErrorMsg('');
    if (prefillUsername) {
      setUsername(prefillUsername);
    }
  };

  const handleForgotVerify2fa = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanUser = resetUsername.trim();
    const cleanCode = resetCode.trim();
    if (!cleanUser || !cleanCode) {
      setErrorMsg(
        isEn
          ? 'Please enter both your username and verification code.'
          : 'অনুগ্রহ করে ইউজারনেম এবং যাচাইকরণ কোড লিখুন।'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await verifyForgotPassword2fa({
        username: cleanUser,
        code: cleanCode,
        isRecoveryCode: resetUseRecovery,
      });
      setResetToken(res.resetToken);
      setResetUsername(res.username);
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setForgotPhase('new_password');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not verify 2FA code.'
            : '২এফএ যাচাই করা যায়নি।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotCompleteReset = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!resetPwStrength.valid) {
      setErrorMsg(isEn ? resetPwStrength.errorEn : resetPwStrength.errorBn);
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMsg(
        isEn
          ? 'Passwords do not match.'
          : 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।'
      );
      return;
    }
    setSubmitting(true);
    try {
      await completeForgotPasswordReset({
        resetToken,
        newPassword: resetNewPassword,
      });
      const verifiedUser = resetUsername;
      closeForgotFlow(verifiedUser);
      setPassword('');
      setSuccessNotice(
        isEn
          ? 'Password reset successful! All previous sessions were signed out. Please sign in with your new password.'
          : 'পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! আগের সব সেশন লগআউট করা হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে সাইন ইন করুন।'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to reset password.'
            : 'পাসওয়ার্ড রিসেট করা যায়নি।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const finishInitial2fa = (finalUser: AuthUser) => {
    setPassword('');
    setConfirmPassword('');
    setSetupSecret('');
    setSetupToken('');
    setQrDataUrl('');
    setSetupCode('');
    setBackupCodes([]);
    setCopiedSecret(false);
    setCopiedCodes(false);
    setSetup2faUser(null);
    onAuthenticated(finalUser);
  };

  const handleStartInitial2faSetup = async () => {
    setErrorMsg('');
    setSetup2faLoading(true);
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
      setSetupCode('');
      setSetup2faPhase('scan');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to start 2FA setup.'
            : '২এফএ সেটআপ শুরু করা যায়নি।'
      );
    } finally {
      setSetup2faLoading(false);
    }
  };

  const handleVerifyInitial2fa = async (e: FormEvent) => {
    e.preventDefault();
    if (!setup2faUser) return;
    setErrorMsg('');
    const cleanCode = setupCode.trim();
    if (!cleanCode) {
      setErrorMsg(
        isEn
          ? 'Please enter the 6-digit code from your authenticator app.'
          : 'অনুগ্রহ করে Authenticator অ্যাপের ৬-ডিজিট কোড লিখুন।'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await enableTotp({
        setupToken,
        code: cleanCode,
        currentPassword: password,
      });
      setPassword('');
      setConfirmPassword('');
      setSetupSecret('');
      setSetupToken('');
      setQrDataUrl('');
      setSetupCode('');
      setSetup2faUser(res.user);
      setBackupCodes(res.backupCodes || []);
      setSetup2faPhase('backup');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Invalid 6-digit verification code.'
            : 'ভুল ৬-ডিজিট কোড। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyText = async (text: string, type: 'secret' | 'codes') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'secret') {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 1800);
      } else {
        setCopiedCodes(true);
        setTimeout(() => setCopiedCodes(false), 1800);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadBackupCodes = () => {
    if (!setup2faUser || backupCodes.length === 0) return;
    const content = [
      `${factoryName || 'Corporate HR & Payroll'} - 2FA Backup Recovery Codes`,
      `Account: @${setup2faUser.username}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code can be used once to sign in if you lose your authenticator app:',
      '',
      ...backupCodes,
    ].join('\n');
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll-2fa-backup-${setup2faUser.username}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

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
        setSetup2faUser(result.user);
        setSetup2faPhase('choice');
        setErrorMsg('');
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
                {isInitial2faStep
                  ? isEn
                    ? `Optional 2FA Setup · @${setup2faUser?.username}`
                    : `ঐচ্ছিক ২এফএ সেটআপ · @${setup2faUser?.username}`
                  : needsSetup
                    ? isEn
                      ? 'Initial Setup'
                      : 'প্রাথমিক সেটআপ'
                    : isForgotStep
                      ? isEn
                        ? 'Account Recovery via 2FA'
                        : '২এফএ অ্যাকাউন্ট রিকভারি'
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
                {isInitial2faStep || needsSetup || isForgotStep || is2faStep ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {isInitial2faStep
                    ? setup2faPhase === 'backup'
                      ? isEn
                        ? 'Save Backup Recovery Codes'
                        : 'ব্যাকআপ রিকভারি কোড সংরক্ষণ করুন'
                      : isEn
                        ? 'Enable Two-Factor Authentication'
                        : 'টু-ফ্যাক্টর নিরাপত্তা (2FA) চালু করুন'
                    : needsSetup
                      ? isEn
                        ? 'Create Initial Admin Account'
                        : 'প্রাথমিক অ্যাডমিন অ্যাকাউন্ট তৈরি করুন'
                      : isForgotStep
                        ? forgotPhase === 'new_password'
                          ? isEn
                            ? 'Set a New Password'
                            : 'নতুন পাসওয়ার্ড সেট করুন'
                          : isEn
                            ? 'Reset Password via 2FA'
                            : '২এফএ দিয়ে পাসওয়ার্ড রিসেট'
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
              {isInitial2faStep
                ? setup2faPhase === 'choice'
                  ? isEn
                    ? 'Your admin account is created! Add an extra layer of security using an Authenticator app (Google Authenticator, Authy, etc.), or skip and enable it later from your profile menu.'
                    : 'আপনার অ্যাডমিন অ্যাকাউন্ট তৈরি হয়েছে! অতিরিক্ত নিরাপত্তার জন্য এখনই Authenticator অ্যাপ দিয়ে 2FA চালু করতে পারেন, অথবা পরে প্রোফাইল মেনু থেকেও চালু করতে পারবেন।'
                  : setup2faPhase === 'scan'
                    ? isEn
                      ? 'Scan this QR code with your Authenticator app and enter the 6-digit code to activate 2FA.'
                      : 'আপনার Authenticator অ্যাপ দিয়ে নিচের QR কোডটি স্ক্যান করুন এবং ৬-ডিজিটের কোডটি লিখে 2FA চালু করুন।'
                    : isEn
                      ? 'Two-factor authentication is now active. Store these single-use backup codes in a safe place—they are shown only once.'
                      : 'টু-ফ্যাক্টর নিরাপত্তা সফলভাবে চালু হয়েছে। নিচের একবার-ব্যবহারযোগ্য ব্যাকআপ কোডগুলো নিরাপদ স্থানে সংরক্ষণ করুন—এগুলো শুধু একবারই দেখানো হবে।'
                : needsSetup
                  ? isEn
                    ? 'No administrator account exists on this server yet. Claim your primary Admin account below to lock access and manage roles.'
                    : 'এই সার্ভারে এখনো কোনো অ্যাডমিন অ্যাকাউন্ট নেই। সিস্টেম সুরক্ষিত করতে এবং ইউজার ও রোল পরিচালনা করতে নিচে প্রথম অ্যাডমিন অ্যাকাউন্ট তৈরি করুন।'
                  : isForgotStep
                    ? forgotPhase === 'new_password'
                      ? isEn
                        ? `Identity verified for @${resetUsername}. Enter your new password below. All existing sessions will be signed out.`
                        : `@${resetUsername} এর পরিচয় যাচাই হয়েছে। নিচে নতুন পাসওয়ার্ড লিখুন—সব পুরনো সেশন স্বয়ংক্রিয়ভাবে লগআউট হয়ে যাবে।`
                      : isEn
                        ? 'Enter your username and a 6-digit Authenticator code (or backup recovery code). Accounts without 2FA must be reset by an administrator.'
                        : 'আপনার ইউজারনেম এবং Authenticator অ্যাপের ৬-ডিজিট কোড (বা ব্যাকআপ রিকভারি কোড) লিখুন। যেসব অ্যাকাউন্টে 2FA চালু নেই, সেগুলো অ্যাডমিনের মাধ্যমে রিসেট করতে হবে।'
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

          {successNotice && !errorMsg && !isForgotStep && !is2faStep && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
            >
              {successNotice}
            </div>
          )}

          {noticeMessage && !successNotice && !errorMsg && !is2faStep && !isForgotStep && (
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

          {isInitial2faStep && setup2faUser ? (
            setup2faPhase === 'choice' ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  {isEn
                    ? `Admin account @${setup2faUser.username} is ready. Enabling 2FA is recommended for payroll protection.`
                    : `অ্যাডমিন অ্যাকাউন্ট @${setup2faUser.username} তৈরি হয়েছে। পেরোল তথ্যের নিরাপত্তার জন্য 2FA চালু করার পরামর্শ দেওয়া হচ্ছে।`}
                </div>
                <button
                  type="button"
                  disabled={setup2faLoading}
                  onClick={handleStartInitial2faSetup}
                  className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {setup2faLoading
                    ? isEn
                      ? 'Preparing QR Code...'
                      : 'QR কোড তৈরি হচ্ছে...'
                    : isEn
                      ? 'Enable 2FA Now'
                      : 'এখনই 2FA চালু করুন'}
                </button>
                <button
                  type="button"
                  disabled={setup2faLoading}
                  onClick={() => finishInitial2fa(setup2faUser)}
                  className="min-h-[42px] flex w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Skip for Now (Set Up Later)' : 'পরে করব (ড্যাশবোর্ডে যান)'}
                </button>
              </div>
            ) : setup2faPhase === 'scan' ? (
              <form onSubmit={handleVerifyInitial2fa} className="space-y-4">
                {qrDataUrl && (
                  <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <img
                      src={qrDataUrl}
                      alt={isEn ? '2FA Authenticator QR Code' : '২এফএ Authenticator QR কোড'}
                      className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-1"
                    />
                    <div className="w-full space-y-1 text-center">
                      <div className="text-[11px] font-medium text-slate-500">
                        {isEn ? 'Or enter this key manually:' : 'অথবা ম্যানুয়ালি এই কী-টি লিখুন:'}
                      </div>
                      <div className="flex items-center justify-center gap-2">
                        <code className="font-mono-num rounded bg-white border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-800 break-all">
                          {setupSecret}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyText(setupSecret, 'secret')}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 shrink-0"
                        >
                          {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedSecret ? (isEn ? 'Copied' : 'কপি') : isEn ? 'Copy' : 'কপি'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-setup-2fa-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? '6-Digit Verification Code' : '৬-ডিজিটের যাচাইকরণ কোড'}
                  </label>
                  <input
                    id="auth-setup-2fa-code"
                    type="text"
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    value={setupCode}
                    onChange={(e) => setSetupCode(e.target.value)}
                    placeholder="000000"
                    className="font-mono-num min-h-[46px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-lg font-semibold tracking-[0.25em] text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {submitting
                      ? isEn
                        ? 'Activating...'
                        : 'চালু হচ্ছে...'
                      : isEn
                        ? 'Verify & Activate 2FA'
                        : 'যাচাই করে 2FA চালু করুন'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => finishInitial2fa(setup2faUser)}
                    className="min-h-[40px] flex w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                  >
                    {isEn ? 'Skip for Now' : 'পরে করব'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                  {backupCodes.map((code) => (
                    <div
                      key={code}
                      className="font-mono-num rounded border border-amber-200/80 bg-white px-2.5 py-1.5 text-center text-xs font-semibold tracking-wider text-slate-900"
                    >
                      {code}
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(backupCodes.join('\n'), 'codes')}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedCodes ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedCodes
                      ? isEn
                        ? 'Copied All'
                        : 'সব কপি হয়েছে'
                      : isEn
                        ? 'Copy Codes'
                        : 'কোড কপি করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBackupCodes}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {isEn ? 'Download .txt' : 'ডাউনলোড (.txt)'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => finishInitial2fa(setup2faUser)}
                  className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors"
                >
                  {isEn ? 'Continue to Dashboard' : 'ড্যাশবোর্ডে প্রবেশ করুন'}
                </button>
              </div>
            )
          ) : isForgotStep ? (
            forgotPhase === 'verify' ? (
              <form onSubmit={handleForgotVerify2fa} className="space-y-4">
                <div>
                  <label htmlFor="auth-reset-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Username' : 'ইউজারনেম'}
                  </label>
                  <input
                    id="auth-reset-username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    placeholder={
                      isEn ? 'Enter your username' : 'আপনার ইউজারনেম লিখুন'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="auth-reset-2fa-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {resetUseRecovery
                      ? isEn
                        ? 'Backup Recovery Code'
                        : 'ব্যাকআপ রিকভারি কোড'
                      : isEn
                        ? '6-Digit Authenticator Code'
                        : '৬-ডিজিটের Authenticator কোড'}
                  </label>
                  <input
                    id="auth-reset-2fa-code"
                    type="text"
                    required
                    inputMode={resetUseRecovery ? 'text' : 'numeric'}
                    autoComplete="one-time-code"
                    maxLength={resetUseRecovery ? 16 : 7}
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder={resetUseRecovery ? 'XXXX-XXXX' : '000000'}
                    className="font-mono-num min-h-[46px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-lg font-semibold tracking-[0.25em] text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setResetUseRecovery((prev) => !prev);
                      setResetCode('');
                      setErrorMsg('');
                    }}
                    className="font-medium text-teal-700 hover:underline"
                  >
                    {resetUseRecovery
                      ? isEn
                        ? 'Use 6-digit Authenticator code'
                        : '৬-ডিজিট Authenticator কোড ব্যবহার করুন'
                      : isEn
                        ? 'Use backup recovery code'
                        : 'ব্যাকআপ রিকভারি কোড ব্যবহার করুন'}
                  </button>

                  <button
                    type="button"
                    onClick={() => closeForgotFlow(resetUsername.trim())}
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {isEn ? 'Back to Sign In' : 'লগইনে ফিরে যান'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting
                    ? isEn
                      ? 'Verifying...'
                      : 'যাচাই হচ্ছে...'
                    : isEn
                      ? 'Verify & Continue'
                      : 'যাচাই করে এগিয়ে যান'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleForgotCompleteReset} className="space-y-4">
                <div>
                  <label htmlFor="auth-reset-new-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'New Password' : 'নতুন পাসওয়ার্ড'}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-reset-new-password"
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder={
                        isEn
                          ? '8+ chars with letters & numbers'
                          : 'কমপক্ষে ৮ অক্ষর (অক্ষর ও সংখ্যা)'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3.5 pr-10 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                      aria-label={
                        showResetPassword
                          ? isEn
                            ? 'Hide password'
                            : 'পাসওয়ার্ড লুকান'
                          : isEn
                            ? 'Show password'
                            : 'পাসওয়ার্ড দেখুন'
                      }
                    >
                      {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {resetNewPassword.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          resetPwStrength.hasMinLength && resetPwStrength.hasMaxLength
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '8+ characters' : '৮+ অক্ষর'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          resetPwStrength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '1 letter' : '১টি অক্ষর'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          resetPwStrength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '1 number' : '১টি সংখ্যা'}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="auth-reset-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Confirm New Password' : 'নতুন পাসওয়ার্ড নিশ্চিত করুন'}
                  </label>
                  <input
                    id="auth-reset-confirm-password"
                    type={showResetPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    placeholder={isEn ? 'Re-enter new password' : 'আবার নতুন পাসওয়ার্ড লিখুন'}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                  >
                    <KeyRound className="h-4 w-4" />
                    {submitting
                      ? isEn
                        ? 'Resetting...'
                        : 'রিসেট হচ্ছে...'
                      : isEn
                        ? 'Reset Password'
                        : 'পাসওয়ার্ড রিসেট করুন'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => closeForgotFlow(resetUsername)}
                    className="min-h-[40px] flex w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                  >
                    {isEn ? 'Cancel & Return to Sign In' : 'বাতিল করে লগইনে ফিরে যান'}
                  </button>
                </div>
              </form>
            )
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {is2faStep ? (
              <>
                <div>
                  <label htmlFor="auth-login-2fa-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {useRecoveryMode
                      ? isEn
                        ? 'Backup Recovery Code'
                        : 'ব্যাকআপ রিকভারি কোড'
                      : isEn
                        ? '6-Digit Verification Code'
                        : '৬-ডিজিটের যাচাইকরণ কোড'}
                  </label>
                  <input
                    id="auth-login-2fa-code"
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
                    <label htmlFor="auth-display-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isEn ? 'Full Name' : 'পূর্ণ নাম'}
                    </label>
                    <input
                      id="auth-display-name"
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
                  <label htmlFor="auth-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Username' : 'ইউজারনেম'}
                  </label>
                  <input
                    id="auth-username"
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
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isEn ? 'Password' : 'পাসওয়ার্ড'}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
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
                    <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isEn ? 'Confirm Password' : 'পাসওয়ার্ড নিশ্চিত করুন'}
                    </label>
                    <input
                      id="auth-confirm-password"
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

                {!needsSetup && (
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSuccessNotice('');
                        setResetUsername(username.trim());
                        setResetCode('');
                        setResetUseRecovery(false);
                        setForgotPhase('verify');
                      }}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      {isEn
                        ? 'Forgot password? Reset with 2FA'
                        : 'পাসওয়ার্ড ভুলে গেছেন? ২এফএ দিয়ে রিসেট করুন'}
                    </button>
                  </div>
                )}
              </>
            )}
          </form>
          )}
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
