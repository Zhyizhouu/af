import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type { Table } from 'dexie';
import { firestore } from './firebase';
import { isDayKey, LIMITS } from './limits';
import { cleanExercises, cleanRoutineExercises } from './gym';
import { readLedgerSettings } from './ledger';
import { normalizeTime } from './todoTime';
import { readDashboardLayout } from '../programs/dashboard/layout';
import { jakartaDayKey } from '../programs/habits/time';
import {
  db,
  type AfDatabase,
  type AiConversationRow,
  type CalendarEventRow,
  type CategoryRow,
  type ChecklistItemRow,
  type DailyCheckRow,
  type DayRangeRow,
  type DayTypeRow,
  type EvaluationRow,
  type GoalRow,
  type GymRecap,
  type GymRoutineRow,
  type WorkoutRow,
  type HabitDayRow,
  type HabitRow,
  type ListItem,
  type ListSection,
  type ListVersionRow,
  type ProctorSessionRow,
  type SettingsRow,
  type TaskPageIcon,
  type TaskPageRow,
  type TaskPropertyRow,
  type TaskSectionRow,
  type TaskStepRow,
  type TaskPropertyType,
  type TodoItemRow,
} from './db';

/**
 * Two-way sync between the local Dexie tables and Firestore.
 *
 * A port of `lib/sync/sync_service.dart`, and deliberately a faithful one: it
 * reads and writes the *same documents* the Flutter app does, under
 * `users/{uid}`. While both apps exist they have to agree on every field name
 * and every shape, or one will quietly delete what the other wrote.
 *
 * Reconciliation is last-write-wins on `updatedAt` with ties going to remote,
 * so two devices converge instead of pushing the same record back and forth.
 * Tombstones rather than deletes, so a deletion on one device propagates
 * instead of being resurrected by the other.
 */

export const millis = (value: unknown): number => {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return 0;
};

/** True when the local copy is strictly newer. Ties go to remote. */
const localWins = (localUpdatedAt: number, remote: DocumentData): boolean =>
  localUpdatedAt > millis(remote.updatedAt);

export const stamp = (ms: number) => Timestamp.fromMillis(ms);

export const userCollection = (uid: string, name: string) =>
  collection(firestore(), 'users', uid, name);

const BATCH_LIMIT = 400;
const BATCH_BYTES = 9_000_000;
const MAX_DOCUMENT_BYTES = 900_000;
const PULL_OVERLAP_MS = 60_000;
const FULL_READ_MS = 24 * 60 * 60 * 1000;

interface SyncTable<Row> {
  toArray(): Promise<Row[]>;
  where(index: 'updatedAt'): { above(value: number): { toArray(): Promise<Row[]> } };
  bulkGet(keys: string[]): Promise<(Row | undefined)[]>;
  bulkPut(rows: Row[]): Promise<unknown>;
}

interface PendingWrite {
  id: string;
  data: DocumentData;
  bytes: number;
}

const pushableSize = (name: string, id: string, data: DocumentData): number | null => {
  let finite = true;
  const json = JSON.stringify(data, function (this: Record<string, unknown>, key, value) {
    const raw = this[key];
    if (raw instanceof Timestamp && !Number.isFinite(raw.toMillis())) finite = false;
    return value;
  });
  if (!finite) {
    console.warn(`sync: skipped ${name}/${id}, a timestamp is not a finite time`);
    return null;
  }
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > MAX_DOCUMENT_BYTES) {
    console.warn(`sync: skipped ${name}/${id}, document is ${bytes} bytes`);
    return null;
  }
  return bytes;
};

/**
 * One pass over one collection.
 *
 * Every table here is keyed by its own id, which is also the document id, so a
 * put covers insert and update alike. (The Flutter build needs a `syncId`
 * indirection for sessions and checklist items because Hive keys are
 * per-device auto-increment integers; IndexedDB lets the record's own id be
 * the key, so the two meet at the same document either way.)
 */
