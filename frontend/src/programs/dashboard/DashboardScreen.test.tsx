import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardScreen } from './DashboardScreen';

let mobile = false;
vi.mock('../../hooks/use-mobile', () => ({ useIsMobile: () => mobile }));
vi.mock('./focus/FocusBar', () => ({ FocusBar: () => null }));
vi.mock('./phone/PhoneTiles', () => ({ PhoneTiles: () => <div>phone tiles</div> }));
vi.mock('./desk/DeskView', () => ({ default: () => <div>desk</div> }));
vi.mock('./AgendaContext', () => ({
  AgendaProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAgenda: () => [],
}));
vi.mock('../calendar/categories', () => ({
  listCategories: async () => [],
  entryColour: () => '#888888',
}));
vi.mock('./widgets/registry', () => ({
  widgetCatalogFor: () => [
    { id: 'panel:one', label: 'Panel one', Component: () => <div>widget body</div>, app: false, rank: 1 },
  ],
}));
vi.mock('../../app/session', () => ({
  useSession: () => ({
    admin: false,
    settings: { dashboard: { rows: [], hidden: [] } },
    updateSettings: vi.fn(),
  }),
}));

beforeEach(() => {
  localStorage.clear();
  mobile = false;
});

const renderScreen = () =>
  render(
    <MemoryRouter>
      <DashboardScreen />
    </MemoryRouter>,
  );

describe('DashboardScreen view switch', () => {
  it('opens on the Desk with no toolbar', async () => {
    renderScreen();
    expect(await screen.findByText('desk')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Auto-adjust' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add widgets/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Nothing else today' })).toHaveAttribute('href', '/calendar');
  });

  it('switches to Widgets and remembers it', async () => {
    renderScreen();
    await screen.findByText('desk');
    fireEvent.click(screen.getByRole('button', { name: 'Widgets' }));
    expect(screen.getByRole('button', { name: 'Auto-adjust' })).toBeInTheDocument();
    expect(screen.getByText('widget body')).toBeInTheDocument();
    expect(localStorage.getItem('af.dashboard.view')).toBe('widgets');
    expect(screen.queryByText('desk')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Nothing else today' })).toBeNull();
  });

  it('opens on Widgets when that was stored', () => {
    localStorage.setItem('af.dashboard.view', 'widgets');
    renderScreen();
    expect(screen.getByRole('button', { name: 'Auto-adjust' })).toBeInTheDocument();
  });

  it('shows the phone tiles on a phone and the grid otherwise', () => {
    localStorage.setItem('af.dashboard.view', 'widgets');
    mobile = true;
    const phone = renderScreen();
    expect(screen.getByText('phone tiles')).toBeInTheDocument();
    expect(screen.queryByText('widget body')).toBeNull();
    phone.unmount();
    mobile = false;
    renderScreen();
    expect(screen.getByText('widget body')).toBeInTheDocument();
    expect(screen.queryByText('phone tiles')).toBeNull();
  });

  it('uses flat toolbar buttons', () => {
    localStorage.setItem('af.dashboard.view', 'widgets');
    renderScreen();
    expect(screen.getByRole('button', { name: 'Auto-adjust' })).toHaveAttribute('data-variant', 'outline');
    expect(screen.getByRole('button', { name: /Add widgets/ })).toHaveAttribute('data-variant', 'default');
  });

  it('labels the switch as a group and marks the current view', async () => {
    renderScreen();
    await screen.findByText('desk');
    expect(screen.getByRole('group', { name: 'Dashboard view' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desk' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Widgets' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Widgets' }));
    expect(screen.getByRole('button', { name: 'Desk' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Widgets' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('still renders and switches when localStorage throws', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      renderScreen();
      expect(await screen.findByText('desk')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Widgets' }));
      expect(screen.getByRole('button', { name: 'Auto-adjust' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Widgets' })).toHaveAttribute('aria-pressed', 'true');
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
