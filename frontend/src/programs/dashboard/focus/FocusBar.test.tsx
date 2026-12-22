import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { openScope } from '../../../data/db';
import { saveEvent } from '../../calendar/store';
import { addSection, addStep } from '../../tasks/sections';
import { createPage } from '../../tasks/store';
import { FocusBar } from './FocusBar';

vi.mock('../../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));
vi.mock('../../../hooks/use-mobile', () => ({ useIsMobile: () => false }));

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

describe('FocusBar', () => {
  it('renders nothing when no session is running', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    await saveEvent({
      title: 'Later',
      start: new Date(Date.now() + 3600_000),
      end: new Date(Date.now() + 7200_000),
      taskId: page.id,
      sectionIds: [section.id],
    });
    render(<FocusBar />);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByRole('region', { name: 'Focus session' })).toBeNull();
  });

  it('shows the running session and opens its steps', async () => {
    const page = await createPage('Launch');
    const section = await addSection(page.id, 'Ideation');
    await addStep(page.id, section.id, 'Draft the pitch');
    await saveEvent({
      title: 'Focus',
      start: new Date(Date.now() - 600_000),
      end: new Date(Date.now() + 3000_000),
      taskId: page.id,
      sectionIds: [section.id],
    });
    render(<FocusBar />);

    const region = await screen.findByRole('region', { name: 'Focus session' });
    await waitFor(() => expect(region).toHaveTextContent('0/1'));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('checkbox', { name: 'Done: Draft the pitch' })).toBeInTheDocument();
  });
});
