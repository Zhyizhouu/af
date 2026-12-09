import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AgendaProvider } from '../AgendaContext';
import { NextSlip } from './NextSlip';

const jak = (iso: string) => new Date(`${iso}+07:00`);
let agenda: unknown[] = [];

vi.mock('../../../app/session', () => ({ useSession: () => ({ revision: 0 }) }));
vi.mock('../../../data/agenda', () => ({ readAgenda: async () => agenda }));
vi.mock('../../calendar/categories', () => ({
  listCategories: async () => [],
  entryColour: () => '#888888',
}));

const make = (id: string, start: string, end: string, subtitle = '') => ({
  kind: 'event', id, title: id, subtitle, start: jak(start), end: jak(end), allDay: false, finished: false, category: '', reminderMinutes: 0,
});

async function mount(variant: 'strip' | 'widget' = 'strip') {
  render(
    <MemoryRouter>
      <AgendaProvider>
        <NextSlip variant={variant} />
      </AgendaProvider>
    </MemoryRouter>,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('NextSlip', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows title, note and the minutes for an upcoming entry', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    agenda = [make('Standup', '2026-12-01T10:12:00', '2026-12-01T10:42:00', '\nBring laptop\nsecond')];
    await mount();
    expect(screen.getByText('Standup')).toBeTruthy();
    expect(screen.getByText('Bring laptop')).toBeTruthy();
    expect(screen.getByText('in')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.queryByText('Next up')).toBeNull();
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('Next up');
  });

  it('shows Now and until for a current entry', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    agenda = [make('Lecture', '2026-12-01T09:30:00', '2026-12-01T10:30:00')];
    await mount('widget');
    expect(screen.getByText('Now')).toBeTruthy();
    expect(screen.getByText('until 10:30')).toBeTruthy();
    expect(screen.getByText('On now')).toBeTruthy();
  });

  it('hides the lead in the strip but keeps it in the widget', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    agenda = [make('Lecture', '2026-12-01T09:30:00', '2026-12-01T10:30:00')];
    await mount('strip');
    expect(screen.getByText('Lecture')).toBeTruthy();
    expect(screen.getByText('Now')).toBeTruthy();
    expect(screen.queryByText('On now')).toBeNull();
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('On now');
    cleanup();
    await mount('widget');
    expect(screen.getByText('On now')).toBeTruthy();
  });

  it('shows the empty state with no entries and links to the calendar', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    agenda = [];
    await mount();
    expect(screen.getByText('Nothing else today')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/calendar');
  });

  it('switches to Now when time passes the start', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    vi.setSystemTime(jak('2026-12-01T10:00:00'));
    agenda = [make('Standup', '2026-12-01T10:02:00', '2026-12-01T10:30:00')];
    await mount();
    expect(screen.queryByText('Now')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(screen.getByText('Now')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain('On now');
  });
});
