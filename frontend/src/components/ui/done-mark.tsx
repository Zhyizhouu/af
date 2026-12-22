import { cn } from 'cn';

export function DoneMark({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('done-mark', className)} role="img" aria-label={label}>
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3.5 8.5l3 3 6-7"
          pathLength={1}
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}