async function syncCollection<Row extends { updatedAt: number }>(
  database: AfDatabase,
  uid: string,
  name: string,
  table: SyncTable<Row>,
  toDocument: (row: Row) => DocumentData,
  fromDocument: (id: string, data: DocumentData) => Row,
  keyOf: (row: Row) => string = (row) => (row as unknown as { id: string }).id,
  onPulled: (count: number) => void = () => {},
): Promise<void> {
  const mark = await database.syncMarks.get(name);
  const pushedAt = Date.now();
  const incremental =
    mark !== undefined && mark.syncedAt > 0 && pushedAt - mark.fullAt <= FULL_READ_MS;
  const rows =
    mark && incremental
      ? await table.where('updatedAt').above(mark.pushedAt).toArray()
      : await table.toArray();

  const reference = userCollection(uid, name);
  const remote = await getDocs(
    mark && incremental
      ? query(reference, where('syncedAt', '>', stamp(mark.syncedAt - PULL_OVERLAP_MS)))
      : reference,
  );
  const remoteDocs = new Map(remote.docs.map((snapshot) => [snapshot.id, snapshot.data()]));

  const writes: PendingWrite[] = [];
  for (const row of rows) {
    const id = keyOf(row);
    const data = remoteDocs.get(id);
    if (data && !localWins(row.updatedAt, data)) continue;
    const document = toDocument(row);
    const bytes = pushableSize(name, id, document);
    if (bytes !== null) writes.push({ id, data: document, bytes });
  }

  const pulledIds = [...remoteDocs.keys()];
  let newest = mark?.syncedAt ?? 0;
  for (const data of remoteDocs.values()) newest = Math.max(newest, millis(data.syncedAt));
  if (pulledIds.length) {
    await database.transaction('rw', table as unknown as Table, async () => {
      const current = await table.bulkGet(pulledIds);
      const pulled: Row[] = [];
      pulledIds.forEach((id, index) => {
        const data = remoteDocs.get(id)!;
        const local = current[index];
        if (!local || millis(data.updatedAt) > local.updatedAt) pulled.push(fromDocument(id, data));
      });
      if (pulled.length) await table.bulkPut(pulled);
      onPulled(pulled.length);
    });
  }

  const batches: PendingWrite[][] = [];
  let batchBytes = 0;
  for (const write of writes) {
    const last = batches[batches.length - 1];
    if (!last || last.length >= BATCH_LIMIT || batchBytes + write.bytes > BATCH_BYTES) {
      batches.push([write]);
      batchBytes = write.bytes;
    } else {
      last.push(write);
      batchBytes += write.bytes;
    }
  }
  for (const group of batches) {
    const batch = writeBatch(firestore());
    for (const { id, data } of group) {
      batch.set(doc(reference, id), { ...data, syncedAt: serverTimestamp() });
    }
    await batch.commit();
  }

  await database.syncMarks.put({
    name,
    syncedAt: newest,
    pushedAt,
    fullAt: incremental && mark ? mark.fullAt : Date.now(),
  });
}

const idOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const idList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v !== '').slice(0, LIMITS.sections)
    : [];

const msOrNull = (value: unknown): number | null => (value ? millis(value) || null : null);

const eventToDocument = (row: CalendarEventRow): DocumentData => ({
  title: row.title,
  notes: row.notes,
  start: stamp(row.start),
  end: stamp(row.end),
  allDay: row.allDay,
  category: row.category,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
  reminderMinutes: row.reminderMinutes,
  taskId: row.taskId ?? null,
  sectionIds: row.sectionIds ?? [],
});

const eventFromDocument = (id: string, data: DocumentData): CalendarEventRow => ({
  id,
  title: String(data.title ?? ''),
  notes: String(data.notes ?? ''),
  start: millis(data.start),
  end: millis(data.end),
  allDay: Boolean(data.allDay),
  category: String(data.category ?? 'other'),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
  // Absent on a document written before this existed, or by the Flutter
  // build, which does not know about reminders at all.
  reminderMinutes: Number(data.reminderMinutes ?? 0),
  taskId: idOrNull(data.taskId),
  sectionIds: idList(data.sectionIds),
});

