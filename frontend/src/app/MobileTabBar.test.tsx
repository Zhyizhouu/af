import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';

const session = vi.hoisted(() => ({ hiddenPrograms: [] as string[] }));

vi.mock('./session', async () => {
  const actual = await vi.importActual<typeof import('./session')>('./session');
  return {
    ...actual,
    useSession: () => ({
      admin: false,
      settings: { hiddenPrograms: session.hiddenPrograms },
      user: { email: 'test@example.com', displayName: null },
      syncNow: vi.fn(),
      signOut: vi.fn(),
    }),
  };
});

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderBar(path: string, onOpenSettings = vi.fn()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/:slug"
          element={
            <>
              <MobileTabBar onOpenSettings={onOpenSettings} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  return onOpenSettings;
}

afterEach(() => {
  session.hiddenPrograms = [];
});

describe('MobileTabBar', () => {
  it('renders four program tabs and More', () => {
    renderBar('/calendar');
    const nav = screen.getByRole('navigation', { name: 'Programs' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Dashboard',
      'To-Do',
      'Calendar',
      'Habits',
    ]);
    expect(within(nav).getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('marks the active tab with aria-current', () => {
    renderBar('/habits');
    expect(screen.getByRole('link', { name: 'Habits' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Calendar' })).not.toHaveAttribute('aria-current');
  });

  it('opens More, navigates to Checklists and closes', async () => {
    const user = userEvent.setup();
    renderBar('/calendar');
    await user.click(screen.getByRole('button', { name: 'More' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('link', { name: /Checklists/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/checklists');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens settings from More and closes the sheet', async () => {
    const user = userEvent.setup();
    const onOpenSettings = renderBar('/calendar');
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets the next visible program fill a hidden tab', () => {
    session.hiddenPrograms = ['todo'];
    renderBar('/calendar');
    const nav = screen.getByRole('navigation', { name: 'Programs' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Dashboard',
      'Calendar',
      'Habits',
      'Checklists',
    ]);
  });
});
