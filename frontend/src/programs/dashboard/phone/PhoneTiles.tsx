import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Grid2x2,
  ListChecks,
  ListTodo,
  QrCode,
  Activity,
  type LucideIcon,
} from 'lucide-react';
import { useSession } from '../../../app/session';
import { visiblePrograms } from '../../../app/programs';
import { clock, dayStamp, formatDuration } from '../../../data/format';
import { entryEnd } from '../../../data/overlap';
import { jakartaClock, jakartaDayKey, recentDayKeys } from '../../habits/time';
import { dayScore } from '../../../data/dailyChecks';
import { loadDayData, markOn } from '../../../data/dayTypes';
import { habitsDoneOn, listHabits, readDays } from '../../habits/store';
import { nearestSession } from '../../checklists/store';
import { listPages, listProperties } from '../../tasks/store';
import { statusPropertyOf, statusRole } from '../../tasks/roles';
import { listTodosInRange, orderForDisplay } from '../../todo/store';
import { useAgenda } from '../AgendaContext';
import { NextSlip } from '../upnext/NextSlip';
import { noteLine } from '../upnext/nextUp';
import { countByStatus, eventsToday, nextEvent } from '../widgets/statMath';
import { todaySheet } from '../widgets/today';
import { useNow } from '../upnext/useNow';
import './phoneTiles.css';

interface TileData {
  value: string;
  unit?: string;
  caption: string;
  dots?: boolean[];
  text?: boolean;
}

const blank: TileData = { value: '-', caption: '' };

function Tile({ slug, label, Icon, data }: { slug: string; label: string; Icon: LucideIcon; data: TileData }) {
  const full = `${data.value}${data.unit ? ` ${data.unit.replace('/', 'of')}` : ''}`;
  return (
    <Link
      to={`/${slug}`}
      className="ptile"
      aria-label={`${label}: ${full}${data.caption ? `, ${data.caption}` : ''}`}
    >
      <span className="ptile__top">
        <span className="ptile__label">{label}</span>
        <Icon size={18} aria-hidden />
      </span>
      {data.dots && (
        <span className="ptile__dots" aria-hidden>
          {data.dots.map((done, index) => (
            <i key={index} className={done ? 'is-done' : undefined} />
          ))}
        </span>
      )}
      <span className={data.text ? 'ptile__value ptile__value--text' : 'ptile__value'}>
        {data.value}
        {data.unit && <span className="ptile__unit"> {data.unit}</span>}
      </span>
      <span className="ptile__caption">{data.caption}</span>
    </Link>
  );
}

function useLoaded<T>(read: () => Promise<T>): T | null {
  const { revision } = useSession();
  const dayKey = jakartaDayKey(useNow());
  const [value, setValue] = useState<T | null>(null);
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => {
    let current = true;
    void reader.current()
      .then((next) => current && setValue(next))
      .catch((error: unknown) => console.error('Phone tile failed to load', error));
    return () => {
      current = false;
    };
  }, [revision, dayKey]);
  return value;
}

function HabitsTile() {
  const data = useLoaded(async (): Promise<TileData> => {
    const habits = await listHabits();
    const keys = recentDayKeys(7).reverse();
    const days = await readDays(keys);
    const live = new Set(habits.map((habit) => habit.id));
    const marks = keys.map((key) => (days.get(key)?.completed ?? []).filter((id) => live.has(id)).length);
    const done = habitsDoneOn(habits, days.get(keys[6] ?? ''));
    const left = habits.length - done;
    return {
      value: String(done),
      unit: `/ ${habits.length}`,
      dots: marks.map((count) => count > 0),
      caption: habits.length === 0 ? 'No habits yet' : left === 0 ? 'All done today' : `${left} left today`,
    };
  });
  return <Tile slug="habits" label="Habits" Icon={Activity} data={data ?? blank} />;
}

function CalendarTile() {
  const entries = useAgenda();
  const now = useNow();
  const next = nextEvent(entries, now);
  return (
    <Tile
      slug="calendar"
      label="Calendar"
      Icon={CalendarDays}
      data={{
        value: String(eventsToday(entries, now)),
        caption: next ? `Next ${clock.format(next.start)}, ${next.title}` : 'Nothing else today',
      }}
    />
  );
}

function TodoTile() {
  const data = useLoaded(async (): Promise<TileData> => {
    const day = jakartaDayKey();
    const open = orderForDisplay((await listTodosInRange(day, day)).filter((item) => !item.checked));
    return { value: String(open.length), caption: open[0]?.text ?? 'All clear' };
  });
  return <Tile slug="todo" label="To-Do" Icon={ListTodo} data={data ?? blank} />;
}