const sessionToDocument = (row: ProctorSessionRow): DocumentData => ({
  type: row.type,
  dateTime: stamp(row.dateTime),
  room: row.room,
  courseCode: row.courseCode,
  courseName: row.courseName,
  courseClass: row.courseClass,
  status: row.status,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
  reopened: row.reopened,
  reminderMinutes: row.reminderMinutes,
});

const sessionFromDocument = (id: string, data: DocumentData): ProctorSessionRow => ({
  id,
  type: String(data.type ?? 'UAP'),
  dateTime: millis(data.dateTime),
  room: String(data.room ?? ''),
  courseCode: String(data.courseCode ?? ''),
  courseName: String(data.courseName ?? ''),
  courseClass: String(data.courseClass ?? ''),
  status: String(data.status ?? 'active'),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
  reopened: Boolean(data.reopened),
  // Absent on a document written before this existed, or by the Flutter
  // build, which does not know about reminders at all.
  reminderMinutes: Number(data.reminderMinutes ?? 0),
});

const conversationToDocument = (row: AiConversationRow): DocumentData => ({
  title: row.title,
  turns: row.turns,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const conversationFromDocument = (id: string, data: DocumentData): AiConversationRow => ({
  id,
  title: String(data.title ?? 'Untitled'),
  turns: Array.isArray(data.turns) ? (data.turns as unknown[]).map(String) : [],
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const itemToDocument = (row: ChecklistItemRow): DocumentData => ({
  sessionId: row.sessionId,
  label: row.label,
  section: row.section,
  isChecked: row.isChecked,
  sortOrder: row.sortOrder,
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const itemFromDocument = (id: string, data: DocumentData): ChecklistItemRow => ({
  id,
  sessionId: String(data.sessionId ?? ''),
  label: String(data.label ?? ''),
  section: String(data.section ?? ''),
  isChecked: Boolean(data.isChecked),
  sortOrder: Number(data.sortOrder ?? 0),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const categoryToDocument = (row: CategoryRow): DocumentData => ({
  label: row.label,
  toneIndex: row.toneIndex,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const categoryFromDocument = (id: string, data: DocumentData): CategoryRow => ({
  id,
  label: String(data.label ?? 'Untitled'),
  toneIndex: Number(data.toneIndex ?? 0),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const habitToDocument = (row: HabitRow): DocumentData => ({
  name: row.name,
  toneIndex: row.toneIndex,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const habitFromDocument = (id: string, data: DocumentData): HabitRow => ({
  id,
  name: String(data.name ?? 'Untitled'),
  toneIndex: Number(data.toneIndex ?? 0),
  sortOrder: Number(data.sortOrder ?? 0),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const intIn = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

const goalToDocument = (row: GoalRow): DocumentData => ({
  title: row.title,
  kind: row.kind,
  habitId: row.habitId,
  taskId: row.taskId,
  target: row.target,
  period: row.period,
  due: row.due === null ? null : stamp(row.due),
  count: row.count,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const goalFromDocument = (id: string, data: DocumentData): GoalRow => ({
  id,
  title: (typeof data.title === 'string' ? data.title.trim() : '').slice(0, 120) || 'Untitled',
  kind: data.kind === 'habit' || data.kind === 'task' ? data.kind : 'count',
  habitId: idOrNull(data.habitId),
  taskId: idOrNull(data.taskId),
  target: intIn(data.target, 1, 1000, 1),
  period: data.period === 'once' ? 'once' : 'week',
  due: millis(data.due) || null,
  count: intIn(data.count, 0, 100000, 0),
  sortOrder: Number(data.sortOrder ?? 0) || 0,
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const text = (value: unknown, max: number): string =>
  (typeof value === 'string' ? value.trim() : '').slice(0, max);

const textList = (value: unknown, max: number, count: number): string[] =>
  (Array.isArray(value) ? value : [])
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim().slice(0, max))
    .slice(0, count);

const sectionsFromDocument = (value: unknown): ListSection[] => {
  const sections: ListSection[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    if (sections.length >= LIMITS.sections) break;
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const id = idOrNull(entry.id);
    if (!id) continue;
    const items: ListItem[] = [];
    for (const rawItem of Array.isArray(entry.items) ? entry.items : []) {
      if (items.length >= LIMITS.items) break;
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const itemId = idOrNull(item.id);
      if (!itemId) continue;
      items.push({ id: itemId, label: text(item.label, LIMITS.label) });
    }
    sections.push({
      id,
      title: text(entry.title, LIMITS.title),
      items,
      notes: textList(entry.notes, LIMITS.note, LIMITS.notes),
    });
  }
  return sections;
};

const listVersionToDocument = (row: ListVersionRow): DocumentData => ({
  list: row.list,
  effectiveFrom: row.effectiveFrom,
  scope: row.scope,
  sections: row.sections,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

// syncCollection cannot skip a pulled document, so one with a bad date is stored as a deleted row that no reader applies.
const listVersionFromDocument = (id: string, data: DocumentData): ListVersionRow => ({
  id,
  list: text(data.list, 100),
  effectiveFrom: isDayKey(data.effectiveFrom) ? data.effectiveFrom : '',
  scope: data.scope === 'day' ? 'day' : 'onward',
  sections: sectionsFromDocument(data.sections),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted) || !isDayKey(data.effectiveFrom),
});

const dayTypeToDocument = (row: DayTypeRow): DocumentData => ({
  name: row.name,
  toneIndex: row.toneIndex,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const dayTypeFromDocument = (id: string, data: DocumentData): DayTypeRow => ({
  id,
  name: text(data.name, LIMITS.typeName) || 'Untitled',
  toneIndex: intIn(data.toneIndex, 0, 99, 0),
  sortOrder: Number(data.sortOrder ?? 0) || 0,
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const dayRangeToDocument = (row: DayRangeRow): DocumentData => ({
  typeId: row.typeId,
  start: row.start,
  end: row.end,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const dayRangeFromDocument = (id: string, data: DocumentData): DayRangeRow => {
  const start = isDayKey(data.start) ? data.start : '';
  const end = isDayKey(data.end) ? data.end : '';
  return {
    id,
    typeId: idOrNull(data.typeId) ?? 'normal',
    start,
    end,
    createdAt: millis(data.createdAt),
    updatedAt: millis(data.updatedAt),
    deleted: Boolean(data.deleted) || !start || !end || start > end,
  };
};

const gymRoutineToDocument = (row: GymRoutineRow): DocumentData => ({
  name: row.name,
  exercises: row.exercises,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const gymRoutineFromDocument = (id: string, data: DocumentData): GymRoutineRow => ({
  id,
  name: text(data.name, LIMITS.gymName) || 'Untitled',
  exercises: cleanRoutineExercises(data.exercises),
  sortOrder: Number(data.sortOrder ?? 0) || 0,
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const stampOrNull = (ms: number | null) => (ms === null ? null : stamp(ms));

const workoutToDocument = (row: WorkoutRow): DocumentData => ({
  routineId: row.routineId,
  name: row.name,
  day: row.day,
  time: row.time,
  eventId: row.eventId,
  planned: row.planned,
  startedAt: stampOrNull(row.startedAt),
  endedAt: stampOrNull(row.endedAt),
  doneAt: stampOrNull(row.doneAt),
  exercises: row.exercises,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const workoutFromDocument = (id: string, data: DocumentData): WorkoutRow => ({
  id,
  routineId: idOrNull(data.routineId),
  name: text(data.name, LIMITS.gymName) || 'Workout',
  day: isDayKey(data.day) ? data.day : '',
  time: normalizeTime(data.time),
  eventId: idOrNull(data.eventId),
  planned: Boolean(data.planned),
  startedAt: msOrNull(data.startedAt),
  endedAt: msOrNull(data.endedAt),
  doneAt: msOrNull(data.doneAt),
  exercises: cleanExercises(data.exercises),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted) || !isDayKey(data.day),
});

const dailyCheckToDocument = (row: DailyCheckRow): DocumentData => ({
  day: row.day,
  ticked: row.ticked,
  note: row.note,
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const dailyCheckFromDocument = (id: string, data: DocumentData): DailyCheckRow => ({
  id,
  day: isDayKey(data.day) ? data.day : id,
  ticked: textList(data.ticked, LIMITS.label, LIMITS.ticks),
  note: text(data.note, LIMITS.note),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted) || !isDayKey(data.day),
});

const evaluationToDocument = (row: EvaluationRow): DocumentData => ({
  kind: row.kind,
  start: row.start,
  end: row.end,
  prompts: row.prompts,
  answers: row.answers,
  ...(row.gym ? { gym: row.gym } : {}),
  savedAt: stamp(row.savedAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const count = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const dayStates = ['done', 'missed', 'planned', 'rest'] as const;

const gymFromDocument = (value: unknown): GymRecap | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const list = (entries: unknown, max: number) =>
    (Array.isArray(entries) ? entries : [])
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
      .slice(0, max);
  const recap: GymRecap = {
    planned: count(raw.planned),
    plannedDone: count(raw.plannedDone),
    extra: count(raw.extra),
    minutes: count(raw.minutes),
    sets: count(raw.sets),
    bests: list(raw.bests, 10).map((b) => ({ name: text(b.name, LIMITS.gymName), kg: count(b.kg) })),
  };
  const days = list(raw.days, 7).flatMap((d) => {
    const state = dayStates.find((s) => s === d.state);
    return state && isDayKey(d.day) ? [{ day: d.day, state }] : [];
  });
  if (days.length) recap.days = days;
  return recap;
};

const evaluationFromDocument = (id: string, data: DocumentData): EvaluationRow => ({
  ...(gymFromDocument(data.gym) ? { gym: gymFromDocument(data.gym) } : {}),
  id,
  kind: data.kind === 'month' || data.kind === 'year' ? data.kind : 'week',
  start: isDayKey(data.start) ? data.start : '',
  end: isDayKey(data.end) ? data.end : '',
  prompts: textList(data.prompts, LIMITS.answer, LIMITS.prompts),
  answers: textList(data.answers, LIMITS.answer, LIMITS.prompts),
  savedAt: millis(data.savedAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted) || !isDayKey(data.start) || !isDayKey(data.end),
});

const taskPropertyTypes: readonly TaskPropertyType[] =
  ['text', 'number', 'select', 'multiSelect', 'status', 'date', 'checkbox', 'url'];

const taskPropertyToDocument = (row: TaskPropertyRow): DocumentData => ({
  name: row.name,
  type: row.type,
  options: row.options,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const taskPropertyFromDocument = (id: string, data: DocumentData): TaskPropertyRow => ({
  id,
  name: String(data.name ?? 'Untitled'),
  type: taskPropertyTypes.includes(data.type as TaskPropertyType)
    ? (data.type as TaskPropertyType)
    : 'text',
  options: Array.isArray(data.options)
    ? (data.options as unknown[]).map((raw) => {
        const option = raw as Record<string, unknown>;
        return {
          id: String(option?.id ?? crypto.randomUUID()),
          label: String(option?.label ?? ''),
          toneIndex: Number(option?.toneIndex ?? 0),
        };
      })
    : [],
  sortOrder: Number(data.sortOrder ?? 0),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const taskPageToDocument = (row: TaskPageRow): DocumentData => ({
  title: row.title,
  icon: row.icon,
  values: row.values,
  // `?? ''` guards a page written to local storage before `body` existed —
  // Firestore's `set()` throws on an `undefined` field, which is what
  // `row.body` would be for one of those records otherwise.
  body: row.body ?? '',
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
  doneAt: row.doneAt ? stamp(row.doneAt) : null,
  archivedAt: row.archivedAt ? stamp(row.archivedAt) : null,
});

const taskPageFromDocument = (id: string, data: DocumentData): TaskPageRow => ({
  id,
  title: String(data.title ?? 'Untitled'),
  icon:
    data.icon && typeof data.icon === 'object' ? (data.icon as TaskPageIcon) : null,
  values:
    data.values && typeof data.values === 'object'
      ? (data.values as Record<string, unknown>)
      : {},
  // Absent on a page written before the rich-text body existed.
  body: String(data.body ?? ''),
  sortOrder: Number(data.sortOrder ?? 0),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
  doneAt: msOrNull(data.doneAt),
  archivedAt: msOrNull(data.archivedAt),
});

const taskSectionToDocument = (row: TaskSectionRow): DocumentData => ({
  taskId: row.taskId,
  title: row.title,
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const taskSectionFromDocument = (id: string, data: DocumentData): TaskSectionRow => ({
  id,
  taskId: String(data.taskId ?? ''),
  title: text(data.title, LIMITS.label),
  sortOrder: Number(data.sortOrder ?? 0) || 0,
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const taskStepToDocument = (row: TaskStepRow): DocumentData => ({
  taskId: row.taskId,
  sectionId: row.sectionId,
  text: row.text,
  checked: row.checked,
  doneAt: row.doneAt === null ? null : stamp(row.doneAt),
  sortOrder: row.sortOrder,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const taskStepFromDocument = (id: string, data: DocumentData): TaskStepRow => ({
  id,
  taskId: String(data.taskId ?? ''),
  sectionId: String(data.sectionId ?? ''),
  text: text(data.text, LIMITS.label),
  checked: Boolean(data.checked),
  doneAt: msOrNull(data.doneAt),
  sortOrder: Number(data.sortOrder ?? 0) || 0,
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

const settingsToDocument = (row: SettingsRow): DocumentData => ({
  theme: row.theme,
  font: row.font,
  fullWidth: row.fullWidth,
  dashboard: row.dashboard,
  hiddenPrograms: row.hiddenPrograms,
  ledger: readLedgerSettings(row.ledger),
  updatedAt: stamp(row.updatedAt),
});

const settingsFromDocument = (id: string, data: DocumentData): SettingsRow => ({
  id,
  theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : 'system',
  font: data.font === 'times' ||
    data.font === 'garamond' ||
    data.font === 'marcellus' ||
    data.font === 'consolas'
      ? data.font
      : 'default',
  fullWidth: Boolean(data.fullWidth),
  // `dashboardWidgets` is the flat pre-rows shape; a document written by a
  // build from before this migrates on read rather than being dropped.
  dashboard: readDashboardLayout(data.dashboard ?? data.dashboardWidgets),
  hiddenPrograms: Array.isArray(data.hiddenPrograms) ? (data.hiddenPrograms as unknown[]).map(String) : [],
  ledger: readLedgerSettings(data.ledger),
  updatedAt: millis(data.updatedAt),
});

const todoItemToDocument = (row: TodoItemRow): DocumentData => ({
  text: row.text,
  day: row.day,
  checked: row.checked,
  doneAt: row.doneAt === null ? null : stamp(row.doneAt),
  sortOrder: row.sortOrder,
  taskId: row.taskId ?? null,
  time: row.time ?? null,
  createdAt: stamp(row.createdAt),
  updatedAt: stamp(row.updatedAt),
  deleted: row.deleted,
});

const todoItemFromDocument = (id: string, data: DocumentData): TodoItemRow => ({
  id,
  text: String(data.text ?? ''),
  day: typeof data.day === 'string' ? data.day : jakartaDayKey(),
  checked: Boolean(data.checked),
  doneAt: data.doneAt ? millis(data.doneAt) : null,
  sortOrder: Number(data.sortOrder ?? 0),
  taskId: typeof data.taskId === 'string' && data.taskId !== '' ? data.taskId : null,
  time: normalizeTime(data.time),
  createdAt: millis(data.createdAt),
  updatedAt: millis(data.updatedAt),
  deleted: Boolean(data.deleted),
});

interface SyncedCollection {
  name: string;
  store: string;
  run: (database: AfDatabase, uid: string, onPulled: (count: number) => void) => Promise<void>;
}

const synced = <Row extends { updatedAt: number }>(
  name: string,
  store: string,
  toDocument: (row: Row) => DocumentData,
  fromDocument: (id: string, data: DocumentData) => Row,
  keyOf?: (row: Row) => string,
): SyncedCollection => ({
  name,
  store,
  run: (database, uid, onPulled) =>
    syncCollection<Row>(database, uid, name, database.table(store), toDocument, fromDocument, keyOf, onPulled),
});

/**
 * Every synced collection, in the order a pass runs them.
 *
 * Order matters in three places: sessions before their checklist items, and
 * categories before events and task properties before task pages for the
 * same reason: an event's colour resolves through its category, and a
 * page's option values resolve through its property's option list, so
 * pulling the dependent collection first would show everything unresolved
 * until the next pass. The category/event ordering is inherited from the
 * Flutter build; task properties/pages are new but follow the same rule.
 */
export const collections: readonly SyncedCollection[] = [
  synced('sessions', 'proctorSessions', sessionToDocument, sessionFromDocument),
  synced('checklistItems', 'checklistItems', itemToDocument, itemFromDocument),
  synced('categories', 'categories', categoryToDocument, categoryFromDocument),
  synced('events', 'calendarEvents', eventToDocument, eventFromDocument),
  synced('gymRoutines', 'gymRoutines', gymRoutineToDocument, gymRoutineFromDocument),
  synced('workouts', 'workouts', workoutToDocument, workoutFromDocument),
  synced('habits', 'habits', habitToDocument, habitFromDocument),
  // Day records, keyed `YYYY-MM-DD` in Jakarta. The one collection with no
  // tombstones: a day is never deleted, only emptied.
  synced<HabitDayRow>(
    'habitDays',
    'habitDays',
    (row) => ({ completed: row.completed, updatedAt: stamp(row.updatedAt) }),
    (day, data) => ({
      day,
      completed: Array.isArray(data.completed) ? (data.completed as unknown[]).map(String) : [],
      updatedAt: millis(data.updatedAt),
    }),
    (row) => row.day,
  ),
  synced('goals', 'goals', goalToDocument, goalFromDocument),
  synced('listVersions', 'listVersions', listVersionToDocument, listVersionFromDocument),
  synced('dayTypes', 'dayTypes', dayTypeToDocument, dayTypeFromDocument),
  synced('dayRanges', 'dayRanges', dayRangeToDocument, dayRangeFromDocument),
  synced('dailyChecks', 'dailyChecks', dailyCheckToDocument, dailyCheckFromDocument),
  synced('evaluations', 'evaluations', evaluationToDocument, evaluationFromDocument),
  synced('taskProperties', 'taskProperties', taskPropertyToDocument, taskPropertyFromDocument),
  synced('taskPages', 'taskPages', taskPageToDocument, taskPageFromDocument),
  synced('taskSections', 'taskSections', taskSectionToDocument, taskSectionFromDocument),
  synced('taskSteps', 'taskSteps', taskStepToDocument, taskStepFromDocument),
  synced('aiConversations', 'aiConversations', conversationToDocument, conversationFromDocument),
  synced('settings', 'settings', settingsToDocument, settingsFromDocument),
  synced('todoItems', 'todoItems', todoItemToDocument, todoItemFromDocument),
];

/** Collections holding local rows newer than their last push. Local reads only. */
export async function dirtyCollections(): Promise<Set<string>> {
  const database = db();
  const names = await Promise.all(
    collections.map(async ({ name, store }) => {
      const mark = await database.syncMarks.get(name);
      if (!mark) return name;
      const newer = await database.table(store).where('updatedAt').above(mark.pushedAt).count();
      return newer > 0 ? name : null;
    }),
  );
  return new Set(names.filter((name): name is string => name !== null));
}

export interface SyncFailure extends Error {
  failed: Map<string, string>;
}

/** Reconciles everything, or only the named collections. */
export async function syncAll(
  uid: string,
  only?: ReadonlySet<string>,
  onPulled: (count: number) => void = () => {},
): Promise<void> {
  const database = db();
  const failed = new Map<string, string>();

  for (const { name, run } of collections) {
    if (only && !only.has(name)) continue;
    try {
      await run(database, uid, onPulled);
    } catch (error) {
      console.error(`sync: ${name} failed`, error);
      failed.set(name, error instanceof Error ? error.message : String(error));
    }
  }

  if (failed.size) {
    const failure: SyncFailure = Object.assign(new Error(describeFailures(failed)), { failed });
    throw failure;
  }
}

export const describeFailures = (failed: ReadonlyMap<string, string>): string =>
  `Sync failed for ${[...failed].map(([name, message]) => `${name} (${message})`).join('; ')}`;
