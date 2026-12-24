import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Plus } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { cn } from 'cn';
import { Button } from '../../components/ui/button';
import { DoneMark } from '../../components/ui/done-mark';
import { EMPTY_WORKOUT, listRoutines, todoIdOf, workoutForEvent } from '../../data/gym';
import { DateToolbar } from '../../components/DateToolbar';
import { useSession } from '../../app/session';
import { readAgenda, type AgendaEntry } from '../../data/agenda';
import { db, type DayRangeRow, type DayTypeRow } from '../../data/db';
import { loadDayData, typeIdAt } from '../../data/dayTypes';
import { useJakartaToday } from '../daily/DailyList';
import { DayRangeDialog } from './DayRangeDialog';
import { clock, dayStamp } from '../../data/format';
import { entryEnd, findOverlaps, todoInstant } from '../../data/overlap';
import { hexToRgba, toneColor, toneText } from '../../data/tones';
import { useIsMobile } from '../../hooks/use-mobile';
import { dayFromKey, keyFromDay, weekdayShortMonFirst } from '../habits/time';
import { listTodosInRange, toggleTodo, withSteps, type TodoWithStep } from '../todo/store';
import {
  builtInCategories,
  entryColour,
  listCategories,
  type EventCategory,
} from './categories';
import {
  addDays,
  dayKey,
  deleteEvent,
  isSameDay,
  isTimeGrid,
  newEventStart,
  packWeighted,
  saveEvent,
  stepAnchor,
  viewLabels,
  visibleRange,
  type CalendarView,
  type Lane,
} from './store';
import { ATTR } from '../../app/transition/attrs';
import { EventEditor } from './EventEditor';
import { EventDetails } from './EventDetails';
import { listPages } from '../tasks/store';
import { SessionBlockTrack } from '../tasks/SessionSteps';
import { dropTimes } from './drag';
import {
  DockPanel,
  DockPill,
  TickBox,
  TodoBlock,
  TodoStep,
  TodoText,
  dashed,
  todoMinHeight,
  type Dock,
} from './TodoBits';
import './calendar.css';

/**
 * reAFresh · Calendar — own events plus proctor sessions, at five zoom levels.
 *
 * The calendar owns its events rather than being a view over Checklists, but it
 * shows sessions too: what somebody wants from a calendar is everything they
 * are committed to, not everything one program happens to store.
 */
