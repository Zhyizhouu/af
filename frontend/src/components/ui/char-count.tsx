import { cn } from 'cn';

export function CharCount({ length, max, className }: { length: number; max: number; className?: string }) {
  if (length <= max * 0.8) return null;
  return (
    <span
      aria-live="polite"
      className={cn('af-mono font-mono text-xs', length >= max ? 'text-destructive' : 'text-muted-foreground', className)}
    >
      {length} / {max}
    </span>
  );
}
