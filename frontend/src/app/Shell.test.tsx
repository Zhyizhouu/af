import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Shell } from './Shell';
import { programs } from './programs';

const syncNow = vi.fn();
const signOut = vi.fn();
const session = vi.hoisted(() => ({ hiddenPrograms: [] as string[] }));

if (typeof localStorage === 'undefined' || !localStorage) {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  });
}

vi.mock('./session', async () => {
  const actual = await vi.importActual<typeof import('./session')>('./session');
  return {
    ...actual,
    useSession: () => ({
      admin: false,
      settings: { hiddenPrograms: session.hiddenPrograms },
      user: { email: 'test@example.com', displayName: null },
      syncStatus: 'synced',
      syncError: null,
      syncNow,
      signOut,
    }),
  };
});

vi.mock('./registry', () => ({
  renderProgram: (program: { name: string }) => <div>stub: {program.name}</div>,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:slug" element={<Shell />} />
      </Routes>
    </MemoryRouter>,
  );
}

function stubMobile() {
  vi.stubGlobal('innerWidth', 500);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'matchMedia',
    (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  );
}

describe('Shell', () => {
  it('renders a link for every visible program', () => {
    renderAt('/calendar');
    for (const program of programs.filter((p) => !p.archived && !p.requiresAdmin)) {
      expect(screen.getByRole('link', { name: new RegExp(program.name) })).toBeInTheDocument();
    }
  });

  it('marks the Calendar link as the current page', () => {
    renderAt('/calendar');
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the primary program name as the heading', () => {
    renderAt('/calendar');
    expect(screen.getByRole('heading', { level: 1, name: 'Calendar' })).toBeInTheDocument();
  });

  it('calls syncNow when the sync badge is clicked', async () => {
    const user = userEvent.setup();
    renderAt('/calendar');
    await user.click(screen.getByRole('button', { name: /Sync status/ }));
    expect(syncNow).toHaveBeenCalled();
  });

  it('shows the recovery button for an unknown slug', () => {
    renderAt('/nope');
    expect(screen.getByRole('button', { name: /is not a program here/ })).toBeInTheDocument();
  });

  describe('archived programs', () => {
    it('treats /ai and /audio like an unknown slug', () => {
      for (const path of ['/ai', '/audio']) {
        const { unmount } = renderAt(path);
        expect(screen.getByRole('button', { name: /is not a program here/ })).toBeInTheDocument();
        unmount();
      }
    });

    it('drops an archived split target', () => {
      renderAt('/calendar?split=ai');
      expect(screen.queryByText('stub: AI')).not.toBeInTheDocument();
    });
  });

  describe('hidden programs', () => {
    beforeEach(() => {
      session.hiddenPrograms = ['qr'];
    });

    afterEach(() => {
      session.hiddenPrograms = [];
    });

    it('leaves a hidden program out of the nav bar', () => {
      renderAt('/calendar');
      expect(screen.queryByRole('link', { name: /QR Generator/ })).not.toBeInTheDocument();
    });

    it('still opens a hidden program by its URL', () => {
      renderAt('/qr');
      expect(screen.getByRole('heading', { level: 1, name: 'QR Generator' })).toBeInTheDocument();
      expect(screen.getByText('stub: QR Generator')).toBeInTheDocument();
    });
  });

  describe('first-visit intro', () => {
    beforeEach(() => {
      localStorage.removeItem('af.intro.seen');
    });

    it('renders at /dashboard when the flag is unset and sets the flag', () => {
      renderAt('/dashboard');
      expect(screen.getByRole('dialog', { name: 'Welcome to reAFresh' })).toBeInTheDocument();
      expect(localStorage.getItem('af.intro.seen')).toBe('1');
    });

    it('does not render at /dashboard when the flag is already set', () => {
      localStorage.setItem('af.intro.seen', '1');
      renderAt('/dashboard');
      expect(screen.queryByRole('dialog', { name: 'Welcome to reAFresh' })).not.toBeInTheDocument();
    });

    it('never renders at /calendar', () => {
      renderAt('/calendar');
      expect(screen.queryByRole('dialog', { name: 'Welcome to reAFresh' })).not.toBeInTheDocument();
    });
  });

  describe('phone layout', () => {
    beforeEach(stubMobile);
    afterEach(() => vi.unstubAllGlobals());

    it('shows the tab bar and no sidebar trigger', () => {
      renderAt('/calendar');
      const nav = screen.getByRole('navigation', { name: 'Programs' });
      expect(within(nav).getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page');
      expect(screen.queryByRole('button', { name: 'Toggle navigation' })).not.toBeInTheDocument();
    });

    it('opens the More sheet with Checklists and Settings', async () => {
      const user = userEvent.setup();
      renderAt('/calendar');
      await user.click(screen.getByRole('button', { name: 'More' }));
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByRole('link', { name: /Checklists/ })).toBeInTheDocument();
      expect(within(sheet).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    });
  });

  describe('desktop layout', () => {
    it('has no tab bar and keeps the sidebar trigger', () => {
      renderAt('/calendar');
      expect(screen.queryByRole('navigation', { name: 'Programs' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Toggle navigation' })).toBeInTheDocument();
    });
  });
});