export function CalendarScreen({ paneWidth = 'full' }: { paneWidth?: 'full' | 'split' }) {
  const { revision, requestSync, admin } = useSession();
  const today = useJakartaToday();
  const [dayData, setDayData] = useState<{ types: DayTypeRow[]; ranges: DayRangeRow[] }>({ types: [], ranges: [] });
  const [dayTick, setDayTick] = useState(0);
  const [settingDays, setSettingDays] = useState(false);
  const phone = useIsMobile();
  const narrow = phone || paneWidth === 'split';

  const routeState = useLocation().state as { view?: CalendarView; newSession?: { taskId: string } } | null;
  const incoming = routeState?.view;
  const newSession = routeState?.newSession;
  const [view, setView] = useState<CalendarView>(() => {
    if (!incoming || !Object.hasOwn(viewLabels, incoming)) return 'month';
    // Phones and split panes have no year view; a split pane has no week view
    // either. The nearest view keeps the lift working.
    if (narrow && incoming === 'year') return 'month';
    return paneWidth === 'split' && incoming === 'week' ? 'threeDay' : incoming;
  });
  const [anchor, setAnchor] = useState(() => dayKey(new Date()));
  const [entries, setEntries] = useState<AgendaEntry[]>([]);
  const [todos, setTodos] = useState<TodoWithStep[]>([]);
  const [categories, setCategories] = useState<EventCategory[]>([...builtInCategories]);
  const [selected, setSelected] = useState<Date>(() => dayKey(new Date()));
  const [editing, setEditing] = useState<{
    id?: string;
    start: Date;
    taskId?: string | null;
    sectionIds?: string[];
    workout?: string | null;
    workoutLocked?: boolean;
  } | null>(null);
  const [routines, setRoutines] = useState<{ id: string; name: string }[]>([]);
  const [tasks, setTasks] = useState<{ id: string; title: string }[]>([]);
  const sessionHandled = useRef(false);
  const [viewing, setViewing] = useState<AgendaEntry | null>(null);

  const range = useMemo(() => visibleRange(view, anchor), [view, anchor]);

  const rangeFrom = localDayKey(range.start);
  const rangeTo = localDayKey(range.end);
  const selectedKey = localDayKey(selected);
  const selectedOutside = selectedKey < rangeFrom || selectedKey > rangeTo;
  const extraKey = selectedOutside ? selectedKey : '';
  const [agendaTick, setAgendaTick] = useState(0);
  const [agendaLoaded, setAgendaLoaded] = useState(false);
  const [todosLoaded, setTodosLoaded] = useState(false);
  const [todoTick, setTodoTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [nextEntries, nextCategories, pages, nextRoutines] = await Promise.all([
        readAgenda(),
        listCategories(),
        listPages(),
        listRoutines(),
      ]);
      if (cancelled) return;
      setTasks(pages.map((page) => ({ id: page.id, title: page.title })));
      setRoutines(nextRoutines.map(({ id, name }) => ({ id, name })));
      setEntries(nextEntries);
      setCategories(nextCategories);
      setAgendaLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [revision, agendaTick]);

  // To-dos load for the visible range plus the selected day, which the month
  // agenda lists even after the anchor has moved to another month. The effect
  // depends on the selected day only while it is outside the range (`extraKey`),
  // so picking another day inside it does not reload. The year view draws no
  // to-dos and skips the load. A tick reloads only these, not the agenda.
  useEffect(() => {
    if (view === 'year') return;
    let cancelled = false;
    setTodosLoaded(false);
    void (async () => {
      const rows = await listTodosInRange(rangeFrom, rangeTo);
      if (extraKey) rows.push(...(await listTodosInRange(extraKey, extraKey)));
      const withStep = await withSteps(rows);
      if (cancelled) return;
      setTodos(withStep);
      setTodosLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [view, rangeFrom, rangeTo, extraKey, revision, todoTick]);

  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    void loadDayData().then((next) => !cancelled && setDayData(next));
    return () => {
      cancelled = true;
    };
  }, [admin, revision, dayTick]);

  useEffect(() => {
    if (!newSession || sessionHandled.current || !agendaLoaded) return;
    sessionHandled.current = true;
    const length = 30 * 60_000;
    let at = Math.ceil(Date.now() / length) * length;
    const busy = (t: number) =>
      entries.some((entry) => !entry.allDay && entry.start.getTime() < t + length && entry.end.getTime() > t);
    const endOfDay = new Date().setHours(23, 59, 59, 999);
    while (busy(at) && at + length <= endOfDay) at += length;
    setEditing({ start: new Date(at), taskId: newSession.taskId });
  }, [newSession, agendaLoaded, entries]);

  const visible = useMemo(
    () =>
      entries.filter(
        (entry) => entry.end >= range.start && entry.start <= addDays(range.end, 1),
      ),
    [entries, range],
  );
  const shownTodos = useMemo(() => {
    const linked = new Set(entries.flatMap((entry) => (entry.workoutId ? [todoIdOf(entry.workoutId)] : [])));
    return todos.filter((item) => !linked.has(item.todo.id));
  }, [entries, todos]);
  const history = useMemo(() => entries.filter((entry) => entry.kind === 'event'), [entries]);

  const commit = useCallback(
    async (action: () => Promise<unknown>) => {
      await action();
      setAgendaTick((n) => n + 1);
      setTodoTick((n) => n + 1);
      requestSync();
      setEditing(null);
      setViewing(null);
    },
    [requestSync],
  );

  const tick = useCallback(
    async (id: string) => {
      await toggleTodo(id);
      setTodoTick((n) => n + 1);
      requestSync();
    },
    [requestSync],
  );

  // A split pane has no room for the time grids' hour axis plus a week of
  // columns, so it opens on the reading-width views and keeps the rest
  // reachable rather than pretending they will fit.
  const views: CalendarView[] =
    paneWidth === 'split'
      ? ['month', 'threeDay', 'day']
      : phone
      ? ['month', 'week', 'threeDay', 'day']
      : ['year', 'month', 'week', 'threeDay', 'day'];

  return (
    <div {...{ [ATTR.view]: view }} className="page page--tall cal px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      <div {...{ [ATTR.toolbar]: '' }}>
        <DateToolbar
          compact={phone}
          label={phone ? phoneRangeLabel(view, anchor) : rangeLabel(view, anchor)}
          onPrev={() => setAnchor(stepAnchor(view, anchor, -1))}
          onNext={() => setAnchor(stepAnchor(view, anchor, 1))}
          onToday={() => {
            const today = dayKey(new Date());
            setAnchor(today);
            setSelected(today);
          }}
          views={views.map((option) => ({
            id: option,
            label: narrow ? viewLabels[option].short : viewLabels[option].label,
            title: narrow ? viewLabels[option].label : undefined,
          }))}
          view={view}
          onView={setView}
          trailing={
            <Button
              className={phone ? 'dt-ctl dt-square' : 'dt-ctl'}
              aria-label={phone ? 'New event' : undefined}
              onClick={() => setEditing({ start: newEventStart(selected, new Date()) })}
            >
              <Plus size={phone ? 18 : 16} aria-hidden />
              {!phone && 'New event'}
            </Button>
          }
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto">
        {view === 'year' && (
          <YearView
            anchor={anchor}
            entries={entries}
            onPick={(day) => {
              setAnchor(day);
              setSelected(day);
              setView('month');
            }}
          />
        )}

        {view === 'month' && (
          <MonthView
            anchor={anchor}
            selected={selected}
            entries={visible}
            categories={categories}
            onPick={setSelected}
            dayData={admin ? dayData : undefined}
            narrow={narrow}
            onSetDays={admin ? () => setSettingDays(true) : undefined}
          />
        )}

        {isTimeGrid(view) && (
          <TimeGrid
            range={range}
            entries={visible}
            categories={categories}
            todos={shownTodos}
            dataReady={agendaLoaded && todosLoaded}
            narrow={narrow}
            onTick={(id) => void tick(id)}
            onSlot={(start) => setEditing({ start })}
            onOpen={setViewing}
            onMove={(entry, start, end) =>
              void commit(() =>
                saveEvent({
                  id: entry.id,
                  title: entry.title,
                  start,
                  end,
                  notes: entry.subtitle,
                  allDay: false,
                  category: entry.category,
                  reminderMinutes: entry.reminderMinutes,
                }),
              )
            }
          />
        )}

        {view === 'month' && (
          <DayAgenda
            day={selected}
            entries={entries}
            todos={shownTodos}
            categories={categories}
            touch={narrow}
            onTick={(id) => void tick(id)}
            onEdit={setViewing}
          />
        )}
      </div>

      {settingDays && admin && (
        <DayRangeDialog
          initialStart={selectedKey}
          today={today}
          types={dayData.types}
          ranges={dayData.ranges}
          onChanged={() => {
            setDayTick((n) => n + 1);
            requestSync();
          }}
          onClose={() => setSettingDays(false)}
        />
      )}

      {viewing && !editing && (
        <EventDetails
          entry={viewing}
          categories={categories}
          onClose={() => setViewing(null)}
          onEdit={() => {
            const target = viewing;
            setViewing(null);
            void Promise.all([db().calendarEvents.get(target.id), workoutForEvent(target.id)])
              .then(([row, workout]) =>
                setEditing({
                  workout: workout ? (workout.routineId ?? EMPTY_WORKOUT) : null,
                  workoutLocked: !!workout && (workout.startedAt !== null || workout.doneAt !== null),
                  id: target.id,
                  start: target.start,
                  taskId: row?.taskId ?? null,
                  sectionIds: row?.sectionIds ?? [],
                }),
              );
          }}
          onDelete={() => void commit(() => deleteEvent(viewing.id))}
        />
      )}

      {editing && (
        <EventEditor
          categories={categories}
          initial={
            editing.id
              ? entries.find((entry) => entry.id === editing.id) ?? null
              : null
          }
          start={editing.start}
          tasks={tasks}
          initialTask={editing.taskId ?? null}
          initialSectionIds={editing.sectionIds ?? []}
          routines={routines}
          initialWorkout={editing.workout ?? null}
          workoutLocked={editing.workoutLocked}
          onCancel={() => setEditing(null)}
          history={history}
          onSave={(input) => commit(() => saveEvent({ ...input, id: editing.id }))}
          onDelete={editing.id ? () => void commit(() => deleteEvent(editing.id!)) : undefined}
        />
      )}
    </div>
  );
}

const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

function rangeLabel(view: CalendarView, anchor: Date): string {
  if (view === 'year') return String(anchor.getFullYear());
  if (view === 'month') return monthFormat.format(anchor);
  const { start, end } = visibleRange(view, anchor);
  return view === 'day' ? dayStamp.format(start) : `${dayStamp.format(start)} – ${dayStamp.format(end)}`;
}

const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** Fits the one-row phone toolbar: "Dec 2026", "Thu 10 Dec", "7-13 Dec", "30 Nov-2 Dec". */
function phoneRangeLabel(view: CalendarView, anchor: Date): string {
  if (view === 'month' || view === 'year') return shortMonth.format(anchor);
  const { start, end } = visibleRange(view, anchor);
  if (view === 'day') return dayStamp.format(start);
  const head = start.getMonth() === end.getMonth() ? String(start.getDate()) : dayMonth.format(start);
  return `${head}\u2013${dayMonth.format(end)}`;
}

const withHour = (day: Date, hour: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour);

const localDayKey = (day: Date): string =>
  keyFromDay(new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())));

