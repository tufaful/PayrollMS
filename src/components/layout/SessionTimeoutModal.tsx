interface SessionTimeoutModalProps {
  countdownSeconds: number;
  isEn: boolean;
  onSignOutNow: () => void;
  onStaySignedIn: () => void;
}

export default function SessionTimeoutModal({
  countdownSeconds,
  isEn,
  onSignOutNow,
  onStaySignedIn,
}: SessionTimeoutModalProps) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-4 no-print"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isEn ? 'Session Timeout Warning' : 'অটো-লগআউট সতর্কতা'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEn ? 'You have been inactive for a while.' : 'আপনি বেশ কিছুক্ষণ কোনো কাজ করেননি।'}
            </p>
          </div>
          <div className="font-mono-num text-xl font-bold text-amber-700 tabular-nums">
            00:{String(countdownSeconds).padStart(2, '0')}
          </div>
        </div>

        <p className="text-xs leading-relaxed text-slate-600">
          {isEn
            ? `For account security, you will be automatically signed out in ${countdownSeconds} second(s). Click "Stay Signed In" to continue working.`
            : `নিরাপত্তার স্বার্থে আর ${countdownSeconds} সেকেন্ড পর আপনাকে স্বয়ংক্রিয়ভাবে লগআউট করা হবে। কাজ চালিয়ে যেতে "সক্রিয় থাকুন" বাটনে ক্লিক করুন।`}
        </p>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onSignOutNow}
            className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {isEn ? 'Sign Out Now' : 'এখনই লগআউট'}
          </button>
          <button
            type="button"
            onClick={onStaySignedIn}
            className="min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            {isEn ? 'Stay Signed In' : 'সক্রিয় থাকুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
