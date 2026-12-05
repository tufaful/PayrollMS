import type {AppLanguage} from '../shared/payrollEngine';

interface ClickableWorkerTriggerProps {
  employeeId: string;
  label: string;
  onOpenProfile?: (employeeId: string) => void;
  variant?: 'id' | 'name';
  className?: string;
  title?: string;
  language?: AppLanguage;
}

export default function ClickableWorkerTrigger({
  employeeId,
  label,
  onOpenProfile,
  variant = 'name',
  className = '',
  title,
  language = 'en',
}: ClickableWorkerTriggerProps) {
  if (!onOpenProfile || !employeeId) {
    return (
      <span
        className={`${variant === 'id' ? 'font-mono-num font-semibold' : ''} ${className}`.trim()}
        title={title}
      >
        {label}
      </span>
    );
  }

  const baseStyles =
    variant === 'id'
      ? 'font-mono-num font-semibold text-teal-800 hover:text-teal-700'
      : 'font-medium text-slate-900 hover:text-teal-700';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenProfile(employeeId);
      }}
      title={
        title ||
        (language === 'en' ? `${label} — View employee profile` : `${label} — শ্রমিকের প্রোফাইল দেখুন`)
      }
      className={`text-left cursor-pointer transition-colors hover:underline decoration-teal-500/70 underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:rounded print:no-underline print:text-inherit ${baseStyles} ${className}`.trim()}
    >
      {label}
    </button>
  );
}
