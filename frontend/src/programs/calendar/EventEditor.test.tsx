import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
