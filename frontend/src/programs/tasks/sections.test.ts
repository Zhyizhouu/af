import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope } from '../../data/db';
import {
  addSection,
  addStep,
  allSectionsDone,
  deleteSection,
  deleteStep,
  editStep,
  listSections,
  listSteps,
  moveSection,
  moveStep,
  renameSection,
  sectionProgress,
  taskProgress,
  toggleStep,
} from './sections';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

describe('sectionProgress', () => {
  it('reads the three states', () => {
    expect(sectionProgress([])).toEqual({ done: 0, total: 0, state: 'notStarted' });
    expect(sectionProgress([{ checked: false }, { checked: false }]).state).toBe('notStarted');
    expect(sectionProgress([{ checked: true }, { checked: false }])).toEqual({ done: 1, total: 2, state: 'inProgress' });
    expect(sectionProgress([{ checked: true }, { checked: true }]).state).toBe('done');
  });
});

describe('sections and steps', () => {
  it('adds, renames and reorders sections', async () => {
    const a = await addSection('t1', 'Ideation');
    const b = await addSection('t1', 'Build');
    await renameSection(b.id, 'Ship');
    await moveSection(b.id, -1);
    expect((await listSections('t1')).map((s) => s.title)).toEqual(['Ship', 'Ideation']);
    await moveSection(b.id, -1);
    expect((await listSections('t1')).map((s) => s.id)).toEqual([b.id, a.id]);
  });

  it('adds, edits, toggles, moves and deletes steps', async () => {
    const section = await addSection('t1', 'Ideation');
    const x = await addStep('t1', section.id, 'X');
    const y = await addStep('t1', section.id, 'Y');
    await editStep(y.id, 'Y2');
    await moveStep(y.id, -1);
    expect((await listSteps('t1')).map((s) => s.text)).toEqual(['Y2', 'X']);

    await toggleStep(x.id);
    const ticked = (await db().taskSteps.get(x.id))!;
    expect(ticked.checked).toBe(true);
    expect(ticked.doneAt).toBeTypeOf('number');
    await toggleStep(x.id);
    expect((await db().taskSteps.get(x.id))!.doneAt).toBeNull();

    await deleteStep(x.id);
    expect((await listSteps('t1')).map((s) => s.id)).toEqual([y.id]);
  });

  it('reports task progress in section order and allSectionsDone', async () => {
    expect(await allSectionsDone('t1')).toBe(false);
    const a = await addSection('t1', 'Ideation');
    const b = await addSection('t1', 'Build');
    const x = await addStep('t1', a.id, 'X');
    const y = await addStep('t1', b.id, 'Y');
    await toggleStep(x.id);

    const progress = await taskProgress('t1');
    expect(progress.map((p) => [p.section.title, p.done, p.total, p.state])).toEqual([
      ['Ideation', 1, 1, 'done'],
      ['Build', 0, 1, 'notStarted'],
    ]);
    expect(await allSectionsDone('t1')).toBe(false);
    await toggleStep(y.id);
    expect(await allSectionsDone('t1')).toBe(true);
  });

  it('deleting a section removes its steps', async () => {
    const a = await addSection('t1', 'Ideation');
    const b = await addSection('t1', 'Build');
    await addStep('t1', a.id, 'X');
    await addStep('t1', b.id, 'Y');
    await deleteSection(a.id);
    expect((await listSections('t1')).map((s) => s.id)).toEqual([b.id]);
    expect((await listSteps('t1')).map((s) => s.text)).toEqual(['Y']);
    expect(await db().taskSteps.filter((s) => s.deleted).count()).toBe(1);
  });
});
