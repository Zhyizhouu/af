import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AgendaProvider } from '../AgendaContext';
import { TodayWidget } from './TodayWidget';

const jak = (iso: string) => new Date(`${iso}+07:00`);
const agenda = [
  { kind: 'event', id: 'past', title: 'Morning class', subtitle: '', start: jak('2026-12-01T08:00:00'), end: jak('2026-12-01T09:00:00'), allDay: false, finished: false },
  { kind: 'event', id: 'soon', title: 'Evening class', subtitle: '', start: jak('2026-12-01T15:00:00'), end: jak('2026-12-01T16:00:00'), allDay: false, finished: false },
  { kind: 'event', id: 'late', title: 'Night shift', subtitle: '', start: jak('2026-11-30T22:00:00'), end: jak('2026-12-01T02:00:00'), allDay: false, finished: false },
];

vi.mock('../../../app/session', () => ({ useSession: () => ({ revision: 0 }) }));
vi.mock('../../../data/agenda', () => ({ readAgenda: async () => agenda }));
vi.mock('../../calendar/categories', () => ({
  listCategories: async () => [],
  entryColour: () => '#888888',
}));

describe('TodayWidget past entries', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks an ended event as past with an Ended cue and a Status column', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    render(
      <AgendaProvider>
        <TodayWidget />
      </AgendaProvider>,
    );
    const row = (await screen.findByText('Morning class')).closest('tr')!;
    expect(row.className).toContain('is-past');
    expect(row.textContent).toContain('Ended');
    expect(screen.getByText('Evening class').closest('tr')!.textContent).not.toContain('Ended');
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeTruthy();
  });

  it('lists an entry that started yesterday and runs into today, and formats free time with formatDuration', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    render(
      <AgendaProvider>
        <TodayWidget />
      </AgendaProvider>,
    );
    expect(await screen.findByText('Night shift')).toBeTruthy();
    expect(screen.getByText('10h free until 21:00')).toBeTruthy();
  });
});
