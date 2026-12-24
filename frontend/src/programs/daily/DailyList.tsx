import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Checkbox } from '../../components/ui/checkbox';
import { CharCount } from '../../components/ui/char-count';
import { Reveal } from '../../components/ui/reveal';
import { useSwipeTick } from '../../components/useSwipeTick';
import { useSession } from '../../app/session';
import type { ListVersionRow } from '../../data/db';
import { getDailyCheck, isDayEditable, setDailyNote, toggleDailyItem } from '../../data/dailyChecks';
import { listEvaluations } from '../../data/evaluations';
import { LIMITS } from '../../data/limits';
import { dailyVersionFor, loadDayData, markOn } from '../../data/dayTypes';
import { toneColor } from '../../data/tones';
import { dayLabel, jakartaDayKey, msUntilJakartaMidnight } from '../habits/time';
import { DayTypeLabel } from './DayTypeLabel';

const head = 'text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground';

export function useJakartaToday(): string {
  const [today, setToday] = useState(() => jakartaDayKey());
  useEffect(() => {
    const id = window.setTimeout(() => setToday(jakartaDayKey()), msUntilJakartaMidnight() + 50);
    return () => window.clearTimeout(id);
  }, [today]);
  return today;
}

function TickRow({ checked, onChange, children }: { checked: boolean; onChange: (next: boolean) => void; children: ReactNode }) {
  const { rowProps, fillStyle, dragging } = useSwipeTick(checked, onChange);
  return (
    <li {...rowProps} className="flex items-center gap-2.5 border-b border-border py-2 last:border-b-0">
      {dragging && <span aria-hidden="true" style={fillStyle} />}
      {children}
    </li>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="pt-1.5 text-xs text-muted-foreground">
      <p className="font-semibold">Notes:</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {notes.map((note, index) => (
          <li key={index}>- {note}</li>
        ))}
      </ul>
    </div>
  );
}

function DayNote({ day, today, editable, initial }: { day: string; today: string; editable: boolean; initial: string }) {
  const { requestSync } = useSession();
  const [text, setText] = useState(initial);
  const [status, setStatus] = useState<'saved' | 'saving'>('saved');
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(text);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    await setDailyNote(day, latest.current);
    setStatus('saved');
    requestSync();
  }, [day, requestSync]);

  useEffect(
    () => () => {
      if (timer.current === undefined) return;
      window.clearTimeout(timer.current);
      void setDailyNote(day, latest.current);
    },
    [day],
  );

  const change = (value: string) => {
    setText(value);
    latest.current = value;
    setStatus('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  };

  return (
    <section className="rounded-md border border-border bg-card p-5" aria-label="Day notes">
      <h2 className="mb-3.5 text-[15px] font-semibold">Notes for {dayLabel(day, today)}</h2>
      {editable ? (
        <>
          <textarea
            aria-label={`Notes for ${dayLabel(day, today)}`}
            value={text}
            rows={4}
            maxLength={LIMITS.note}
            onChange={(event) => change(event.target.value)}
            onBlur={() => {
              if (timer.current !== undefined) void flush();
            }}
            className="w-full min-w-0 resize-y rounded-[4px] border border-input bg-card px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {status === 'saved' ? 'Saved' : 'Saving'}
            </p>
            <CharCount length={text.length} max={LIMITS.note} />
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-[13px]">{text || <span className="text-muted-foreground">No notes.</span>}</p>
      )}
    </section>
  );
}

export function DailyList({ day, compact = false, onChange, reloadKey = 0 }: { day: string; compact?: boolean; onChange?: () => void; reloadKey?: number }) {
  const { revision, requestSync } = useSession();
  const today = useJakartaToday();
  const [loaded, setLoaded] = useState<{ version: ListVersionRow | undefined; ticked: string[]; note: string; editable: boolean; day: string; mark: string | null } | null>(null);

  const reload = useCallback(async () => {
    const [version, check, saved, { types, ranges }] = await Promise.all([dailyVersionFor(day), getDailyCheck(day), listEvaluations(), loadDayData()]);
    setLoaded({ version, ticked: check?.ticked ?? [], note: check?.note ?? '', editable: isDayEditable(day, today, saved), day, mark: markOn(ranges, types, day) });
  }, [day, today]);

  useEffect(() => {
    void reload();
  }, [reload, revision, reloadKey]);

  if (!loaded || loaded.day !== day) return <Reveal loading rows={4}>{null}</Reveal>;
  const { version, editable } = loaded;
  if (!version) {
    return (
      <p className="text-[13px] text-muted-foreground">
        No daily list yet. Set one up in <Link to="/setup" className="text-primary underline">Checklist Setup</Link>.
      </p>
    );
  }

  const ticked = new Set(loaded.ticked);
  const total = version.sections.reduce((n, s) => n + s.items.length, 0);
  const done = version.sections.reduce((n, s) => n + s.items.filter((item) => ticked.has(item.id)).length, 0);
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  const toggle = async (itemId: string) => {
    await toggleDailyItem(day, itemId);
    await reload();
    requestSync();
    onChange?.();
  };

  const sections = version.sections.map((section, index) => {
    const count = section.items.filter((item) => ticked.has(item.id)).length;
    return (
      <section
        key={section.id}
        aria-label={section.title}
        className={compact ? 'pb-2' : 'rounded-md border border-border bg-card p-5'}
      >
        <div className="flex items-center justify-between gap-2 pb-1">
          <h3 className={`${head} flex items-center gap-2`}>
            <span aria-hidden="true" className="size-2 rounded-full" style={{ background: toneColor(index) }} />
            {section.title}
          </h3>
          <span className="af-mono text-xs text-muted-foreground">
            {count}/{section.items.length}
          </span>
        </div>
        <ul className="m-0 list-none p-0">
          {section.items.map((item) => {
            const id = `daily-${day}-${item.id}`;
            return (
              <TickRow key={item.id} checked={ticked.has(item.id)} onChange={() => editable && void toggle(item.id)}>
                <Checkbox
                  id={id}
                  variant="tick"
                  checked={ticked.has(item.id)}
                  disabled={!editable}
                  onCheckedChange={() => void toggle(item.id)}
                />
                <label htmlFor={id} className={`min-w-0 flex-1 text-[13px] ${editable ? 'cursor-pointer' : 'text-muted-foreground'} ${ticked.has(item.id) ? 'is-done-text' : ''}`}>
                  {item.label}
                </label>
              </TickRow>
            );
          })}
        </ul>
        <Notes notes={section.notes} />
      </section>
    );
  });

  return (
    <Reveal loading={false} className="flex flex-col gap-3.5">
      <DayTypeLabel text={loaded.mark} />
      <div className="flex items-center gap-3">
        <span className="text-[13px]">
          <span className="af-mono">{done}</span> of <span className="af-mono">{total}</span>
        </span>
        <div
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-1 flex-1 overflow-hidden rounded-[4px] bg-muted"
        >
          <div className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-200" style={{ width: `${percent}%` }} />
        </div>
      </div>
      {compact ? <div>{sections}</div> : sections}
      {!compact && <DayNote key={day} day={day} today={today} editable={editable} initial={loaded.note} />}
    </Reveal>
  );
}
