import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AgendaEntry } from '../../data/agenda';
import { openScope } from '../../data/db';
import { builtInCategories } from './categories';
import { EventEditor } from './EventEditor';
import { createPage } from '../tasks/store';
import { addSection } from '../tasks/sections';

vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let taskId = '';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  const page = await createPage('Launch');
  taskId = page.id;
  await addSection(taskId, 'Ideation');
  await addSection(taskId, 'Build');
});

const mount = (onSave = vi.fn(), initialTask: string | null = null) => {
  render(
    <EventEditor
      initial={null}
      start={new Date(2026, 0, 5, 9, 0)}
      categories={[...builtInCategories]}
      tasks={[{ id: taskId, title: 'Launch' }]}
      initialTask={initialTask}
      onSave={onSave}
      onCancel={() => {}}
    />,
  );
  return onSave;
};

const chooseTask = async () => {
  const trigger = screen.getByRole('combobox', { name: 'Task' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Launch' }));
};

describe('EventEditor task sessions', () => {
  it('shows the sections of the chosen task', async () => {
    mount();
    expect(screen.queryByRole('button', { name: 'Ideation' })).toBeNull();
    await chooseTask();
    expect(await screen.findByRole('button', { name: 'Ideation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Build' })).toBeInTheDocument();
  });

  it('stacks two picked sections and saves taskId and sectionIds', async () => {
    const onSave = mount();
    await chooseTask();
    fireEvent.click(await screen.findByRole('button', { name: 'Ideation' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Build' }));

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Focus' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const saved = onSave.mock.calls[0]![0];
    expect(saved.taskId).toBe(taskId);
    expect(saved.sectionIds).toHaveLength(2);
  });

  it('removes a stacked section with its x', async () => {
    mount(vi.fn(), taskId);
    fireEvent.click(await screen.findByRole('button', { name: 'Ideation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ideation' }));
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});

describe('EventEditor start and end', () => {
  const input = (label: 'Start' | 'End') => screen.getByLabelText<HTMLInputElement>(label);
  const set = (label: 'Start' | 'End', value: string) =>
    fireEvent.change(input(label), { target: { value } });

  it('moves End with Start, keeping the length', () => {
    mount();
    set('Start', '2026-01-05T09:45');
    expect(input('End').value).toBe('2026-01-05T10:45');
    set('End', '2026-01-05T11:45');
    set('Start', '2026-01-05T13:00');
    expect(input('End').value).toBe('2026-01-05T15:00');
  });

  it('leaves End while Start is empty and keeps the length afterwards', () => {
    mount();
    set('End', '2026-01-05T11:00');
    set('Start', '');
    expect(input('End').value).toBe('2026-01-05T11:00');
    set('Start', '2026-01-05T14:00');
    expect(input('End').value).toBe('2026-01-05T16:00');
  });

  it('never moves Start when End changes', () => {
    mount();
    set('End', '2026-01-05T08:00');
    expect(input('Start').value).toBe('2026-01-05T09:00');
  });
});

describe('EventEditor category and submit', () => {
  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText('Title'), { target: { value } });
  const chip = (name: string) => screen.getByRole('button', { name });
  const form = () => screen.getByLabelText('Title').closest('form')!;

  it('selects the category from the title', () => {
    mount();
    type('Gym');
    expect(chip('Health')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('From the title')).toBeInTheDocument();
  });

  it('keeps a clicked category when the title changes', () => {
    mount();
    fireEvent.click(chip('Social'));
    type('Gym');
    expect(chip('Social')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('From the title')).toBeNull();
  });

  it('never changes the category of an existing event', () => {
    render(
      <EventEditor
        initial={{
          kind: 'event',
          id: 'e1',
          title: 'Gym',
          category: 'other',
          start: new Date(2026, 0, 5, 9, 0),
          end: new Date(2026, 0, 5, 10, 0),
          allDay: false,
        } as AgendaEntry}
        start={new Date(2026, 0, 5, 9, 0)}
        categories={[...builtInCategories]}
        onSave={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(chip('Other')).toHaveAttribute('aria-pressed', 'true');
  });

  it('saves once while a save is pending', async () => {
    let finish = () => {};
    const onSave = mount(vi.fn(() => new Promise<void>((resolve) => (finish = resolve))));
    type('Gym');
    fireEvent.submit(form());
    fireEvent.submit(form());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![0].category).toBe('health');
    await act(async () => finish());
    fireEvent.submit(form());
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('does not save an empty title or on Cancel', () => {
    const onSave = mount();
    fireEvent.submit(form());
    type('Gym');
    fireEvent.click(chip('Cancel'));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('EventEditor workout', () => {
  const choose = async (label: string, option: string) => {
    const trigger = screen.getByRole('combobox', { name: label });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: option }));
  };

  it('excludes the Task select, fills a blank title and suggests Health', async () => {
    const onSave = vi.fn();
    render(
      <EventEditor
        initial={null}
        start={new Date(2026, 0, 5, 9, 0)}
        categories={[...builtInCategories]}
        tasks={[{ id: taskId, title: 'Launch' }]}
        routines={[{ id: 'push', name: 'Push day' }]}
        onSave={onSave}
        onCancel={() => {}}
      />,
    );
    await choose('Task', 'Launch');
    await choose('Workout', 'Push day');
    expect(screen.getByRole('combobox', { name: 'Task' })).toHaveTextContent('None');
    expect(screen.getByLabelText('Title')).toHaveValue('Push day');
    expect(screen.getByRole('button', { name: 'Health' })).toHaveAttribute('aria-pressed', 'true');

    await choose('Task', 'Launch');
    expect(screen.getByRole('combobox', { name: 'Workout' })).toHaveTextContent('None');

    await choose('Workout', 'Empty workout');
    await act(async () => void fireEvent.submit(screen.getByLabelText('Title').closest('form')!));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ workout: 'empty', taskId: null }));
  });

  it('is disabled with a note once the workout has started', () => {
    render(
      <EventEditor
        initial={null}
        start={new Date(2026, 0, 5, 9, 0)}
        categories={[...builtInCategories]}
        initialWorkout="empty"
        workoutLocked
        onSave={vi.fn()}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Workout' })).toBeDisabled();
    expect(screen.getByText(/has been started/)).toBeInTheDocument();
  });
});
