import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { cn } from 'cn';
import { Checkbox } from '../../components/ui/checkbox';
import { useSession } from '../../app/session';
import { useSwipeTick } from '../../components/useSwipeTick';
import { db, type CalendarEventRow } from '../../data/db';
import { sessionSteps, type SessionSection } from './sessions';
import { toggleStep, type SectionState } from './sections';
import { SectionTrack, type TrackEntry } from './SectionTrack';

export const stateText: Record<SectionState, string> = {
  notStarted: 'text-muted-foreground',
  inProgress: 'text-[color-mix(in_oklab,var(--destructive)_75%,var(--foreground))]',
  done: 'text-primary',
};

export const trackOf = (sections: SessionSection[]): TrackEntry[] =>
  sections.map(({ section, progress }) => ({ section: { id: section.id, title: section.title }, ...progress }));

export function useSessionSections(event: CalendarEventRow | null | undefined) {
  const { revision, requestSync } = useSession();
  const [tick, setTick] = useState(0);
  const [sections, setSections] = useState<SessionSection[]>([]);
  const key = `${event?.id}:${event?.taskId}:${(event?.sectionIds ?? []).join(',')}`;

  useEffect(() => {
    if (!event) {
      setSections([]);
      return;
    }
    let cancelled = false;
    void sessionSteps(event).then((next) => {
      if (!cancelled) setSections(next);
    });
    return () => {
      cancelled = true;
    };
  }, [key, revision, tick]);

  const toggle = useCallback(
    async (stepId: string) => {
      await toggleStep(stepId);
      setTick((n) => n + 1);
      requestSync();
    },
    [requestSync],
  );

  return { sections, toggle };
}

export function useSessionEvent(id: string): CalendarEventRow | null {
  const { revision } = useSession();
  const [event, setEvent] = useState<CalendarEventRow | null>(null);
  useEffect(() => {
    let cancelled = false;
    void db()
      .calendarEvents.get(id)
      .then((row) => {
        if (!cancelled) setEvent(row && !row.deleted && row.taskId ? row : null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, revision]);
  return event;
}

export function SwipeTickRow({
  checked,
  onChange,
  className,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const { rowProps, fillStyle, dragging } = useSwipeTick(checked, onChange);
  return (
    <div {...rowProps} className={className}>
      {dragging && <span aria-hidden="true" style={fillStyle} />}
      {children}
    </div>
  );
}

export function SessionSteps({
  sections,
  onToggle,
}: {
  sections: SessionSection[];
  onToggle: (stepId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {sections.map(({ section, steps, progress }) => (
        <div key={section.id}>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
              {section.title}
            </span>
            <span className={cn('font-mono text-xs tabular-nums', stateText[progress.state])}>
              {progress.done}/{progress.total}
            </span>
          </div>
          {steps.length === 0 && <p className="text-xs text-muted-foreground">No steps yet.</p>}
          {steps.map((step) => (
            <SwipeTickRow
              key={step.id}
              checked={step.checked}
              onChange={() => onToggle(step.id)}
              className="flex items-center gap-1 border-b border-border py-1.5 last:border-b-0"
            >
              <Checkbox
                variant="tick"
                className="mx-1.5"
                checked={step.checked}
                aria-label={`Done: ${step.text || 'step'}`}
                onCheckedChange={() => onToggle(step.id)}
              />
              <span className={cn('min-w-0 flex-1 text-[13px]', step.checked && 'is-done-text')}>{step.text}</span>
            </SwipeTickRow>
          ))}
        </div>
      ))}
    </div>
  );
}

export function SessionPanel({
  sections,
  onToggle,
}: {
  sections: SessionSection[];
  onToggle: (stepId: string) => void;
}) {
  if (sections.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <SectionTrack progress={trackOf(sections)} />
      <SessionSteps sections={sections} onToggle={onToggle} />
    </div>
  );
}

export function SessionBlockTrack({ eventId }: { eventId: string }) {
  const event = useSessionEvent(eventId);
  const { sections } = useSessionSections(event);
  if (sections.length === 0) return null;
  return (
    <div className="mt-1 opacity-90">
      <SectionTrack progress={trackOf(sections)} compact />
    </div>
  );
}
