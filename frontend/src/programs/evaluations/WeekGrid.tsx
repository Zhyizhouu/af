import { useEffect, useState } from 'react';
import { DoneMark } from '../../components/ui/done-mark';
import { loadDailyRange } from '../../data/dailyChecks';
import type { DayTypeRow } from '../../data/db';
import { loadDayData, typeIdAt } from '../../data/dayTypes';
import { toneColor } from '../../data/tones';
import { addDaysToKey, dayFromKey, dayLabel } from '../habits/time';
import '../dashboard/widgets/habitGrid.css';
import './evaluations.css';

interface Props {
  start: string;
  today: string;
  firstDay: string;
}

interface Item {
  id: string;
  label: string;
}
interface Group {
  id: string;
  title: string;
  items: Item[];
}
interface Data {
  groups: Group[];
  exists: Map<string, Set<string>>;
  ticked: Map<string, Set<string>>;
  marks: Map<string, DayTypeRow>;
}

async function load(start: string): Promise<Data> {
  const [range, { types, ranges }] = await Promise.all([loadDailyRange(start, addDaysToKey(start, 6)), loadDayData()]);
  const marks = new Map<string, DayTypeRow>();
  for (const { day } of range) {
    const type = types.find((t) => t.id === typeIdAt(ranges, day));
    if (type) marks.set(day, type);
  }
  const exists = new Map<string, Set<string>>();
  const ticked = new Map<string, Set<string>>();
  const groups: Group[] = [];
  for (const { day, version, check } of [...range].reverse()) {
    ticked.set(day, new Set(check?.ticked ?? []));
    const here = new Set<string>();
    for (const s of version?.sections ?? []) {
      let group = groups.find((g) => g.id === s.id);
      if (!group) groups.push((group = { id: s.id, title: s.title, items: [] }));
      for (const item of s.items) {
        here.add(item.id);
        if (!group.items.some((i) => i.id === item.id)) group.items.push({ id: item.id, label: item.label });
      }
    }
    exists.set(day, here);
  }
  return { groups, exists, ticked, marks };
}

export function WeekGrid({ start, today, firstDay }: Props) {
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let live = true;
    void load(start).then((next) => live && setData(next));
    return () => {
      live = false;
    };
  }, [start]);

  if (!data) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDaysToKey(start, i));

  const legend = [...new Set(days.flatMap((day) => data.marks.get(day) ?? []))];

  return (
    <div className="overflow-x-auto">
      {legend.length > 0 && (
        <ul aria-label="Day types this week" className="m-0 mb-2 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
          {legend.map((type) => (
            <li key={type.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: toneColor(type.toneIndex) }} />
              {type.name}
            </li>
          ))}
        </ul>
      )}
      <table className="habit-grid eval-grid">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Item</span>
            </th>
            {days.map((day) => (
              <th key={day} scope="col" className={day === today ? 'is-today' : undefined}>
                <abbr title={dayLabel(day, today)}>{'SMTWTFS'[dayFromKey(day).getUTCDay()]}</abbr>
                {data.marks.has(day) && (
                  <span
                    role="img"
                    aria-label={data.marks.get(day)!.name}
                    title={data.marks.get(day)!.name}
                    className="eval-grid__dot"
                    style={{ background: toneColor(data.marks.get(day)!.toneIndex) }}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.groups.map((group) => (
            <GroupRows key={group.id} group={group} days={days} today={today} firstDay={firstDay} data={data} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupRows({
  group,
  days,
  today,
  firstDay,
  data,
}: {
  group: Group;
  days: string[];
  today: string;
  firstDay: string;
  data: Data;
}) {
  return (
    <>
      <tr>
        <th scope="colgroup" colSpan={8}>
          {group.title}
        </th>
      </tr>
      {group.items.map((item) => (
        <tr key={item.id}>
          <th scope="row">
            <span className="habit-grid__name">{item.label}</span>
          </th>
          {days.map((day) => {
            const missable = day >= firstDay && day < today;
            const there = data.exists.get(day)?.has(item.id) ?? false;
            const done = data.ticked.get(day)?.has(item.id) ?? false;
            let mark = null;
            if (there && done) {
              mark = <DoneMark label={`${item.label}, ${dayLabel(day, today)}: done`} />;
            } else if (there && missable) mark = <span className="habit-grid__miss" aria-hidden="true" />;
            return (
              <td key={day} className={day === today ? 'is-today' : undefined}>
                {mark}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
