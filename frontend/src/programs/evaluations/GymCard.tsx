import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { DoneMark } from '../../components/ui/done-mark';
import type { EvaluationRow, GymRecap } from '../../data/db';
import { formatDuration } from '../../data/format';
import { gymRecap } from '../../data/gymRecap';
import { dayFromKey, weekdayShort } from '../habits/time';

const stateName = { done: 'done', missed: 'missed', planned: 'planned', rest: 'rest' } as const;

export function GymCard({
  start,
  end,
  today,
  saved,
  reloadKey,
}: {
  start: string;
  end: string;
  today: string;
  saved: EvaluationRow | undefined;
  reloadKey: number;
}) {
  const [live, setLive] = useState<GymRecap>();

  useEffect(() => {
    let cancelled = false;
    void gymRecap(start, end, today).then((next) => !cancelled && setLive(next));
    return () => {
      cancelled = true;
    };
  }, [start, end, today, reloadKey]);

  const recap = saved ? saved.gym : live;
  if (!recap || recap.planned + recap.extra === 0) return null;

  return (
    <section className="rounded-md border border-border bg-card p-5">
      <h2 className="mb-3.5 text-[15px] font-semibold">Gym</h2>
      <p className="text-[13px]">
        {recap.plannedDone} of {recap.planned} planned done
        {recap.extra > 0 && `, ${recap.extra} unplanned`}
      </p>
      <p className="text-xs text-muted-foreground">
        {formatDuration(recap.minutes)}, {recap.sets} {recap.sets === 1 ? 'set' : 'sets'}
      </p>
      {recap.days && (
        <ul className="m-0 mt-3 grid list-none grid-cols-7 gap-1 p-0">
          {recap.days.map(({ day, state }) => {
            const name = weekdayShort[dayFromKey(day).getUTCDay()]!;
            return (
              <li key={day} className="flex min-w-0 flex-col items-center gap-1">
                <span aria-hidden className="text-[11px] text-muted-foreground">
                  {name.slice(0, 2)}
                </span>
                <span
                  className={cn(
                    'grid h-8 w-full place-items-center rounded-[4px] border border-border text-xs text-muted-foreground',
                    state === 'missed' && 'border-dashed border-foreground/60',
                    state === 'rest' && 'border-transparent',
                  )}
                >
                  {state === 'done' ? (
                    <DoneMark label={`${name} done`} />
                  ) : (
                    <>
                      <span aria-hidden>{state === 'planned' ? '○' : state === 'missed' ? '×' : '·'}</span>
                      <span className="sr-only">{`${name} ${stateName[state]}`}</span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {recap.bests.length > 0 && (
        <div className="mt-3">
          <h3 className="text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase">New bests</h3>
          <ul className="m-0 mt-1 list-none p-0 text-[13px]">
            {recap.bests.map((best) => (
              <li key={best.name} className="[overflow-wrap:anywhere]">
                {best.name}: {best.kg} kg
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
