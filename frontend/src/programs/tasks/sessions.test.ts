import { beforeEach, describe, expect, it } from 'vitest';
import { openScope } from '../../data/db';
import { saveEvent } from '../calendar/store';
import { addSection, addStep, toggleStep } from './sections';
import { sessionAt, sessionSteps, sessionsForTask } from './sessions';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const at = (ms: number) => new Date(ms);

describe('sessions', () => {
  it('sessionAt picks the running linked event and ignores plain ones', async () => {
    await saveEvent({ title: 'Plain', start: at(1000), end: at(5000) });
    const late = await saveEvent({ title: 'Late', start: at(2000), end: at(5000), taskId: 't1', sectionIds: [] });
    const early = await saveEvent({ title: 'Early', start: at(1500), end: at(5000), taskId: 't1', sectionIds: [] });
    await saveEvent({ title: 'Over', start: at(100), end: at(1100), taskId: 't2' });

    expect((await sessionAt(1200))?.title).toBeUndefined();
    expect((await sessionAt(1600))?.id).toBe(early.id);
    expect((await sessionAt(2000))?.id).toBe(early.id);
    expect((await sessionAt(5000))).toBeUndefined();
    expect(late.taskId).toBe('t1');
  });

  it('saveEvent keeps working without the new fields and preserves them on edit', async () => {
    const plain = await saveEvent({ title: 'A', start: at(1), end: at(2) });
    expect('taskId' in plain).toBe(false);
    const linked = await saveEvent({ title: 'B', start: at(1), end: at(2), taskId: 't1', sectionIds: ['s'] });
    const edited = await saveEvent({ id: linked.id, title: 'B2', start: at(1), end: at(2) });
    expect(edited.taskId).toBe('t1');
    expect(edited.sectionIds).toEqual(['s']);
    expect((await sessionsForTask('t1')).map((e) => e.title)).toEqual(['B2']);
  });

  it('sessionSteps lists picked sections in section order with progress', async () => {
    const a = await addSection('t1', 'Ideation');
    const b = await addSection('t1', 'Build');
    await addSection('t1', 'Ship');
    const x = await addStep('t1', a.id, 'X');
    await addStep('t1', b.id, 'Y');
    await toggleStep(x.id);
    const event = await saveEvent({ title: 'S', start: at(1), end: at(2), taskId: 't1', sectionIds: [b.id, a.id] });

    const result = await sessionSteps(event);
    expect(result.map((r) => r.section.title)).toEqual(['Ideation', 'Build']);
    expect(result[0]!.progress).toEqual({ done: 1, total: 1, state: 'done' });
    expect(result[1]!.steps.map((s) => s.text)).toEqual(['Y']);
  });
});
