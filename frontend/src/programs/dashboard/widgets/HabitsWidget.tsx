import { useCallback, useEffect, useMemo, useState } from 'react';
import { Checkbox } from '../../../components/ui/checkbox';
import { useSession } from '../../../app/session';
import { listHabits, readDays, toggleHabit, todayKey } from '../../habits/store';
import { dayFromKey, dayKeysFrom, dayLabel, jakartaDayKey } from '../../habits/time';
import { toneColor } from '../../../data/tones';
import type { HabitDayRow, HabitRow } from '../../../data/db';
import './habitGrid.css';

export function HabitsWidget() {
  const { revision, requestSync } = useSession();
  const [habits, setHabits] = useState<HabitRow[]>([]);
  const [byDay, setByDay] = useState<Map<string, HabitDayRow>>(new Map());
  const today = todayKey();
  const days = useMemo(() => dayKeysFrom(today, 7).reverse(), [today]);

  const reload = useCallback(async () => {
    setHabits(await listHabits());
    setByDay(await readDays(days));
  }, [days]);

  useEffect(() => {
    void reload();
  }, [reload, revision]);

  const doneToday = habits.filter((habit) => byDay.get(today)?.completed.includes(habit.id)).length;

  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Habits this week</h2>
        <span className="text-xs text-muted-foreground">
          {doneToday}/{habits.length} today
        </span>
      </div>

      {habits.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No habits yet. Add one in Habits.</p>
      ) : (
        <>
          <table className="habit-grid">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Habit</span>
                </th>
                {days.map((day) => (
                  <th key={day} scope="col" className={day === today ? 'is-today' : undefined}>
                    <abbr title={dayLabel(day, today)}>{'SMTWTFS'[dayFromKey(day).getUTCDay()]}</abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {habits.map((habit) => {
                const born = jakartaDayKey(new Date(habit.createdAt));
                return (
                  <tr key={habit.id}>
                    <th scope="row">
                      <span className="dash__swatch" aria-hidden="true" style={{ background: toneColor(habit.toneIndex) }} />
                      <span className="habit-grid__name">{habit.name}</span>
                    </th>
                    {days.map((day) => {
                      const ticked = byDay.get(day)?.completed.includes(habit.id) ?? false;
                      const isToday = day === today;
                      let mark = null;
                      if (isToday) {
                        mark = (
                          <Checkbox
                            variant="tick"
                            checked={ticked}
                            onCheckedChange={() =>
                              void (async () => {
                                await toggleHabit(habit.id, today);
                                await reload();
                                requestSync();
                              })()
                            }
                            aria-label={habit.name}
                          />
                        );
                      } else if (day >= born) {
                        mark = ticked ? (
                          <span className="af-stamp" role="img" aria-label={`${habit.name}, ${dayLabel(day, today)}: done`}>
                            AF
                          </span>
                        ) : (
                          <span className="habit-grid__miss" role="img" aria-label={`${habit.name}, ${dayLabel(day, today)}: missed`} />
                        );
                      }
                      return (
                        <td key={day} className={isToday ? 'is-today' : undefined}>
                          {mark}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="habit-grid__key">AF done, dashed box missed, blank before the habit started.</p>
        </>
      )}
    </div>
  );
}
