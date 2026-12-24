import { useEffect, useState } from 'react';
import { cn } from 'cn';
import { DoneMark } from '../../../components/ui/done-mark';
import { dayStamp, formatDuration } from '../../../data/format';
import { entryEnd } from '../../../data/overlap';
import { entryColour } from '../../calendar/categories';
import { jakartaClock } from '../../habits/time';
import { useAgenda } from '../AgendaContext';
import { todaySheet } from './today';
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

  const { start: startOfDay, until: untilMs, today: todaysEntries, nextIndex, free } = todaySheet(entries, now);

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
              const isDone = entry.kind === 'event' && entry.finished;
              return (
                <tr key={entry.id} className={cn((isPast || isDone) && 'is-past', isNow && !isDone && 'is-now')}>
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
                    {isPast || isDone ? (
                      <DoneMark label={isDone ? 'Done' : 'Ended'} />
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
