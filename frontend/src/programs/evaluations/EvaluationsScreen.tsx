import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../../app/session';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { Reveal } from '../../components/ui/reveal';
import { SegmentedControl } from '../../components/SegmentedControl';
import { type EvaluationRow } from '../../data/db';
import { firstTickedDay, listEvaluations, pendingEvaluations, type PendingEvaluation } from '../../data/evaluations';
import { periodLabel, weekRange, type EvaluationKind } from '../../data/periods';
import { jakartaDayKey } from '../habits/time';
import { EvaluationDetail, kindName, savedStamp } from './EvaluationDetail';
import { PeriodChart } from './PeriodChart';

type Filter = 'all' | EvaluationKind;

const filters = [
  { id: 'all', label: 'All' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'year', label: 'Yearly' },
] as const;

const panel = 'rounded-md border border-border bg-card p-5';

export function EvaluationsScreen({ today = jakartaDayKey() }: { today?: string }) {
  const { revision } = useSession();
  const [due, setDue] = useState<PendingEvaluation[]>([]);
  const [saved, setSaved] = useState<EvaluationRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [firstDay, setFirstDay] = useState(today);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<{ kind: EvaluationKind; start: string; end: string } | null>(null);

  const reload = useCallback(async () => {
    const rows = (await listEvaluations()).filter((row) => row.savedAt > 0);
    const first = (await firstTickedDay()) ?? today;
    setSaved(rows);
    setFirstDay(first);
    setDue(pendingEvaluations(today, rows, first));
    setLoaded(true);
  }, [today]);

  useEffect(() => {
    void reload();
  }, [reload, revision]);

  if (open) {
    return (
      <EvaluationDetail
        {...open}
        today={today}
        firstDay={firstDay}
        onBack={() => {
          setOpen(null);
          void reload();
        }}
      />
    );
  }

  const week = weekRange(today);
  const shown = saved.filter((row) => filter === 'all' || row.kind === filter);

  return (
    <div className="page px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      <div className="flex flex-col gap-3.5">
        <section className={panel}>
          <h2 className="mb-3.5 text-[15px] font-semibold">Due</h2>
          <Reveal loading={!loaded} rows={2}>
          {due.length === 0 ? (
            <EmptyState>Nothing due. The next weekly evaluation opens on Sunday.</EmptyState>
          ) : (
            <ul>
              {due.map((item) => (
                <li key={item.id} className="flex items-center gap-3 border-b border-border py-2 last:border-b-0">
                  <span className="w-20 text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground">
                    {kindName[item.kind]}
                  </span>
                  <span className="flex-1 text-[13px]">{periodLabel(item.kind, item.start, item.end)}</span>
                  <Button size="sm" onClick={() => setOpen({ kind: item.kind, start: item.start, end: item.end })}>
                    Start
                  </Button>
                </li>
              ))}
            </ul>
          )}
          </Reveal>
        </section>
        <section className={panel}>
          <h2 className="mb-3.5 text-[15px] font-semibold">This week so far</h2>
          <PeriodChart kind="week" start={week.start} end={week.end} today={today} firstDay={firstDay} reloadKey={revision} />
          <p className="mt-3.5 text-xs text-muted-foreground">Locks when you save this week's evaluation.</p>
        </section>
        <section className={panel}>
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold">Saved</h2>
            <SegmentedControl label="Kind" options={filters} value={filter} onChange={setFilter} size="compact" />
          </div>
          <Reveal loading={!loaded} rows={3}>
          {shown.length === 0 ? (
            <EmptyState>No saved evaluations yet.</EmptyState>
          ) : (
            <ul>
              {shown.map((row) => (
                <li key={row.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setOpen({ kind: row.kind, start: row.start, end: row.end })}
                    className="flex w-full items-center gap-3 rounded-[4px] py-2 text-left outline-none hover:bg-primary/[0.07] focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <span className="w-20 text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground">
                      {kindName[row.kind]}
                    </span>
                    <span className="flex-1 text-[13px]">{periodLabel(row.kind, row.start, row.end)}</span>
                    <span className="font-mono text-xs text-muted-foreground">{savedStamp(row.savedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          </Reveal>
        </section>
      </div>
    </div>
  );
}
