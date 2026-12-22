import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { openScope } from '../../data/db';
import { PageSections } from './PageSections';
import { addSection, addStep, listSections, listSteps } from './sections';
import { createPage, listPages, listProperties, seedDefaultProperties } from './store';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await seedDefaultProperties();
});

async function setup() {
  const page = await createPage('Launch');
  const properties = await listProperties();
  const view = render(<PageSections page={page} properties={properties} onChange={() => {}} />);
  return { page, properties, view };
}

describe('PageSections', () => {
  it('shows the empty state, then adds a section and a step', async () => {
    const { page } = await setup();
    expect(await screen.findByText('No sections yet. Add one to plan this task in parts.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add section' }));
    await screen.findByLabelText('Section 1 title');
    expect(await listSections(page.id)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
    await screen.findByLabelText('Step 1 of Untitled');
    expect(await listSteps(page.id)).toHaveLength(1);
  });

  it('asks to mark Done once every step is ticked, and Mark as Done sets a done status', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    await addStep(page.id, section.id, 'X');
    const properties = await listProperties();
    render(<PageSections page={page} properties={properties} onChange={() => {}} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Done: X' }));
    expect(await screen.findByText('Every section is done. Mark this task as Done?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mark as Done' }));
    await waitFor(async () => {
      const row = (await listPages()).find((p) => p.id === page.id)!;
      expect(row.values['seed:status']).toBe('seed:status:done');
    });
    expect(screen.queryByText('Every section is done. Mark this task as Done?')).toBeNull();
  });

  it('Not yet hides the prompt without changing the status', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    await addStep(page.id, section.id, 'X');
    const properties = await listProperties();
    render(<PageSections page={page} properties={properties} onChange={() => {}} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Done: X' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Not yet' }));
    expect(screen.queryByText('Every section is done. Mark this task as Done?')).toBeNull();
    const row = (await listPages()).find((p) => p.id === page.id)!;
    expect(row.values['seed:status']).not.toBe('seed:status:done');
  });

  it('removes a step whose text is still empty when its field blurs', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    const properties = await listProperties();
    render(<PageSections page={page} properties={properties} onChange={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add step' }));
    const field = await screen.findByLabelText('Step 1 of Ideation');
    expect(await listSteps(page.id)).toHaveLength(1);
    fireEvent.blur(field);
    await waitFor(async () => expect(await listSteps(page.id)).toHaveLength(0));
    expect(section.id).toBeTruthy();
  });
});
