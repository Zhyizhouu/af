import { db, type TaskSectionRow, type TaskStepRow } from '../../data/db';
import { LIMITS } from '../../data/limits';

export type SectionState = 'notStarted' | 'inProgress' | 'done';

export interface SectionProgress {
  done: number;
  total: number;
  state: SectionState;
}

const bySort = <T extends { sortOrder: number; createdAt: number }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.createdAt - b.createdAt;

const clean = (value: string) => value.trim().slice(0, LIMITS.label);

export async function listSections(taskId: string): Promise<TaskSectionRow[]> {
  const rows = await db().taskSections.where('taskId').equals(taskId).filter((row) => !row.deleted).toArray();
  return rows.sort(bySort);
}

export async function listSteps(taskId: string): Promise<TaskStepRow[]> {
  const rows = await db().taskSteps.where('taskId').equals(taskId).filter((row) => !row.deleted).toArray();
  return rows.sort(bySort);
}

const nextOrder = (rows: { sortOrder: number }[]) => rows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

export async function addSection(taskId: string, title: string): Promise<TaskSectionRow> {
  const now = Date.now();
  const row: TaskSectionRow = {
    id: crypto.randomUUID(),
    taskId,
    title: clean(title) || 'Untitled',
    sortOrder: nextOrder(await listSections(taskId)),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  };
  await db().taskSections.put(row);
  return row;
}

export async function renameSection(id: string, title: string): Promise<void> {
  const row = await db().taskSections.get(id);
  if (!row || row.deleted) return;
  await db().taskSections.put({ ...row, title: clean(title) || row.title, updatedAt: Date.now() });
}

async function swapWithNeighbour<T extends { id: string; sortOrder: number; createdAt: number; updatedAt: number }>(
  table: { bulkPut: (rows: T[]) => Promise<unknown> },
  rows: T[],
  id: string,
  dir: -1 | 1,
): Promise<void> {
  const at = rows.findIndex((row) => row.id === id);
  const other = rows[at + dir];
  if (at < 0 || !other) return;
  const now = Date.now();
  const a = rows[at]!;
  const order = rows.map((row) => row.sortOrder);
  const distinct = new Set(order).size === order.length;
  if (distinct) {
    await table.bulkPut([
      { ...a, sortOrder: other.sortOrder, updatedAt: now },
      { ...other, sortOrder: a.sortOrder, updatedAt: now },
    ]);
    return;
  }
  const moved = [...rows];
  moved.splice(at, 1);
  moved.splice(at + dir, 0, a);
  await table.bulkPut(moved.map((row, i) => ({ ...row, sortOrder: i, updatedAt: now })));
}

export async function moveSection(id: string, dir: -1 | 1): Promise<void> {
  const row = await db().taskSections.get(id);
  if (!row || row.deleted) return;
  await swapWithNeighbour(db().taskSections, await listSections(row.taskId), id, dir);
}

export async function deleteSection(id: string): Promise<void> {
  const { taskSections, taskSteps } = db();
  await db().transaction('rw', taskSections, taskSteps, async () => {
    const row = await taskSections.get(id);
    if (!row || row.deleted) return;
    const now = Date.now();
    await taskSections.put({ ...row, deleted: true, updatedAt: now });
    const steps = await taskSteps.where('sectionId').equals(id).filter((step) => !step.deleted).toArray();
    if (steps.length > 0) await taskSteps.bulkPut(steps.map((step) => ({ ...step, deleted: true, updatedAt: now })));
  });
}

export async function addStep(taskId: string, sectionId: string, text: string): Promise<TaskStepRow> {
  const now = Date.now();
  const siblings = (await listSteps(taskId)).filter((step) => step.sectionId === sectionId);
  const row: TaskStepRow = {
    id: crypto.randomUUID(),
    taskId,
    sectionId,
    text: clean(text),
    checked: false,
    doneAt: null,
    sortOrder: nextOrder(siblings),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  };
  await db().taskSteps.put(row);
  return row;
}

export async function editStep(id: string, text: string): Promise<void> {
  const row = await db().taskSteps.get(id);
  if (!row || row.deleted) return;
  await db().taskSteps.put({ ...row, text: clean(text) || row.text, updatedAt: Date.now() });
}

export async function toggleStep(id: string): Promise<void> {
  const { taskSteps } = db();
  await db().transaction('rw', taskSteps, async () => {
    const row = await taskSteps.get(id);
    if (!row || row.deleted) return;
    const now = Date.now();
    const checked = !row.checked;
    await taskSteps.put({ ...row, checked, doneAt: checked ? now : null, updatedAt: now });
  });
}

export async function moveStep(id: string, dir: -1 | 1): Promise<void> {
  const row = await db().taskSteps.get(id);
  if (!row || row.deleted) return;
  const siblings = (await listSteps(row.taskId)).filter((step) => step.sectionId === row.sectionId);
  await swapWithNeighbour(db().taskSteps, siblings, id, dir);
}

export async function deleteStep(id: string): Promise<void> {
  const row = await db().taskSteps.get(id);
  if (!row || row.deleted) return;
  await db().taskSteps.put({ ...row, deleted: true, updatedAt: Date.now() });
}

export function sectionProgress(steps: readonly { checked: boolean }[]): SectionProgress {
  const total = steps.length;
  const done = steps.filter((step) => step.checked).length;
  const state: SectionState = done === 0 ? 'notStarted' : done === total ? 'done' : 'inProgress';
  return { done, total, state };
}

export async function taskProgress(
  taskId: string,
): Promise<({ section: TaskSectionRow } & SectionProgress)[]> {
  const [sections, steps] = await Promise.all([listSections(taskId), listSteps(taskId)]);
  return sections.map((section) => ({
    section,
    ...sectionProgress(steps.filter((step) => step.sectionId === section.id)),
  }));
}

export async function allSectionsDone(taskId: string): Promise<boolean> {
  const progress = await taskProgress(taskId);
  return progress.length > 0 && progress.every((entry) => entry.state === 'done');
}