function TasksTile() {
  const data = useLoaded(async (): Promise<TileData> => {
    const [properties, pages] = await Promise.all([listProperties(), listPages()]);
    const status = statusPropertyOf(properties);
    const counts = countByStatus(pages, properties);
    const roleCount = (role: string) =>
      counts
        .filter((row) => statusRole(status ?? { options: [] }, status?.options.find((o) => o.id === row.id)) === role)
        .reduce((sum, row) => sum + row.count, 0);
    const done = roleCount('done');
    const labelOf = (role: string, fallback: string) =>
      status?.options.find((o) => statusRole(status, o) === role)?.label.toLowerCase() ?? fallback;
    const doing = roleCount('doing');
    const review = roleCount('review');
    const caption =
      doing + review > 0
        ? `${doing} ${labelOf('doing', 'in progress')}, ${review} ${labelOf('review', 'in check')}`
        : `${pages.length - done} open`;
    return { value: String(done), unit: `/ ${pages.length}`, caption };
  });
  return <Tile slug="tasks" label="Tasks" Icon={Grid2x2} data={data ?? blank} />;
}

function ChecklistsTile() {
  const data = useLoaded(async (): Promise<TileData> => {
    const nearest = await nearestSession(new Date(), { todayOnly: true });
    if (!nearest) return { value: '-', caption: 'No session today' };
    return { value: String(nearest.done), unit: `/ ${nearest.total}`, caption: 'Checklist items done' };
  });
  return <Tile slug="checklists" label="Checklists" Icon={ListChecks} data={data ?? blank} />;
}

function DailyTile() {
  const data = useLoaded(async (): Promise<TileData> => {
    const day = jakartaDayKey();
    const [score, { types, ranges }] = await Promise.all([dayScore(day), loadDayData()]);
    return { value: `${score.ticked}/${score.total}`, caption: markOn(ranges, types, day) ?? 'today' };
  });
  return <Tile slug="daily" label="Daily" Icon={ListChecks} data={data ?? blank} />;
}

const qr: TileData = { value: 'Make a code', caption: 'Link, text or Wi-Fi', text: true };

function TodayTile() {
  const entries = useAgenda();
  const now = useNow();
  const { start, until, today, nextIndex, free } = todaySheet(entries, now);
  const rows = today
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entryEnd(entry) >= now.getTime())
    .slice(0, 3);

  return (
    <section className="ptile ptile--wide" aria-label="Today">
      <h2 className="ptoday__head">
        <span>Today</span>
        <span className="ptoday__free">
          {now.getTime() < until ? `${formatDuration(free)} free until 21:00` : dayStamp.format(now)}
        </span>
      </h2>
      {rows.length === 0 && <p className="ptoday__empty">Nothing scheduled today.</p>}
      {rows.map(({ entry, index }) => {
        const live = !entry.allDay && entry.start <= now && now.getTime() < entryEnd(entry);
        const note = noteLine(entry);
        return (
          <div className="ptoday__row" key={entry.id}>
            <span className="ptoday__time">
              {entry.allDay ? 'all day' : jakartaClock(Math.max(entry.start.getTime(), start))}
            </span>
            <span className="ptoday__main">
              <span className="ptoday__title">{entry.title}</span>
              {note && <span className="ptoday__note">{note}</span>}
            </span>
            {live ? (
              <span className="ptoday__mark ptoday__mark--now">Now</span>
            ) : index === nextIndex ? (
              <span className="ptoday__mark">Next</span>
            ) : (
              <span />
            )}
          </div>
        );
      })}
    </section>
  );
}

export function PhoneTiles(): ReactNode {
  const { admin, settings } = useSession();
  const shown = new Set(visiblePrograms(admin, settings.hiddenPrograms).map((program) => program.slug));
  return (
    <div className="ptiles">
      <NextSlip variant="strip" />
      <div className="ptiles__grid">
        {shown.has('habits') && <HabitsTile />}
        {shown.has('calendar') && <CalendarTile />}
        {shown.has('todo') && <TodoTile />}
        {shown.has('tasks') && <TasksTile />}
        {shown.has('checklists') && <ChecklistsTile />}
        {shown.has('daily') && <DailyTile />}
        {shown.has('qr') && <Tile slug="qr" label="QR" Icon={QrCode} data={qr} />}
        <TodayTile />
      </div>
    </div>
  );
}
