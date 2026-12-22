import { cn } from 'cn';
import type { SectionState } from './sections';

export interface TrackEntry {
  section: { id: string; title: string };
  done: number;
  total: number;
  state: SectionState;
}

const trackCls: Record<SectionState, string> = {
  notStarted: 'bg-muted',
  inProgress: 'bg-[color-mix(in_oklab,var(--destructive)_14%,transparent)]',
  done: 'bg-primary',
};

const fillCls: Record<SectionState, string> = {
  notStarted: 'bg-transparent',
  inProgress: 'bg-[color-mix(in_oklab,var(--destructive)_70%,transparent)]',
  done: 'bg-primary',
};

const textCls: Record<SectionState, string> = {
  notStarted: 'text-muted-foreground',
  inProgress: 'text-[color-mix(in_oklab,var(--destructive)_75%,var(--foreground))]',
  done: 'text-primary',
};

const count = (entry: TrackEntry) => `${entry.section.title} ${entry.done}/${entry.total}`;

export function SectionTrack({ progress, compact = false }: { progress: TrackEntry[]; compact?: boolean }) {
  if (progress.length === 0) return null;
  const summary = progress.map(count).join(', ');
  const grow = (entry: TrackEntry) => Math.max(entry.total, 1);
  const last = progress.length - 1;

  return (
    <div role="img" aria-label={summary} title={compact ? summary : undefined} className="section-track">
      <div className={cn('flex gap-[2px]', compact ? 'h-1.5' : 'h-2')}>
        {progress.map((entry, at) => (
          <div
            key={entry.section.id}
            data-state={entry.state}
            style={{ flexGrow: grow(entry), flexBasis: 0 }}
            className={cn(
              'relative min-w-1 overflow-hidden',
              trackCls[entry.state],
              at === 0 && 'rounded-l-[4px]',
              at === last && 'rounded-r-[4px]',
            )}
          >
            <div
              data-fill
              style={{ width: `${entry.total === 0 ? 0 : (entry.done / entry.total) * 100}%` }}
              className={cn('h-full motion-safe:transition-[width] duration-300', fillCls[entry.state])}
            />
          </div>
        ))}
      </div>
      {!compact && (
        <div className="mt-1.5 flex gap-[2px]" aria-hidden>
          {progress.map((entry) => (
            <div
              key={entry.section.id}
              style={{ flexGrow: grow(entry), flexBasis: 0 }}
              className={cn('flex min-w-0 items-baseline gap-1.5 text-xs', textCls[entry.state])}
            >
              <span className="truncate">{entry.section.title}</span>
              <span className="font-mono tabular-nums">
                {entry.done}/{entry.total}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
