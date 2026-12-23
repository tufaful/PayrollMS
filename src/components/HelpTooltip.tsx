import {HelpCircle} from 'lucide-react';
import {useEffect, useId, useRef, useState} from 'react';

interface HelpTooltipProps {
  text: string;
  align?: 'left' | 'right' | 'center';
  ariaLabel?: string;
}

export default function HelpTooltip({
  text,
  align = 'left',
  ariaLabel = 'More information',
}: HelpTooltipProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();

  useEffect(() => {
    if (!open && !pinned) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setPinned(false);
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, pinned]);

  const positionClass =
    align === 'right'
      ? 'right-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'left-0';

  return (
    <span
      ref={containerRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open || pinned}
        aria-describedby={open || pinned ? tooltipId : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((prev) => {
            const next = !prev;
            setOpen(next);
            return next;
          });
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-teal-700 focus:text-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {(open || pinned) && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`absolute bottom-full z-50 mb-2 w-64 max-w-[80vw] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 shadow-lg ${positionClass}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
