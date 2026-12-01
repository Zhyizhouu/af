import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Shell } from '../Shell';
import { registerDesk, requestCalendarEnter, type DeskBridge } from './bridge';
import { ENTER_MS } from './timeline';
import type { Quad } from './homography';

if (typeof localStorage === 'undefined' || !localStorage) {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  });
}

const grid = vi.hoisted(() => ({ present: true, ready: true, view: '' }));

vi.mock('../session', async () => {
  const actual = await vi.importActual<typeof import('../session')>('../session');
  return {
    ...actual,
    useSession: () => ({
      admin: false,
      settings: { hiddenPrograms: [] as string[] },
      user: { email: 'test@example.com', displayName: null },
      syncStatus: 'synced',
      syncError: null,
      syncNow: vi.fn(),
      signOut: vi.fn(),
    }),
  };
});

vi.mock('../registry', () => ({
  renderProgram: (program: { slug: string; name: string }) =>
    program.slug === 'calendar' && !grid.present && grid.view ? (
      <div data-cal-view={grid.view} />
    ) : program.slug === 'calendar' && grid.present ? (
      <div className="card" data-cal-view={grid.view || 'week'}>
        <div data-cal-toolbar>toolbar</div>
        <div data-cal-grid data-cal-ready={grid.ready ? '' : undefined}>
          <div data-cal-gutter />
          <div data-cal-col="a" />
          <div data-cal-col="b" data-cal-today="" />
          <div data-cal-col="c" />
        </div>
      </div>
    ) : (
      <div>stub: {program.name}</div>
    ),
}));

const quad: Quad = [
  { x: 10, y: 10 },
  { x: 60, y: 10 },
  { x: 60, y: 50 },
  { x: 10, y: 50 },
];

const deskRect = { left: 248, top: 64, width: 900, height: 600 };
const snap = { url: 'data:image/png;base64,AAAA', rect: deskRect };

const R = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON: () => ({}),
});

const rects = { throwToday: false };

function rectOf(el: HTMLElement) {
  if (el.hasAttribute('data-cal-today')) {
    if (rects.throwToday) throw new Error('boom');
    return R(250.4, 120, 100, 300);
  }
  if (el.hasAttribute('data-cal-gutter')) return R(100, 120, 50, 300);
  const col = el.getAttribute('data-cal-col');
  if (col === 'a') return R(150, 120, 100, 300);
  if (col === 'c') return R(350, 120, 100, 300);
  if (el.hasAttribute('data-cal-grid')) return R(100, 120, 350, 260);
  if (el.hasAttribute('data-shell-header')) return R(248, 0, 900, 64);
  if (el.hasAttribute('data-cal-toolbar')) return R(260, 80, 300, 40);
  if (el.classList.contains('card')) return R(100, 80, 350, 300);
  return R(0, 0, 0, 0);
}

function Where() {
  const l = useLocation();
  return (
    <>
      <output data-testid="where">{l.pathname}</output>
      <output data-testid="search">{l.search}</output>
      <output data-testid="state">{JSON.stringify(l.state)}</output>
    </>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/:slug" element={<Shell />} />
      </Routes>
    </MemoryRouter>,
  );
}

const flag = () => document.documentElement.dataset.sheetLift;
const root = () => document.querySelector<HTMLElement>('.sl-root')!;
const where = () => screen.getByTestId('where').textContent;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function setMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduce && q.includes('reduce'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
}

function click(el: Element, init: MouseEventInit = {}) {
  return act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
  });
}

const dashLink = () => screen.getByRole('link', { name: /Dashboard/ });

function apply(m: number[], x: number, y: number) {
  const at = (i: number) => m[i] ?? 0;
  const w = at(3) * x + at(7) * y + at(15);
  return { x: (at(0) * x + at(4) * y + at(12)) / w, y: (at(1) * x + at(5) * y + at(13)) / w };
}

function matrixOf(el: HTMLElement): number[] {
  const m = /matrix3d\(([^)]*)\)/.exec(el.style.transform);
  if (!m) throw new Error('no matrix3d');
  return m[1]!.split(',').map(Number);
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
  localStorage.setItem('af.intro.seen', '1');
  grid.present = true;
  grid.ready = true;
  grid.view = '';
  rects.throwToday = false;
  setMotion(false);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rectOf(this);
  });
});

