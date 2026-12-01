import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  currentDesk,
  onCalendarEnterRequest,
  onDashboardBackRequest,
  whenDeskReady,
} from './bridge';
import { SEL } from './attrs';
import { buildScene, gridReady, makeDeskImg, noGridView, render, type Scene } from './liftScene';
import { prefersReducedMotion } from '../../lib/motion';
import { ENTER_MS, backTime, enterTime } from './timeline';
import './sheetLift.css';

type Dir = 'enter' | 'back';
type Flag = Dir | 'fade';

interface State {
  phase: 'idle' | 'prep' | 'run';
  dir: Dir;
  dest: string;
  went: boolean;
  from: number;
  t: number;
  startTs: number;
  raf: number;
  scene: Scene | null;
  fadeTimer: number;
  watchdog: number;
  abort: AbortController | null;
  link: HTMLElement | null;
}

const FADE_MS = 150;
const WATCHDOG_MS = 3000;
const GRID_WAIT_MS = 800;
const BACK_DESK_WAIT_MS = 400;

const setFlag = (v: Flag | null) => {
  if (v) document.documentElement.dataset.sheetLift = v;
  else delete document.documentElement.dataset.sheetLift;
};

export function SheetLiftOverlay() {
  const navigate = useNavigate();
  const location = useLocation();
  const rootRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<() => void>(() => {});
  const nav = useRef(navigate);
  const loc = useRef(location);
  nav.current = navigate;
  loc.current = location;
  const S = useRef<State>({
    phase: 'idle',
    dir: 'enter',
    dest: '/calendar',
    went: false,
    from: 0,
    t: 0,
    startTs: -1,
    raf: 0,
    scene: null,
    fadeTimer: 0,
    watchdog: 0,
    abort: null,
    link: null,
  });

  useEffect(() => {
    const st = S.current;
    if (st.phase !== 'idle' && location.pathname !== st.dest) cancelRef.current();
  }, [location.pathname]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const st = S.current;
    root.setAttribute('inert', '');

    const say = (text: string) => {
      if (liveRef.current) liveRef.current.textContent = text;
    };

    const abortRun = () => {
      st.abort?.abort();
      st.abort = null;
    };

    const clear = () => {
      cancelAnimationFrame(st.raf);
      st.raf = 0;
      window.clearTimeout(st.watchdog);
      abortRun();
      root.classList.remove('sl-out');
      root.replaceChildren();
      root.hidden = true;
      st.scene = null;
      st.phase = 'idle';
    };

    const goto = (path: string, state?: { view: string }) => {
      st.dest = path;
      st.went = true;
      nav.current({ pathname: path, search: loc.current.search }, state ? { state } : undefined);
    };

    const bail = () => {
      window.clearTimeout(st.fadeTimer);
      setFlag(null);
      clear();
      say('');
      if (!st.went) {
        try {
          goto(st.dest);
        } catch {
          // navigation may throw while the router is unmounting; the overlay is already cleared
        }
      }
    };

    const fade = () => {
      cancelAnimationFrame(st.raf);
      abortRun();
      window.clearTimeout(st.watchdog);
      window.clearTimeout(st.fadeTimer);
      st.scene = null;
      st.phase = 'idle';
      say('');
      if (root.childElementCount > 0) {
        setFlag(null);
        root.hidden = false;
        root.classList.add('sl-out');
      } else {
        setFlag('fade');
        root.hidden = true;
      }
      st.fadeTimer = window.setTimeout(() => {
        setFlag(null);
        clear();
      }, FADE_MS);
    };

    cancelRef.current = fade;

    const waitFor = (test: () => boolean, ms: number, signal: AbortSignal, quit?: () => boolean) =>
      new Promise<boolean>((resolve) => {
        let t0 = -1;
        signal.addEventListener('abort', () => resolve(false));
        const poll = (ts: number) => {
          if (signal.aborted) return;
          if (t0 < 0) t0 = ts;
          if (test()) return resolve(true);
          if (quit?.() || ts - t0 >= ms) return resolve(false);
          st.raf = requestAnimationFrame(poll);
        };
        st.raf = requestAnimationFrame(poll);
      });

    const finish = () => {
      const dir = st.dir;
      setFlag(null);
      clear();
      say('');
      const back = dir === 'back' && st.link && st.link.isConnected ? st.link : null;
      const target = back ?? document.querySelector<HTMLElement>(SEL.main);
      target?.focus({ preventScroll: true });
    };

    const loop = (ts: number) => {
      try {
        const sc = st.scene;
        if (!sc) return;
        if (st.startTs < 0) st.startTs = ts;
        const el = ts - st.startTs;
        st.t = st.dir === 'enter' ? enterTime(el, st.from) : backTime(el, st.from);
        render(sc, st.t);
        if ((st.dir === 'enter' && st.t >= ENTER_MS) || (st.dir === 'back' && st.t <= 0)) {
          finish();
          return;
        }
        st.raf = requestAnimationFrame(loop);
      } catch {
        bail();
      }
    };

    const run = (dir: Dir, from: number) => {
      st.phase = 'run';
      st.dir = dir;
      st.from = from;
      st.startTs = -1;
      cancelAnimationFrame(st.raf);
      st.raf = requestAnimationFrame(loop);
    };

    const arm = () => {
      window.clearTimeout(st.watchdog);
      st.watchdog = window.setTimeout(bail, WATCHDOG_MS);
    };

    const beginPrep = (dir: Dir, dest: string, text: string): AbortSignal => {
      st.phase = 'prep';
      st.dir = dir;
      st.dest = dest;
      st.went = false;
      window.clearTimeout(st.fadeTimer);
      abortRun();
      st.abort = new AbortController();
      root.classList.remove('sl-out');
      root.replaceChildren();
      root.hidden = false;
      if (dir === 'back') setFlag(dir);
      say(text);
      arm();
      return st.abort.signal;
    };

    const reverse = (dir: Dir, dest: string, text: string) => {
      // An enter reversed into back always fades: the desk is unmounted on /calendar, so there is no scene to reuse.
      const sc = st.scene;
      const reuse = !!sc && !!sc.desk && !!sc.bridge && currentDesk() === sc.bridge;
      goto(dest);
      if (!reuse) {
        fade();
        return;
      }
      setFlag(dir);
      say(text);
      arm();
      run(dir, st.t);
    };

    const phase = (): State['phase'] => st.phase;

    const guarded = (fn: () => Promise<void> | void) => async () => {
      try {
        await fn();
      } catch {
        bail();
      }
    };

    const enter = async () => {
      if (st.phase === 'prep') {
        if (st.dir === 'enter') return;
        abortRun();
        goto('/calendar');
        fade();
        return;
      }
      if (st.phase === 'run') {
        if (st.dir === 'enter') return;
        reverse('enter', '/calendar', 'Opening Calendar');
        return;
      }
      // Fresh run: a throw before beginPrep must still navigate, so forget the last run's target now.
      st.dest = '/calendar';
      st.went = false;
      const desk = currentDesk();
      const quad = desk?.quadOf('calendar') ?? null;
      const snap = desk?.snapshot() ?? null;
      if (!desk || !quad || !snap || prefersReducedMotion()) {
        goto('/calendar');
        fade();
        return;
      }
      const signal = beginPrep('enter', '/calendar', 'Opening Calendar');
      const img = makeDeskImg(snap);
      root.appendChild(img);
      goto('/calendar', { view: window.innerWidth >= 768 ? 'week' : 'threeDay' });
      if (img.decode) {
        await img.decode().catch(() => {});
        if (signal.aborted || phase() !== 'prep') return;
      }
      setFlag('enter');
      const ok = await waitFor(() => gridReady(root), GRID_WAIT_MS, signal, () => noGridView(root));
      if (signal.aborted || phase() !== 'prep') return;
      if (!ok) {
        fade();
        return;
      }
      const sc = buildScene(root);
      if (!sc) {
        fade();
        return;
      }
      sc.quad = quad;
      sc.desk = img;
      sc.bridge = desk;
      st.scene = sc;
      render(sc, 0);
      run('enter', 0);
    };

    const back = async () => {
      if (st.phase === 'prep') {
        if (st.dir === 'back') return;
        abortRun();
        goto('/dashboard');
        fade();
        return;
      }
      if (st.phase === 'run') {
        if (st.dir === 'back') return;
        reverse('back', '/dashboard', 'Back to Dashboard');
        return;
      }
      if (loc.current.pathname !== '/calendar') return;
      st.dest = '/dashboard';
      st.went = false;
      if (prefersReducedMotion() || !gridReady(root)) {
        goto('/dashboard');
        fade();
        return;
      }
      const active = document.activeElement;
      st.link = active instanceof HTMLAnchorElement ? active : null;
      const signal = beginPrep('back', '/dashboard', 'Back to Dashboard');
      const sc = buildScene(root);
      if (!sc) {
        setFlag(null);
        goto('/dashboard');
        fade();
        return;
      }
      st.scene = sc;
      render(sc, ENTER_MS);
      goto('/dashboard');
      const desk = await whenDeskReady(BACK_DESK_WAIT_MS, signal);
      if (signal.aborted || phase() !== 'prep') return;
      const quad = desk?.quadOf('calendar') ?? null;
      const snap = desk?.snapshot() ?? null;
      if (!desk || !quad || !snap) {
        fade();
        return;
      }
      const img = makeDeskImg(snap);
      root.insertBefore(img, root.firstChild);
      sc.desk = img;
      sc.quad = quad;
      sc.bridge = desk;
      render(sc, ENTER_MS);
      run('back', ENTER_MS);
    };

    const offEnter = onCalendarEnterRequest(() => void guarded(enter)());
    const offBack = onDashboardBackRequest(() => void guarded(back)());
    return () => {
      offEnter();
      offBack();
      window.clearTimeout(st.fadeTimer);
      window.clearTimeout(st.watchdog);
      cancelAnimationFrame(st.raf);
      abortRun();
      setFlag(null);
      st.phase = 'idle';
      st.scene = null;
      cancelRef.current = () => {};
    };
  }, []);

  return (
    <>
      <div ref={rootRef} className="sl-root" aria-hidden hidden />
      <div ref={liveRef} className="sl-sr" role="status" aria-live="polite" />
    </>
  );
}
