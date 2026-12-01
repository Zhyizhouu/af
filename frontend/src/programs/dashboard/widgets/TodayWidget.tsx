import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { dayStamp, formatDuration } from '../../../data/format';
import { entryEnd } from '../../../data/overlap';
import { entryColour } from '../../calendar/categories';
import { jakartaClock } from '../../habits/time';
import { useAgenda } from '../AgendaContext';
import { startOfJakartaDay } from './statMath';
import { freeMinutesUntil } from './today';
import { useCategories } from './useCategories';

/** Named for what it holds, not for the day: "Up next" is also about today,
 *  and two headings reading TODAY on one dashboard is one heading too many. */
export function TodayWidget() {
  const entries = useAgenda();
  const categories = useCategories();

  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const startOfDay = startOfJakartaDay(now);
  const todaysEntries = entries
    .filter((entry) => entry.start.getTime() < startOfDay + 86_400_000 && entryEnd(entry) > startOfDay)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const nextIndex = todaysEntries.findIndex((entry) => !entry.allDay && entry.start > now);
  const untilMs = startOfDay + 21 * 3_600_000;
  const free = freeMinutesUntil(
    entries
      .filter((entry) => entryEnd(entry) > now.getTime() && entry.start.getTime() < untilMs)
      .map((entry) => ({ start: entry.start, end: new Date(entryEnd(entry)), allDay: entry.allDay })),
    now,
    new Date(untilMs),
  );

  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Today</h2>
        <span className="text-xs text-muted-foreground">
          {todaysEntries.length} · {dayStamp.format(now)}
        </span>
      </div>

      {now.getTime() < untilMs && (
        <p className="today-sheet__free">{formatDuration(free)} free until 21:00</p>
      )}

      {todaysEntries.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Nothing scheduled today.</p>
      ) : (
        <table className="today-sheet">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Activity</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {todaysEntries.map((entry, index) => {
              const isPast = entryEnd(entry) < now.getTime();
              const isNow = !entry.allDay && entry.start <= now && now.getTime() < entryEnd(entry);
              const isNext = index === nextIndex;
              return (
                <tr key={entry.id} className={cn(isPast && 'is-past', isNow && 'is-now')}>
                  <td className="today-sheet__time">{entry.allDay ? 'all day' : jakartaClock(Math.max(entry.start.getTime(), startOfDay))}</td>
                  <td>
                    <span
                      className="dash__swatch"
                      aria-hidden="true"
                      style={{ background: entryColour(entry, categories) }}
                    />
                    <span className="today-sheet__title">{entry.title}</span>
                    {entry.subtitle && <span className="today-sheet__sub">{entry.subtitle}</span>}
                  </td>
                  <td className="today-sheet__mark">
                    {isPast ? (
                      <span className="sr-only">Ended</span>
                    ) : isNow ? (
                      <span className="today-sheet__now">Now</span>
                    ) : isNext ? (
                      <span className="today-sheet__next">Next</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