afterEach(() => {
  registerDesk(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete document.documentElement.dataset.sheetLift;
});

const fullDesk: DeskBridge = { quadOf: () => quad, snapshot: () => snap };

describe('SheetLiftOverlay enter', () => {
  it('navigates to calendar, holds the flag, then clears it at ENTER_MS', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    expect(flag()).toBe('enter');
    expect(where()).toBe('/calendar');
    await tick(100);
    expect(root().hidden).toBe(false);
    expect(root().querySelectorAll('.sl-panel').length).toBe(4);
    expect(root().querySelector('.sl-shadow')).not.toBeNull();
    expect(document.querySelector('.sl-sr')!.textContent).toBe('Opening Calendar');
    expect(flag()).toBe('enter');
    await tick(ENTER_MS + 200);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
    expect(root().childElementCount).toBe(0);
    expect(document.querySelector('.sl-sr')!.textContent).toBe('');
  });

  it('moves focus to the main region when the enter finishes', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(ENTER_MS + 200);
    expect(document.activeElement).toBe(document.querySelector('[data-shell-main]'));
  });

  it('places the desk image at the snapshot rect', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    const img = root().querySelector<HTMLImageElement>('.sl-desk')!;
    expect(img.getAttribute('src')).toBe(snap.url);
    expect(img.style.left).toBe('248px');
    expect(img.style.top).toBe('64px');
    expect(img.style.width).toBe('900px');
    expect(img.style.height).toBe('600px');
  });

  it('maps the today column onto the quad at t=0 and the identity at ENTER_MS', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(20);
    const sheet = root().querySelector<HTMLElement>('.sl-sheet')!;
    expect(sheet.style.width).toBe('100px');
    expect(sheet.style.height).toBe('300px');
    const m0 = matrixOf(sheet);
    const corners = [
      [0, 0],
      [100, 0],
      [100, 300],
      [0, 300],
    ] as const;
    corners.forEach(([x, y], i) => {
      const p = apply(m0, x, y);
      expect(p.x).toBeCloseTo(quad[i]!.x, 4);
      expect(p.y).toBeCloseTo(quad[i]!.y, 4);
    });
    await tick(ENTER_MS + 100);
    const m1 = matrixOf(sheet);
    const p = apply(m1, 0, 0);
    const q = apply(m1, 100, 300);
    expect(p.x).toBeCloseTo(250, 3);
    expect(p.y).toBeCloseTo(80, 3);
    expect(q.x).toBeCloseTo(350, 3);
    expect(q.y).toBeCloseTo(380, 3);
  });

  it('lays out integer panel edges and absolute clones', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(20);
    const panels = Array.from(root().querySelectorAll<HTMLElement>('.sl-panel'));
    const spans = panels.map((p) => `${p.style.left},${p.style.width}`).sort();
    expect(spans).toEqual(['-100px,100px', '-150px,50px', '0px,100px', '100px,100px'].sort());
    for (const p of panels) {
      expect((p.firstElementChild as HTMLElement).style.position).toBe('absolute');
    }
  });

  it('clones the header and toolbar at the live rects', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(20);
    const boxes = Array.from(root().querySelectorAll<HTMLElement>('.sl-fixed'));
    expect(boxes).toHaveLength(2);
    const live = [
      document.querySelector<HTMLElement>('[data-shell-header]')!,
      document.querySelector<HTMLElement>('[data-cal-toolbar]')!,
    ];
    live.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const b = boxes[i]!;
      expect(b.style.left).toBe(`${r.left}px`);
      expect(b.style.top).toBe(`${r.top}px`);
      expect(b.style.width).toBe(`${r.width}px`);
      expect(b.style.height).toBe(`${r.height}px`);
    });
  });

  it('keeps the query string', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard?x=1');
    act(() => requestCalendarEnter());
    expect(screen.getByTestId('search').textContent).toBe('?x=1');
  });

  it('crossfades the content when the desk has no quad', async () => {
    registerDesk({ quadOf: () => null, snapshot: () => snap });
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    expect(where()).toBe('/calendar');
    expect(flag()).toBe('fade');
    expect(root().childElementCount).toBe(0);
    await tick(200);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it('crossfades under reduced motion', async () => {
    setMotion(true);
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    expect(where()).toBe('/calendar');
    expect(flag()).toBe('fade');
    await tick(200);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it('times out cleanly when the grid never becomes ready', async () => {
    grid.ready = false;
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    expect(flag()).toBe('enter');
    await tick(850);
    expect(flag()).toBeUndefined();
    expect(root().classList.contains('sl-out')).toBe(true);
    await tick(300);
    expect(root().hidden).toBe(true);
    expect(root().classList.contains('sl-out')).toBe(false);
  });

  it('gives up at once when the calendar reports a view without a grid', async () => {
    grid.present = false;
    grid.view = 'month';
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(100);
    expect(flag()).toBeUndefined();
    expect(root().classList.contains('sl-out')).toBe(true);
  });

  it('asks the calendar for a grid view when entering', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(50);
    expect(where()).toBe('/calendar');
    expect(screen.getByTestId('state').textContent).toBe('{"view":"week"}');
  });

  it('times out cleanly when the grid is absent', async () => {
    grid.present = false;
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(1000);
    expect(flag()).toBeUndefined();
    await tick(300);
    expect(root().hidden).toBe(true);
  });

  it('ignores a second enter request while preparing', async () => {
    grid.ready = false;
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    act(() => requestCalendarEnter());
    expect(root().querySelectorAll('.sl-desk')).toHaveLength(1);
    expect(flag()).toBe('enter');
  });

  it('falls back to plain navigation when the desk snapshot throws', async () => {
    registerDesk({
      quadOf: () => quad,
      snapshot: () => {
        throw new Error('boom');
      },
    });
    renderAt('/dashboard');
    await act(async () => requestCalendarEnter());
    expect(where()).toBe('/calendar');
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
    expect(root().childElementCount).toBe(0);
  });

  it('clears the flag when building the scene throws', async () => {
    rects.throwToday = true;
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(100);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
    expect(root().childElementCount).toBe(0);
    expect(where()).toBe('/calendar');
  });

  it('force-finishes a stalled run after the watchdog delay', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(40);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    await tick(100);
    expect(flag()).toBe('enter');
    await tick(3100);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it('cancels cleanly when another link is clicked mid-run', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(300);
    expect(flag()).toBe('enter');
    await click(screen.getByRole('link', { name: /Habits/ }));
    expect(where()).toBe('/habits');
    expect(flag()).toBeUndefined();
    await tick(300);
    expect(root().hidden).toBe(true);
  });

  it('clears flag, timers and frames when unmounted mid-animation', async () => {
    registerDesk(fullDesk);
    const { unmount } = renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(300);
    expect(flag()).toBe('enter');
    unmount();
    expect(flag()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SheetLiftOverlay back', () => {
  it('intercepts the Dashboard link from the calendar and plays back', async () => {
    registerDesk(fullDesk);
    renderAt('/calendar');
    const link = dashLink();
    link.focus();
    await click(link);
    expect(where()).toBe('/dashboard');
    expect(flag()).toBe('back');
    await tick(100);
    expect(root().hidden).toBe(false);
    expect(document.querySelector('.sl-sr')!.textContent).toBe('Back to Dashboard');
    await tick(1000);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
    expect(document.activeElement).toBe(dashLink());
  });

  it('focuses the main region after back when no link had focus', async () => {
    registerDesk(fullDesk);
    renderAt('/calendar');
    await click(dashLink());
    await tick(1100);
    expect(document.activeElement).toBe(document.querySelector('[data-shell-main]'));
  });

  it('fades from the calendar clone when the dashboard has no desk', async () => {
    renderAt('/calendar');
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBe('back');
    expect(root().querySelectorAll('.sl-panel').length).toBe(4);
    await tick(450);
    expect(flag()).toBeUndefined();
    expect(root().classList.contains('sl-out')).toBe(true);
    await tick(200);
    expect(root().hidden).toBe(true);
  });

  it('navigates plainly when the grid is not ready', async () => {
    grid.ready = false;
    renderAt('/calendar');
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBe('fade');
    await tick(200);
    expect(flag()).toBeUndefined();
  });

  it('navigates plainly when back is requested during an enter prep', async () => {
    grid.ready = false;
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    expect(where()).toBe('/calendar');
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBeUndefined();
    await tick(300);
    expect(root().hidden).toBe(true);
  });

  it('fades an enter reversed into back because the desk is unmounted on the calendar', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(400);
    expect(flag()).toBe('enter');
    registerDesk(null);
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBeUndefined();
    expect(root().classList.contains('sl-out')).toBe(true);
    await tick(300);
    expect(root().hidden).toBe(true);
  });

  it('fades instead when the desk instance changed during an enter', async () => {
    registerDesk(fullDesk);
    renderAt('/dashboard');
    act(() => requestCalendarEnter());
    await tick(400);
    registerDesk({ quadOf: () => quad, snapshot: () => snap });
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBeUndefined();
    expect(root().classList.contains('sl-out')).toBe(true);
    await tick(300);
    expect(root().hidden).toBe(true);
  });

  it('reverses a back in flight into an enter', async () => {
    registerDesk(fullDesk);
    renderAt('/calendar');
    await click(dashLink());
    await tick(300);
    expect(flag()).toBe('back');
    act(() => requestCalendarEnter());
    expect(where()).toBe('/calendar');
    expect(flag()).toBe('enter');
    await tick(1300);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it('leaves other links alone', async () => {
    registerDesk(fullDesk);
    renderAt('/calendar');
    await click(screen.getByRole('link', { name: /Habits/ }));
    expect(where()).toBe('/habits');
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it('does not intercept the Dashboard link from another page', async () => {
    registerDesk(fullDesk);
    renderAt('/habits');
    await click(dashLink());
    expect(where()).toBe('/dashboard');
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
  });

  it.each([
    ['meta', { metaKey: true }],
    ['ctrl', { ctrlKey: true }],
    ['shift', { shiftKey: true }],
    ['alt', { altKey: true }],
    ['middle button', { button: 1 }],
  ])('does not intercept a %s click', async (_name, init) => {
    registerDesk(fullDesk);
    renderAt('/calendar');
    await click(dashLink(), init);
    expect(flag()).toBeUndefined();
    expect(root().hidden).toBe(true);
    expect(where()).toBe('/calendar');
  });
});
