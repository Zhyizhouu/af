import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { entryFromEvent } from '../../data/agenda';
import { db, openScope } from '../../data/db';
import { builtInCategories } from './categories';
import { EventDetails } from './EventDetails';
import { saveEvent } from './store';
import { addSection, addStep } from '../tasks/sections';
import { createPage } from '../tasks/store';

vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

describe('EventDetails session steps', () => {
  it('lists the steps of a session and ticks one', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    const step = await addStep(page.id, section.id, 'Draft the pitch');
    const row = await saveEvent({
      title: 'Focus',
      start: new Date(2026, 0, 5, 9, 0),
      end: new Date(2026, 0, 5, 10, 0),
      taskId: page.id,
      sectionIds: [section.id],
    });

    render(
      <MemoryRouter>
        <EventDetails
          entry={entryFromEvent(row)}
          categories={[...builtInCategories]}
          onClose={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: 'Launch' })).toHaveAttribute('href', '/tasks');
    const box = await screen.findByRole('checkbox', { name: 'Done: Draft the pitch' });
    fireEvent.click(box);

    await expect.poll(async () => (await db().taskSteps.get(step.id))?.checked).toBe(true);
  });

  it('shows no steps for a plain event', async () => {
    const row = await saveEvent({ title: 'Lunch', start: new Date(2026, 0, 5, 12), end: new Date(2026, 0, 5, 13) });
    render(
      <MemoryRouter>
        <EventDetails
          entry={entryFromEvent(row)}
          categories={[...builtInCategories]}
          onClose={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
