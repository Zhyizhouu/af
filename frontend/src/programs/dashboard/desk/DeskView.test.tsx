import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultLedgerSettings } from '../../../data/ledger';
import { toggleHabit, todayKey } from '../../habits/store';
import { toggleTodo } from '../../todo/store';
import { buildDeskModel } from './model';
import type { DeskSceneOptions } from './types';
import { registerDesk, requestCalendarEnter } from '../../../app/transition/bridge';
import DeskView from './DeskView';

const scene = vi.hoisted(() => ({
  update: vi.fn(),
  setDark: vi.fn(),
  focus: vi.fn((_id: string | null) => Promise.resolve()),
  flyTo: vi.fn((_id: string) => Promise.resolve()),
  zoomBy: vi.fn((_f: number) => {}),
  quadOf: vi.fn(() => null),
  snapshot: vi.fn(() => ({ url: 'data:image/jpeg;base64,x', rect: { left: 0, top: 0, width: 10, height: 10 } })),
  destroy: vi.fn(),
  options: null as DeskSceneOptions | null,
  fail: false,
}));
const hook = vi.hoisted(() => ({
  error: null as string | null,
  loading: false,
  reload: vi.fn(async () => {}),
  requestSync: vi.fn(),
  calls: [] as string[],
}));

vi.mock('./scene', () => ({
  createDeskScene: (_host: HTMLElement, options: DeskSceneOptions) => {
    if (scene.fail) throw new Error('no webgl');
    scene.options = options;
    return { update: scene.update, setDark: scene.setDark, focus: scene.focus, flyTo: scene.flyTo, zoomBy: scene.zoomBy, quadOf: scene.quadOf, snapshot: scene.snapshot, destroy: scene.destroy };
  },
}));

const model = buildDeskModel({
  now: new Date('2026-11-30T06:40:00Z'),
  agenda: [],
  todosToday: [],
  missedTodos: 0,
  habits: [],
  habitDays: new Map(),
  tasks: [],
  checklist: null,
  ledger: defaultLedgerSettings,
  goals: [],
});

vi.mock('./useDeskModel', () => ({
  useDeskModel: () => ({ model: hook.error || hook.loading ? null : model, error: hook.error, reload: hook.reload }),
}));
vi.mock('../../../app/session', () => ({ useSession: () => ({ requestSync: hook.requestSync }) }));
vi.mock('./DeskPanel', () => ({
  DeskPanel: ({
    id,
    write,
    onOpenObject,
    onOpenCalendar,
  }: {
    id: string;
    write: (action: () => Promise<unknown>) => Promise<void>;
    onOpenObject: (id: 'calendar') => void;
    onOpenCalendar?: () => void;
  }) => (
    <div>
      panel body {id}
      <input aria-label="inner field" />
      <button type="button" onClick={() => void write(async () => { hook.calls.push('action'); })}>
        run write
      </button>
      <button type="button" onClick={() => onOpenObject('calendar')}>
        open calendar object
      </button>
      <button type="button" onClick={() => onOpenCalendar?.()}>
        open calendar link
      </button>
    </div>
  ),
}));
vi.mock('../../../app/transition/bridge', () => {
  let current: unknown = null;
  return {
    registerDesk: vi.fn((b: unknown) => {
      current = b;
    }),
    currentDesk: () => current,
    requestCalendarEnter: vi.fn(),
  };
});
vi.mock('../../todo/store', () => ({ toggleTodo: vi.fn(async () => {}) }));
vi.mock('../../habits/store', () => ({ toggleHabit: vi.fn(async () => {}), todayKey: vi.fn(() => '2026-11-30') }));

const keyLabel = `${model.labels.todo.title}, ${model.labels.todo.line}`;

beforeEach(() => {
  scene.fail = false;
  scene.options = null;
  hook.error = null;
  hook.loading = false;
  hook.calls = [];
  vi.clearAllMocks();
  hook.reload.mockImplementation(async () => {
    hook.calls.push('reload');
  });
  hook.requestSync.mockImplementation(() => {
    hook.calls.push('sync');
  });
  document.documentElement.dataset.concept = 'sage';
  localStorage.clear();
});

afterEach(() => {
  delete document.documentElement.dataset.concept;
});

async function mounted() {
  const view = render(<DeskView />);
  await waitFor(() => expect(scene.options).not.toBeNull());
  return view;
}

