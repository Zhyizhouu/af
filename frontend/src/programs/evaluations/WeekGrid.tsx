import { useEffect, useState } from 'react';
import { loadDailyRange } from '../../data/dailyChecks';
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
}

async function load(start: string): Promise<Data> {
  const range = await loadDailyRange(start, addDaysToKey(start, 6));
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
  return { groups, exists, ticked };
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

  return (
    <div className="overflow-x-auto">
      <table className="habit-grid eval-grid">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Item</span>
            </th>
            {days.map((day) => (
              <th key={day} scope="col" className={day === today ? 'is-today' : undefined}>
                <abbr title={dayLabel(day, today)}>{'SMTWTFS'[dayFromKey(day).getUTCDay()]}</abbr>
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
              mark = (
                <span className="af-stamp" role="img" aria-label={`${item.label}, ${dayLabel(day, today)}: done`}>
                  AF
                </span>
              );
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