const todoDay = (todo: TodoWithStep['todo']): Date => {
  const day = dayFromKey(todo.day);
  return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
};

const todoStart = (item: TodoWithStep): Date => todoInstant(item.todo.day, item.todo.time!);


/** Twelve mini-months, each marked where something is scheduled. */
function YearView({
  anchor,
  entries,
  onPick,
}: {
  anchor: Date;
  entries: AgendaEntry[];
  onPick: (day: Date) => void;
}) {
  const busy = useMemo(() => {
    const days = new Set<string>();
    for (const entry of entries) {
      if (entry.start.getFullYear() !== anchor.getFullYear()) continue;
      days.add(dayKey(entry.start).toDateString());
    }
    return days;
  }, [entries, anchor]);

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
      {Array.from({ length: 12 }, (_, month) => (
        <div key={month} className="surface-3d rounded-2xl p-5">
          <span className="mb-3 block text-[12px] text-muted-foreground">
            {new Date(anchor.getFullYear(), month, 1).toLocaleString(undefined, { month: 'short' })}
          </span>
          <div className="grid grid-cols-7 gap-0.5">
            {monthCells(anchor.getFullYear(), month).map((cell, index) =>
              cell ? (
                <button
                  key={index}
                  type="button"
                  className={cn(
                    'rounded-sm py-0.5 text-center text-[10px] text-muted-foreground',
                    busy.has(cell.toDateString()) && 'bg-white/10 text-foreground',
                  )}
                  onClick={() => onPick(cell)}
                >
                  {cell.getDate()}
                </button>
              ) : (
                <span key={index} />
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Cells for one month grid, Monday first, with leading blanks. */
function monthCells(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, i) => new Date(year, month, i + 1)),
  ];
}

const maxDots = 4;

function MonthView({
  anchor,
  selected,
  entries,
  categories,
  onPick,
  dayData,
  narrow,
  onSetDays,
}: {
  anchor: Date;
  selected: Date;
  entries: AgendaEntry[];
  categories: EventCategory[];
  onPick: (day: Date) => void;
  dayData?: { types: DayTypeRow[]; ranges: DayRangeRow[] };
  narrow: boolean;
  onSetDays?: () => void;
}) {
  const today = new Date();
  const cells = monthCells(anchor.getFullYear(), anchor.getMonth());
  const typeOn = (cell: Date) => {
    if (!dayData) return undefined;
    const typeId = typeIdAt(dayData.ranges, localDayKey(cell));
    return dayData.types.find((t) => t.id === typeId);
  };
  const legend = narrow ? [...new Set(cells.flatMap((cell) => (cell && typeOn(cell)) || []))] : [];

  return (
    <div className="surface-3d shrink-0 rounded-2xl p-5">
      {onSetDays && (
        <div className="mb-2 flex items-center gap-2">
          <ul aria-label="Day types this month" className="m-0 flex min-w-0 flex-1 list-none flex-wrap gap-x-3 gap-y-1 p-0">
            {legend.map((type) => (
              <li key={type.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: toneColor(type.toneIndex) }} />
                {type.name}
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-8" onClick={onSetDays}>
            Set days
          </Button>
        </div>
      )}
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdayShortMonFirst.map((name) => (
          <span key={name} className="text-[11px] tracking-wide text-muted-foreground uppercase">
            {name}
          </span>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1">
        {cells.map((cell, index) => {
          if (!cell) return <span key={index} className="min-h-[62px]" />;
          const onDay = entries.filter((entry) => isSameDay(entry.start, cell));
          const type = typeOn(cell);
          const color = type && toneColor(type.toneIndex);
          return (
            <button
              key={index}
              type="button"
              aria-label={type && `${dayStamp.format(cell)}, ${type.name}`}
              style={color ? { background: `color-mix(in srgb, ${color} 16%, transparent)` } : undefined}
              className={cn(
                'flex min-h-[62px] min-w-0 flex-col items-start gap-1 rounded-[10px] border border-white/[0.06] bg-white/[0.02] p-1.5',
                isSameDay(cell, today) && 'border-white/25',
                isSameDay(cell, selected) && 'glow-active border-white/[0.08]',
              )}
              onClick={() => onPick(cell)}
            >
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full text-[11.5px]',
                  isSameDay(cell, today) &&
                    'bg-white text-black shadow-[0_0_18px_rgba(255,255,255,0.55)]',
                )}
              >
                {cell.getDate()}
              </span>
              {type && !narrow && (
                <span className="block w-full truncate text-left text-[9.5px] leading-tight" style={{ color: toneText(color!) }}>
                  {type.name}
                </span>
              )}
              <span className="flex flex-wrap gap-[3px]">
                {onDay.slice(0, maxDots).map((entry) => (
                  <span
                    key={entry.id}
                    className="size-1.5 rounded-full"
                    style={{ background: entryColour(entry, categories) }}
                  />
                ))}
                {/* Four dots and silence read as "four things"; a busy day
                    has to say it is busier than the cell can draw. */}
                {onDay.length > maxDots && (
                  <span className="text-[9.5px] leading-[6px] text-muted-foreground">
                    +{onDay.length - maxDots}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DayAgenda({
  day,
  entries,
  todos,
  categories,
  touch,
  onTick,
  onEdit,
}: {
  day: Date;
  entries: AgendaEntry[];
  todos: TodoWithStep[];
  categories: EventCategory[];
  touch: boolean;
  onTick: (id: string) => void;
  onEdit: (entry: AgendaEntry) => void;
}) {
  const dayEntries = entries
    .filter((entry) => isSameDay(entry.start, day))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const dayTodos = todos
    .filter((item) => isSameDay(todoDay(item.todo), day))
    .sort((a, b) => Number(!a.todo.time) - Number(!b.todo.time) || (a.todo.time ?? '').localeCompare(b.todo.time ?? ''));

  return (
    <div className="surface-3d shrink-0 rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="text-[15px] font-semibold">{dayStamp.format(day)}</span>
        <span className="text-[12px] text-muted-foreground">{dayEntries.length + dayTodos.length} entries
          {dayTodos.length > 0 && ` · ${dayTodos.length} to-do${dayTodos.length === 1 ? '' : 's'}`}
        </span>
      </div>
      {dayEntries.length === 0 && dayTodos.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Nothing on this day.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5">
          {dayEntries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="inset-field flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left"
                onClick={() => onEdit(entry)}
              >
                <span
                  className="w-[3px] self-stretch rounded-full"
                  style={{ background: entryColour(entry, categories) }}
                />
                <span className="w-[7ch] shrink-0 text-[11.5px] text-muted-foreground">
                  {entry.allDay ? 'all day' : clock.format(entry.start)}
                </span>
                <span className={cn('min-w-0 flex-1 truncate text-sm', entry.kind === 'event' && entry.finished && 'is-done-text')}>
                  {entry.title}
                </span>
                {entry.kind === 'event' && entry.finished && <DoneMark label="Done" />}
                {entry.kind !== 'event' && (
                  <span className="text-[11px] text-muted-foreground uppercase">{entry.kind}</span>
                )}
              </button>
            </li>
          ))}
          {dayTodos.map((item) => (
            <li
              key={item.todo.id}
              className={cn(
                'inset-field flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2',
                touch && 'min-h-11',
              )}
            >
              <TickBox item={item} onTick={onTick} touch={touch} className="size-[18px] rounded-[5px]" />
              <span className="w-[7ch] shrink-0 text-[11.5px] text-muted-foreground">
                {item.todo.time ?? 'any time'}
              </span>
              <TodoText item={item} className="flex-1 text-sm" />
              <TodoStep item={item} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const hours = Array.from({ length: 24 }, (_, hour) => hour);
const hourHeight = 44;
const maxChips = 3;
const dockInset = 1;
const pillHeight = 24;
const todoSpanMs = (todoMinHeight / hourHeight) * 60 * 60_000;

interface GridItem {
  id: string;
  start: number;
  end: number;
  entry: AgendaEntry | null;
  todo: TodoWithStep | null;
}

interface DayLayout {
  day: Date;
  lanes: Lane<GridItem>[];
  docks: Dock[];
  allDayEntries: AgendaEntry[];
  untimed: TodoWithStep[];
}

const minutesOf = (date: Date): number => date.getHours() * 60 + date.getMinutes();

/**
 * Lays one day out. Wide, timed to-dos get their own lanes, packed by the
 * height they are drawn at. Narrow, a to-do running during an event is docked
 * on it. `compact` (a narrow week, too thin for any block) docks every other
 * timed to-do too, one pill per hour.
 */
function layoutDay(
  day: Date,
  entries: AgendaEntry[],
  todos: TodoWithStep[],
  narrow: boolean,
  compact: boolean,
): DayLayout {
  const timedEntries = entries.filter((entry) => !entry.allDay && isSameDay(entry.start, day));
  const forDay = todos.filter((item) => isSameDay(todoDay(item.todo), day));
  const timedTodos = forDay.filter((item) => item.todo.time);

  const hits = narrow
    ? findOverlaps(
        timedTodos.map((item) => item.todo),
        timedEntries,
      )
    : new Map<string, AgendaEntry[]>();
  const free = timedTodos.filter((item) => !hits.has(item.todo.id));

  const items: GridItem[] = [
    ...timedEntries.map((entry) => ({
      id: `entry:${entry.id}`,
      start: entry.start.getTime(),
      end: entryEnd(entry),
      entry,
      todo: null,
    })),
    ...(compact ? [] : free).map((item) => ({
      id: `todo:${item.todo.id}`,
      start: todoStart(item).getTime(),
      end: todoStart(item).getTime() + todoSpanMs,
      entry: null,
      todo: item,
    })),
  ];
  const lanes = packWeighted(
    items,
    (item) => item.start,
    (item) => item.end,
    (item) => item.todo !== null,
  );

  const docked = new Map<string, Dock>();
  const dockOn = (id: string, make: () => Omit<Dock, 'id' | 'todos' | 'around'>, item: TodoWithStep) => {
    const dock = docked.get(id) ?? { id, todos: [], around: [], ...make() };
    dock.todos.push(item);
    docked.set(id, dock);
  };
  // A free to-do joins an event dock in its hour, or one sitting less than a
  // pill above its hour's top, rather than drawing an overlapping hour pill.
  const eventDockIn = (hour: number) => {
    const hourTop = hour * hourHeight + dockInset;
    return [...docked.values()].find(
      (dock) => dock.kind === 'event' && (dock.hour === hour || (dock.top < hourTop && hourTop - dock.top < pillHeight)),
    );
  };
  const eventHits = timedTodos.filter((item) => hits.has(item.todo.id));
  for (const item of [...eventHits, ...free]) {
    const first = hits.get(item.todo.id)?.[0];
    if (first) {
      const lane = lanes.find((candidate) => candidate.entry.entry?.id === first.id);
      if (lane) {
        dockOn(
          first.id,
          () => ({
            kind: 'event',
            hour: first.start.getHours(),
            when: `during ${first.title}`,
            top: (minutesOf(first.start) / 60) * hourHeight + dockInset,
            edge: lane.left + lane.width,
          }),
          item,
        );
      }
    } else if (compact) {
      const hour = todoStart(item).getHours();
      const label = `${String(hour).padStart(2, '0')}:00`;
      const eventDock = eventDockIn(hour);
      if (eventDock) {
        eventDock.todos.push(item);
        eventDock.around.push(item);
        continue;
      }
      dockOn(
        `${day.toISOString()}:${hour}`,
        () => ({ kind: 'hour', hour, when: `around ${label}`, top: hour * hourHeight + dockInset, edge: 100 }),
        item,
      );
    }
  }

  return {
    day,
    lanes,
    docks: [...docked.values()],
    allDayEntries: entries.filter((entry) => entry.allDay && isSameDay(entry.start, day)),
    untimed: forDay.filter((item) => !item.todo.time),
  };
}

function TimeGrid({
  range,
  entries,
  categories,
  todos,
  dataReady,
  narrow,
  onTick,
  onSlot,
  onOpen,
  onMove,
}: {
  range: { start: Date; end: Date };
  entries: AgendaEntry[];
  categories: EventCategory[];
  todos: TodoWithStep[];
  dataReady: boolean;
  narrow: boolean;
  onTick: (id: string) => void;
  onSlot: (start: Date) => void;
  onOpen: (entry: AgendaEntry) => void;
  onMove: (entry: AgendaEntry, start: Date, end: Date) => void;
}) {
  const days = useMemo(() => {
    const list: Date[] = [];
    for (let day = range.start; day <= range.end; day = addDays(day, 1)) list.push(day);
    return list;
  }, [range]);

  const compact = narrow && days.length > 3;
  const layouts = useMemo(
    () => days.map((day) => layoutDay(day, entries, todos, narrow, compact)),
    [days, entries, todos, narrow, compact],
  );
  const hasStrip = layouts.some((layout) => layout.allDayEntries.length + layout.untimed.length > 0);
  const [openDock, setOpenDock] = useState<string | null>(null);
  const panelId = useId();
  const opened = layouts.flatMap((layout) => layout.docks).find((dock) => dock.id === openDock);

  const now = new Date();
  const scroller = useRef<HTMLDivElement>(null);

  // The grid always starts at midnight, so a day whose first entry is at
  // 08:00 opened on eight empty hours and put every event below the fold.
  // Open at the earliest timed entry instead — or the current hour when the
  // range holds today and nothing is scheduled, 08:00 otherwise.
  const firstHour = useMemo(() => {
    const starts = [
      ...entries.filter((entry) => !entry.allDay).map((entry) => entry.start.getHours()),
      ...todos.filter((item) => item.todo.time).map((item) => todoStart(item).getHours()),
    ];
    if (starts.length > 0) return Math.min(...starts);
    const current = new Date();
    const holdsToday = current >= range.start && current < addDays(range.end, 1);
    return holdsToday ? current.getHours() : 8;
  }, [entries, todos, range]);

  const scrollKey = `${localDayKey(range.start)}|${localDayKey(range.end)}|${firstHour}`;
  const [scrolledKey, setScrolledKey] = useState('');

  useEffect(() => {
    scroller.current?.scrollTo({ top: Math.max(0, firstHour - 1) * hourHeight });
    setScrolledKey(scrollKey);
  }, [range, firstHour, scrollKey]);

  const columns = `48px repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="surface-3d flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-2xl">
      <div className="grid border-b border-white/[0.07]" style={{ gridTemplateColumns: columns }}>
        <span />
        {days.map((day) => {
          const isToday = isSameDay(day, now);
          return (
            <div
              key={day.toISOString()}
              className="flex flex-col items-center justify-center gap-0.5 border-l border-white/[0.06] py-2.5"
            >
              <span
                className={cn(
                  'text-[11px] tracking-wide uppercase',
                  isToday ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {weekdayShort.format(day)}
              </span>
              <span
                className={cn(
                  'flex items-center justify-center text-[16px] font-medium',
                  isToday && 'size-8 rounded-full bg-white text-black shadow-[0_0_18px_rgba(255,255,255,0.55)]',
                )}
              >
                {day.getDate()}
              </span>
            </div>
          );
        })}
      </div>

      {hasStrip && (
        <div
          role="group"
          className="grid border-b border-white/[0.07]"
          style={{ gridTemplateColumns: columns }}
          aria-label="All day"
        >
          <span className="pt-2 pr-2.5 text-right text-[10px] text-muted-foreground">all day</span>
          {layouts.map((layout) => (
            <AllDayCell
              key={layout.day.toISOString()}
              layout={layout}
              categories={categories}
              touch={narrow}
              dense={compact}
              onTick={onTick}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}

      <div
        ref={scroller}
        {...{
          [ATTR.grid]: '',
          [ATTR.ready]: dataReady && scrolledKey === scrollKey ? '' : undefined,
        }}
        className="grid min-h-0 flex-1 gap-0 overflow-y-auto"
        style={{ gridTemplateColumns: columns }}
      >
        <div {...{ [ATTR.gutter]: '' }} className="flex flex-col">
          {hours.map((hour) => (
            <span
              key={hour}
              style={{ height: hourHeight }}
              className="pr-2.5 pt-1 text-right font-mono text-[10px] tabular-nums text-muted-foreground"
            >
              {String(hour).padStart(2, '0')}
            </span>
          ))}
        </div>

        {layouts.map(({ day, lanes, docks }) => (
          <div
            key={day.toISOString()}
            /* data-cal-col holds the device-local day key; find today's column through data-cal-today, not a Jakarta key. */
            {...{
              [ATTR.col]: localDayKey(day),
              [ATTR.today]: isSameDay(day, now) ? '' : undefined,
            }}
            className="relative border-l border-white/[0.06]"
            style={{
              height: hourHeight * 24,
              backgroundImage: `repeating-linear-gradient(to bottom, rgba(255,255,255,0.06) 0, rgba(255,255,255,0.06) 1px, transparent 1px, transparent ${hourHeight}px)`,
            }}
          >
            {hours.map((hour) => (
              <button
                key={hour}
                type="button"
                className="absolute right-0 left-0 border-0 bg-transparent p-0 hover:bg-white/[0.04]"
                style={{ top: hour * hourHeight, height: hourHeight }}
                onClick={() => onSlot(withHour(day, hour))}
                aria-label={`New event at ${String(hour).padStart(2, '0')}:00`}
              />
            ))}

            {lanes.map((lane) => {
              const { entry, todo } = lane.entry;
              const place = {
                left: `calc(${lane.left}% + 4px)`,
                width: `calc(${lane.width}% - 8px)`,
              };

              if (todo) {
                // The app assumes the device clock is in Jakarta, so the instant's local hours are the Jakarta wall time.
                return (
                  <TodoBlock
                    key={lane.entry.id}
                    item={todo}
                    top={(minutesOf(todoStart(todo)) / 60) * hourHeight}
                    place={place}
                    past={lane.entry.end < now.getTime()}
                    touch={narrow}
                    onTick={onTick}
                  />
                );
              }

              if (!entry) return null;
              return (
                <EventBlock
                  key={lane.entry.id}
                  entry={entry}
                  categories={categories}
                  place={place}
                  past={entry.end.getTime() < now.getTime() || (entry.kind === 'event' && entry.finished)}
                  docked={docks.some((dock) => dock.id === entry.id)}
                  onOpen={onOpen}
                  onMove={onMove}
                />
              );
            })}

            {docks.map((dock) => (
              <DockPill
                key={dock.id}
                dock={dock}
                open={openDock === dock.id}
                panelId={panelId}
                onToggle={() => setOpenDock(openDock === dock.id ? null : dock.id)}
              />
            ))}

            {isSameDay(day, now) && <NowLine now={now} />}
          </div>
        ))}
      </div>

      {opened && <DockPanel dock={opened} id={panelId} onTick={onTick} />}
    </div>
  );
}

const dragSlop = { mouse: 4, touch: 6 };
const longPressMs = 350;

interface Preview {
  mode: 'move' | 'resize';
  deltaMinutes: number;
  deltaDays: number;
  dx: number;
}

const hhmm = (date: Date, day: Date): string => {
  const minutes = Math.round((date.getTime() - day.getTime()) / 60_000);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

/** One timed event in its lane, clipped at midnight; `docked` leaves room for its to-do pill. */
function EventBlock({
  entry,
  categories,
  place,
  past,
  docked,
  onOpen,
  onMove,
}: {
  entry: AgendaEntry;
  categories: EventCategory[];
  place: { left: string; width: string };
  past: boolean;
  docked: boolean;
  onOpen: (entry: AgendaEntry) => void;
  onMove: (entry: AgendaEntry, start: Date, end: Date) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  const suppress = useRef(false);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    touch: boolean;
    mode: 'move' | 'resize';
    started: boolean;
    timer: number | undefined;
    last: Preview;
  } | null>(null);

  const doneLabel = entry.kind === 'event' && entry.finished ? 'Done' : 'Ended';
  const startKey = entry.start.getTime();
  const endKey = entry.end.getTime();
  useEffect(() => {
    setPreview(null);
  }, [startKey, endKey]);

  const startMinutes = minutesOf(entry.start);
  const naturalEnd = entryEnd(entry);
  const draggable =
    entry.kind === 'event' &&
    !entry.allDay &&
    naturalEnd - startKey <= (24 * 60 - startMinutes) * 60_000;

  const shown = preview
    ? dropTimes({
        start: entry.start,
        end: new Date(naturalEnd),
        mode: preview.mode,
        deltaMinutes: preview.deltaMinutes,
        deltaDays: preview.deltaDays,
      })
    : null;
  const shownStartMinutes = shown ? minutesOf(shown.start) : startMinutes;
  const spanMinutes = shown
    ? Math.round((shown.end.getTime() - shown.start.getTime()) / 60_000)
    : Math.min((naturalEnd - startKey) / 60_000, 24 * 60 - startMinutes);
  const color = entryColour(entry, categories);
  const height = (spanMinutes / 60) * hourHeight - 2;
  const note = entry.subtitle?.split('\n').map((line) => line.trim()).find(Boolean);
  const stacked = height >= 48;
  const tint = hexToRgba(color, past ? 0.07 : 0.14);
  const when = shown
    ? `${hhmm(shown.start, withHour(shown.start, 0))} - ${hhmm(shown.end, withHour(shown.start, 0))}`
    : `${clock.format(entry.start)} - ${clock.format(new Date(naturalEnd))}`;

  // Touch drags run on touch events, not pointer events: iOS sends pointercancel
  // once its pan recogniser wakes, even when the touchmove is cancelled, so a
  // pointer-driven long-press drag would drop mid-gesture and let the page scroll.
  const touchApi = useRef<{
    start: (x: number, y: number, target: EventTarget | null) => void;
    move: (x: number, y: number) => boolean;
    end: (save: boolean) => void;
  }>({ start: () => {}, move: () => false, end: () => {} });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onStart = (event: TouchEvent) => {
      const t = event.touches[0];
      if (event.touches.length === 1 && t) touchApi.current.start(t.clientX, t.clientY, event.target);
      else touchApi.current.end(false);
    };
    const onMove = (event: TouchEvent) => {
      const t = event.touches[0];
      if (t && touchApi.current.move(t.clientX, t.clientY) && event.cancelable) event.preventDefault();
    };
    const onEnd = () => touchApi.current.end(true);
    const onCancel = () => touchApi.current.end(false);
    node.addEventListener('touchstart', onStart, { passive: true });
    node.addEventListener('touchmove', onMove, { passive: false });
    node.addEventListener('touchend', onEnd);
    node.addEventListener('touchcancel', onCancel);
    return () => {
      node.removeEventListener('touchstart', onStart);
      node.removeEventListener('touchmove', onMove);
      node.removeEventListener('touchend', onEnd);
      node.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  const finish = useCallback((save: boolean) => {
    const g = gesture.current;
    if (!g) return;
    window.clearTimeout(g.timer);
    gesture.current = null;
    const wasDragging = g.started;
    activeRef.current = false;
    setActive(false);
    if (ref.current?.hasPointerCapture?.(g.id)) ref.current.releasePointerCapture(g.id);
    if (!wasDragging) return;
    suppress.current = true;
    window.setTimeout(() => {
      suppress.current = false;
    }, 100);
    const next = dropTimes({
      start: entry.start,
      end: new Date(naturalEnd),
      mode: g.last.mode,
      deltaMinutes: g.last.deltaMinutes,
      deltaDays: g.last.deltaDays,
    });
    const changed = next.start.getTime() !== startKey || next.end.getTime() !== naturalEnd;
    if (save && changed) {
      onMove(entry, next.start, next.end);
    } else {
      setPreview(null);
    }
  }, [entry, naturalEnd, startKey, onMove]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      finish(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, finish]);

  useEffect(
    () => () => {
      window.clearTimeout(gesture.current?.timer);
    },
    [],
  );

  const begin = (g: NonNullable<typeof gesture.current>) => {
    g.started = true;
    activeRef.current = true;
    setActive(true);
    if (!g.touch) ref.current?.setPointerCapture?.(g.id);
    setPreview(g.last);
  };

  const startGesture = (id: number, x: number, y: number, touch: boolean, target: EventTarget | null) => {
    const g = {
      id,
      x,
      y,
      touch,
      mode: (target as HTMLElement | null)?.closest?.('[data-resize]') ? ('resize' as const) : ('move' as const),
      started: false,
      timer: undefined as number | undefined,
      last: { mode: 'move' as 'move' | 'resize', deltaMinutes: 0, deltaDays: 0, dx: 0 },
    };
    g.last.mode = g.mode;
    gesture.current = g;
    if (touch) g.timer = window.setTimeout(() => gesture.current === g && begin(g), longPressMs);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggable || event.pointerType === 'touch' || (event.pointerType === 'mouse' && event.button !== 0)) return;
    startGesture(event.pointerId, event.clientX, event.clientY, false, event.target);
  };

  /** Follows the pointer; true while a drag is live, so touch can cancel the page scroll. */
  const moveGesture = (clientX: number, clientY: number): boolean => {
    const g = gesture.current;
    if (!g) return false;
    const moveX = clientX - g.x;
    const moveY = clientY - g.y;
    if (!g.started) {
      const far = Math.hypot(moveX, moveY) >= (g.touch ? dragSlop.touch : dragSlop.mouse);
      if (!far) return false;
      if (g.touch) {
        window.clearTimeout(g.timer);
        gesture.current = null;
        return false;
      }
      begin(g);
    }
    let deltaDays = 0;
    let dx = 0;
    if (g.mode === 'move') {
      const own = ref.current?.closest<HTMLElement>(`[${ATTR.col}]`);
      const cols = Array.from(
        ref.current?.closest<HTMLElement>(`[${ATTR.grid}]`)?.querySelectorAll<HTMLElement>(`[${ATTR.col}]`) ?? [],
      );
      const from = own ? cols.indexOf(own) : -1;
      if (own && from >= 0 && cols.length > 0) {
        let to = cols.findIndex((col) => {
          const rect = col.getBoundingClientRect();
          return clientX >= rect.left && clientX < rect.right;
        });
        if (to < 0) {
          const first = cols[0]!.getBoundingClientRect();
          to = clientX < first.left ? 0 : cols.length - 1;
        }
        deltaDays = to - from;
        dx = cols[to]!.getBoundingClientRect().left - own.getBoundingClientRect().left;
      }
    }
    g.last = { mode: g.mode, deltaMinutes: (moveY / hourHeight) * 60, deltaDays, dx };
    setPreview(g.last);
    return true;
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current && !gesture.current.touch && gesture.current.id === event.pointerId) {
      moveGesture(event.clientX, event.clientY);
    }
  };

  touchApi.current = {
    start: (x, y, target) => {
      if (draggable) startGesture(-1, x, y, true, target);
    },
    move: (x, y) => (gesture.current?.touch ? moveGesture(x, y) : false),
    end: (save) => {
      if (gesture.current?.touch) finish(save);
    },
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current && !gesture.current.touch && gesture.current.id === event.pointerId) finish(true);
  };

  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current && !gesture.current.touch && gesture.current.id === event.pointerId) finish(false);
  };

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={`${entry.title}, ${when}`}
      className={cn(
        'group absolute z-[2] cursor-pointer overflow-hidden rounded-lg px-2.5 py-1.5 text-[12px] select-none',
        docked && 'pr-12',
        active && 'cursor-grabbing',
      )}
      style={{
        top: (shownStartMinutes / 60) * hourHeight,
        height,
        ...place,
        backgroundColor: 'var(--c-panel)',
        backgroundImage: `linear-gradient(${tint}, ${tint})`,
        border: `1px solid ${hexToRgba(color, past ? 0.2 : 0.35)}`,
        color: past ? 'var(--c-ink-3)' : toneText(color),
        transform: preview?.dx ? `translateX(${preview.dx}px)` : undefined,
        touchAction: active ? 'none' : undefined,
        WebkitTouchCallout: 'none',
        ...(active ? { zIndex: 4 } : null),
      }}
      title={note ? `${entry.title}\n${entry.subtitle}` : entry.title}
      onClick={() => {
        if (suppress.current) {
          suppress.current = false;
          return;
        }
        onOpen(entry);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(entry);
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {note && !stacked && !preview ? (
        <div className="flex min-w-0 items-baseline">
          <span className="min-w-0 truncate font-semibold" style={{ flex: '0 1 auto' }}>
            {entry.title}
          </span>
          <span className="min-w-0 flex-1 basis-0 truncate whitespace-pre opacity-80">{` - ${note}`}</span>
        </div>
      ) : (
        <span className="block truncate font-semibold">{entry.title}</span>
      )}
      {preview && <span className="block font-mono text-[10.5px] tabular-nums">{when}</span>}
      {note && stacked && !preview && (
        <span
          className="block overflow-hidden text-[11.5px] leading-[1.35] opacity-80"
          style={{
            display: '-webkit-box',
            WebkitBoxOrient: 'vertical',
            WebkitLineClamp: Math.max(1, Math.floor((height - 32) / 15.5)),
          }}
        >
          {note}
        </span>
      )}
      {entry.kind === 'event' && height >= 44 && !preview && <SessionBlockTrack eventId={entry.id} />}
      {past && (height >= 44 ? <DoneMark label={doneLabel} className="absolute right-1 bottom-1" /> : <span className="sr-only">{doneLabel}</span>)}
      {draggable && (
        <div
          {...{ 'data-resize': '' }}
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize pointer-coarse:h-4"
        >
          <span
            className={cn(
              'mx-auto mt-[3px] block h-[2px] w-6 rounded-full bg-current opacity-0 group-hover:opacity-50 pointer-coarse:mt-[9px] pointer-coarse:opacity-30',
              active && preview?.mode === 'resize' && 'opacity-60',
            )}
          />
        </div>
      )}
    </div>
  );
}

function NowLine({ now }: { now: Date }) {
  return (
    <div
      aria-hidden="true"
      data-testid="now-line"
      className="pointer-events-none absolute right-0 left-0 z-[3] h-[2px] bg-[var(--c-danger,#fb7185)] shadow-[0_0_0_1px_var(--c-panel)]"
      style={{ top: (minutesOf(now) / 60) * hourHeight }}
    >
      <span className="absolute -top-1 -left-[5px] size-2.5 rounded-full bg-[var(--c-danger,#fb7185)] shadow-[0_0_0_1px_var(--c-panel)]" />
    </div>
  );
}

function AllDayCell({
  layout,
  categories,
  touch,
  dense,
  onTick,
  onOpen,
}: {
  layout: DayLayout;
  categories: EventCategory[];
  touch: boolean;
  dense: boolean;
  onTick: (id: string) => void;
  onOpen: (entry: AgendaEntry) => void;
}) {
  const chips = [
    ...layout.allDayEntries.map((entry) => ({ kind: 'entry' as const, entry })),
    ...layout.untimed.map((item) => ({ kind: 'todo' as const, item })),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-1 overflow-hidden border-l border-white/[0.06] p-1">
      {/* In touch mode each to-do row is as tall as its 44px tick hit area, so stacked targets never overlap. */}
      {chips.slice(0, maxChips).map((chip) => {
        if (chip.kind === 'todo') {
          const { item } = chip;
          return (
            <div
              key={item.todo.id}
              className={cn(
                'flex min-w-0 items-center gap-1 rounded-[var(--c-radius-sm,4px)] py-0.5 text-[11px]',
                dense ? 'justify-center px-1' : 'pr-2 pl-1',
                dashed,
                touch && 'min-h-11',
              )}
              title={item.todo.text}
            >
              <TickBox item={item} onTick={onTick} touch={touch} className="size-3.5 rounded-[4px]" />
              {!dense && <TodoText item={item} className="flex-1" />}
              {!dense && <TodoStep item={item} className="shrink-0 gap-1" />}
            </div>
          );
        }
        const color = entryColour(chip.entry, categories);
        return (
          <button
            key={chip.entry.id}
            type="button"
            className={cn(
              'truncate rounded-[var(--c-radius-sm,4px)] px-2 py-0.5 text-left text-[11px] font-medium',
              chip.entry.kind === 'event' && chip.entry.finished && 'is-done-text',
            )}
            style={{ background: hexToRgba(color, 0.22), color: toneText(color) }}
            title={chip.entry.title}
            onClick={() => onOpen(chip.entry)}
          >
            {chip.entry.title}
          </button>
        );
      })}
      {chips.length > maxChips && (
        <span className="px-1 text-[10.5px] text-muted-foreground">+{chips.length - maxChips}</span>
      )}
    </div>
  );
}