describe('DeskView', () => {
  it('feeds the scene the model', async () => {
    await mounted();
    expect(scene.update).toHaveBeenCalledWith(model);
  });

  it('opens the panel from the keyboard list and closes it with Escape', async () => {
    await mounted();
    const button = screen.getByRole('button', { name: keyLabel });
    button.focus();
    fireEvent.click(button);
    expect(scene.focus).toHaveBeenCalledWith('todo');
    expect(screen.getByRole('complementary', { name: `${model.labels.todo.title} panel` })).toBeInTheDocument();
    expect(screen.getByText(/panel body todo/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(scene.focus).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText(/panel body todo/)).toBeNull();
    expect(button).toHaveFocus();
  });

  it('opens the panel when the scene reports a click', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    expect(screen.getByText(/panel body habits/)).toBeInTheDocument();
    expect(scene.focus).toHaveBeenCalledWith('habits');
  });

  it('stamps a to-do row through the store, then reloads and syncs', async () => {
    await mounted();
    vi.mocked(toggleTodo).mockImplementationOnce(async () => {
      hook.calls.push('action');
    });
    scene.options?.onStampRow('todo-1');
    await waitFor(() => expect(hook.calls).toEqual(['action', 'reload', 'sync']));
    expect(toggleTodo).toHaveBeenCalledWith('todo-1');
  });

  it('toggles today for a habit through the store, then reloads and syncs', async () => {
    await mounted();
    vi.mocked(toggleHabit).mockImplementationOnce(async () => {
      hook.calls.push('action');
    });
    scene.options?.onToggleHabit('h1');
    await waitFor(() => expect(hook.calls).toEqual(['action', 'reload', 'sync']));
    expect(toggleHabit).toHaveBeenCalledWith('h1', todayKey());
  });

  it('runs panel writes as action, reload, sync', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    fireEvent.click(screen.getByRole('button', { name: 'run write' }));
    await waitFor(() => expect(hook.calls).toEqual(['action', 'reload', 'sync']));
  });

  it('shows an alert when a scene stamp fails and does not sync', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await mounted();
    vi.mocked(toggleTodo).mockRejectedValueOnce(new Error('boom'));
    act(() => scene.options?.onStampRow('todo-1'));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not save. Try again.');
    expect(hook.requestSync).not.toHaveBeenCalled();
  });

  it('moves focus into the panel when it opens', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    expect(screen.getByRole('heading', { name: model.labels.habits.title })).toHaveFocus();
  });

  it('ignores Escape from a field or an already handled event', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    fireEvent.keyDown(screen.getByLabelText('inner field'), { key: 'Escape' });
    expect(screen.getByText(/panel body habits/)).toBeInTheDocument();
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    expect(screen.getByText(/panel body habits/)).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByText(/panel body habits/)).toBeNull();
  });

  it('returns focus to the stage when opened from the scene, and keeps the first opener', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    act(() => scene.options?.onOpen('todo'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('region', { name: 'Ledger Desk' })).toHaveFocus();

    const button = screen.getByRole('button', { name: keyLabel });
    button.focus();
    fireEvent.click(button);
    act(() => scene.options?.onOpen('habits'));
    fireEvent.click(screen.getByRole('button', { name: 'Back to desk' }));
    expect(button).toHaveFocus();
  });

  it('opens the calendar object from a panel', async () => {
    await mounted();
    act(() => scene.options?.onOpen('habits'));
    fireEvent.click(screen.getByRole('button', { name: 'open calendar object' }));
    expect(scene.focus).toHaveBeenLastCalledWith('calendar');
    expect(screen.getByText(/panel body calendar/)).toBeInTheDocument();
  });

  it('registers a desk bridge after mount and clears it on unmount', async () => {
    const view = await mounted();
    const bridge = vi.mocked(registerDesk).mock.calls[0]?.[0];
    expect(bridge?.snapshot()?.url).toBe('data:image/jpeg;base64,x');
    bridge?.quadOf('calendar');
    expect(scene.quadOf).toHaveBeenCalledWith('calendar');
    view.unmount();
    expect(registerDesk).toHaveBeenLastCalledWith(null);
  });

  describe('openCalendar', () => {
    let release: () => void = () => {};
    const gate = () => {
      scene.focus.mockImplementation((id: string | null) =>
        id === null ? new Promise<void>((r) => { release = r; }) : Promise.resolve(),
      );
    };
    const calendarKey = () => screen.getByRole('button', { name: `${model.labels.calendar.title}, ${model.labels.calendar.line}` });
    const clickLink = async () => {
      fireEvent.click(calendarKey());
      fireEvent.click(screen.getByRole('button', { name: 'open calendar link' }));
    };

    it('folds straight into the Calendar when the paper is clicked, with no panel or camera wait', async () => {
      gate();
      await mounted();
      act(() => scene.options?.onOpen('calendar'));
      await act(async () => {});
      expect(screen.queryByText(/panel body calendar/)).toBeNull();
      expect(scene.focus).not.toHaveBeenCalledWith(null);
      expect(requestCalendarEnter).toHaveBeenCalledTimes(1);
    });

    it('waits for the camera before folding when the paper is clicked with another panel open', async () => {
      gate();
      await mounted();
      act(() => scene.options?.onOpen('habits'));
      await act(async () => {});
      expect(screen.getByText(/panel body habits/)).toBeInTheDocument();
      act(() => scene.options?.onOpen('calendar'));
      await act(async () => {});
      expect(scene.focus).toHaveBeenLastCalledWith(null);
      expect(screen.queryByText(/panel body calendar/)).toBeNull();
      expect(requestCalendarEnter).not.toHaveBeenCalled();
      await act(async () => release());
      expect(requestCalendarEnter).toHaveBeenCalledTimes(1);
    });

    it('requests the enter only after the camera move resolves', async () => {
      gate();
      await mounted();
      await clickLink();
      expect(scene.focus).toHaveBeenLastCalledWith(null);
      expect(screen.queryByText(/panel body calendar/)).toBeNull();
      await act(async () => {});
      expect(requestCalendarEnter).not.toHaveBeenCalled();
      await act(async () => release());
      expect(requestCalendarEnter).toHaveBeenCalledTimes(1);
    });

    it('cancels the request when unmounted during the wait', async () => {
      gate();
      const view = await mounted();
      await clickLink();
      view.unmount();
      await act(async () => release());
      expect(requestCalendarEnter).not.toHaveBeenCalled();
    });

    it('requests once for a double click', async () => {
      gate();
      await mounted();
      await clickLink();
      await clickLink();
      await act(async () => release());
      expect(requestCalendarEnter).toHaveBeenCalledTimes(1);
    });

    it('requests immediately under reduced motion', async () => {
      gate();
      const mm = vi.spyOn(window, 'matchMedia').mockImplementation(
        (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
      );
      await mounted();
      await clickLink();
      await act(async () => {});
      expect(requestCalendarEnter).toHaveBeenCalledTimes(1);
      mm.mockRestore();
    });
  });

  it('follows the theme', async () => {
    await mounted();
    document.documentElement.dataset.concept = 'sage-dark';
    await waitFor(() => expect(scene.setDark).toHaveBeenCalledWith(true));
  });

  it('destroys the scene on unmount', async () => {
    const view = await mounted();
    view.unmount();
    expect(scene.destroy).toHaveBeenCalledTimes(1);
  });

  it('falls back to a list view when the scene cannot start', async () => {
    scene.fail = true;
    render(<DeskView />);
    expect(
      await screen.findByText('The 3D desk is not available on this device, so here is the list view.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(model.labels.ledger.title) }));
    expect(screen.getByText(/panel body ledger/)).toBeInTheDocument();
  });

  it('offers Reload for the offline note and remounts the stage', async () => {
    scene.fail = true;
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<DeskView />);
    await screen.findByText(/loads after one visit online/);
    scene.fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(scene.options).not.toBeNull());
    expect(screen.queryByText(/loads after one visit online/)).toBeNull();
    online.mockRestore();
  });

  it('marks the loading line as a status', () => {
    hook.loading = true;
    render(<DeskView />);
    expect(screen.getByRole('status').textContent).toBe('Loading your desk');
  });

  it('shows the error with Try again', async () => {
    hook.error = 'Could not read your data on this device.';
    render(<DeskView />);
    expect(screen.getByText(/Could not read your data/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  describe('playground', () => {
    it('shows no chips or zoom buttons until the scene reports playground mode', async () => {
      await mounted();
      expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Habits' })).toBeNull();
      act(() => scene.options?.onPlayground?.(true));
      expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Habits' })).toBeTruthy();
      act(() => scene.options?.onPlayground?.(false));
      expect(screen.queryByRole('button', { name: 'Habits' })).toBeNull();
    });

    it('flies to the chip object and marks it active', async () => {
      await mounted();
      act(() => scene.options?.onPlayground?.(true));
      expect(screen.getByRole('button', { name: 'Calendar' }).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Work log' }));
      expect(scene.flyTo).toHaveBeenCalledWith('ledger');
      expect(screen.getByRole('button', { name: 'Work log' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: 'Calendar' }).getAttribute('aria-pressed')).toBe('false');
    });

    it('zooms with the buttons', async () => {
      await mounted();
      act(() => scene.options?.onPlayground?.(true));
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
      const [a, b] = scene.zoomBy.mock.calls.map((c) => c[0]);
      expect(a).toBeGreaterThan(1);
      expect(b).toBeLessThan(1);
    });

    it('hides the drag hint after the first drag and remembers it', async () => {
      const { unmount } = await mounted();
      act(() => scene.options?.onPlayground?.(true));
      expect(screen.getByText('Drag to look around')).toBeTruthy();
      act(() => scene.options?.onDrag?.());
      expect(screen.queryByText('Drag to look around')).toBeNull();
      expect(localStorage.getItem('af.desk.dragHint')).toBe('1');
      unmount();
      scene.options = null;
      await mounted();
      act(() => scene.options?.onPlayground?.(true));
      expect(screen.queryByText('Drag to look around')).toBeNull();
    });
  });
});
