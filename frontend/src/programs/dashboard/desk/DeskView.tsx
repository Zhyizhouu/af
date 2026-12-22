import { Skeleton } from '../../../components/ui/skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../../../app/session';
import { currentDesk, registerDesk, requestCalendarEnter, type DeskBridge } from '../../../app/transition/bridge';
import { prefersReducedMotion } from '../../../lib/motion';
import { toggleHabit, todayKey } from '../../habits/store';
import { toggleTodo } from '../../todo/store';
import { DeskPanel } from './DeskPanel';
import { useDeskModel } from './useDeskModel';
import { DESK_OBJECTS, type DeskModel, type DeskObjectId, type DeskSceneHandle } from './types';
import './desk.css';

const LISTED = DESK_OBJECTS.filter((id) => id !== 'stamp');

const NOTE_NO_3D = 'The 3D desk is not available on this device, so here is the list view.';
const NOTE_OFFLINE = 'The 3D desk loads after one visit online; here is the list view.';

const CHIPS: { id: DeskObjectId; label: string }[] = [
  { id: 'calendar', label: 'Calendar' },
  { id: 'habits', label: 'Habits' },
  { id: 'tasks', label: 'Task Tracker' },
  { id: 'planner', label: 'This week' },
  { id: 'todo', label: 'To-Do' },
  { id: 'ledger', label: 'Work log' },
  { id: 'checklist', label: 'Checklists' },
  { id: 'timesheet', label: 'Time sheet' },
  { id: 'daily', label: 'Daily' },
];

const HINT_KEY = 'af.desk.dragHint';

function hintDismissed(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

const isDark = () => document.documentElement.dataset.concept === 'sage-dark';

function DeskStage({ onRetry }: { onRetry: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const { model, error, reload } = useDeskModel(now);
  const { requestSync } = useSession();

  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<DeskSceneHandle | null>(null);
  const modelRef = useRef<DeskModel | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const aliveRef = useRef(true);
  const enterPendingRef = useRef(false);
  const openIdRef = useRef<DeskObjectId | null>(null);
  const writeRef = useRef<(action: () => Promise<unknown>) => Promise<void>>(async () => {});
  const [saveFailed, setSaveFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [openId, setOpenId] = useState<DeskObjectId | null>(null);
  const [playground, setPlayground] = useState(false);
  const [flownTo, setFlownTo] = useState<DeskObjectId>('calendar');
  const [hintGone, setHintGone] = useState(hintDismissed);

  writeRef.current = async (action) => {
    await action();
    await reload();
    requestSync();
  };

  const open = useCallback((id: DeskObjectId, opener?: HTMLElement | null) => {
    if (!openIdRef.current) {
      const active = document.activeElement;
      openerRef.current = opener ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    }
    openIdRef.current = id;
    setOpenId(id);
    void handleRef.current?.focus(id);
  }, []);

  // Clicking the calendar paper folds straight into the Calendar page (Sheet Lift). The keyboard keys still open
  // its panel, which is the only keyboard route to stamping today's rows.
  const openCalendarRef = useRef<() => void>(() => {});
  const openFromScene = useCallback(
    (id: DeskObjectId) => (id === 'calendar' ? openCalendarRef.current() : open(id)),
    [open],
  );

  const close = useCallback((): Promise<void> => {
    openIdRef.current = null;
    setOpenId(null);
    const moved = handleRef.current?.focus(null) ?? Promise.resolve();
    const opener = openerRef.current;
    (opener?.isConnected ? opener : stageRef.current)?.focus();
    openerRef.current = null;
    return moved;
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let handle: DeskSceneHandle | null = null;
    let bridge: DeskBridge | null = null;
    void (async () => {
      try {
        const { createDeskScene } = await import('./scene');
        if (cancelled) return;
        handle = createDeskScene(host, {
          dark: isDark(),
          reducedMotion: prefersReducedMotion(),
          onOpen: openFromScene,
          onPlayground: setPlayground,
          onDrag: () => {
            try {
              localStorage.setItem(HINT_KEY, '1');
            } catch {}
            setHintGone(true);
          },
          onStampRow: (rowId) => {
            setSaveFailed(false);
            writeRef.current(() => toggleTodo(rowId)).catch((cause: unknown) => {
              console.error('Desk stamp failed', cause);
              setSaveFailed(true);
            });
          },
          onToggleHabit: (habitId) => {
            setSaveFailed(false);
            writeRef.current(() => toggleHabit(habitId, todayKey())).catch((cause: unknown) => {
              console.error('Desk habit toggle failed', cause);
              setSaveFailed(true);
            });
          },
        });
        handleRef.current = handle;
        const ready = handle;
        if (modelRef.current) handle.update(modelRef.current);
        bridge = { quadOf: (id) => ready.quadOf(id), snapshot: () => ready.snapshot() };
        registerDesk(bridge);
      } catch (cause) {
        console.error('Desk scene failed', cause);
        handle?.destroy();
        handle = null;
        handleRef.current = null;
        if (!cancelled) {
          setNote(navigator.onLine ? NOTE_NO_3D : NOTE_OFFLINE);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (bridge && currentDesk() === bridge) registerDesk(null);
      handle?.destroy();
      handleRef.current = null;
    };
  }, [openFromScene]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const openCalendar = useCallback(() => {
    if (enterPendingRef.current) return;
    enterPendingRef.current = true;
    // Only wait for the camera when a panel had it zoomed in; from the overview the fold starts at once.
    const moved = openIdRef.current ? close() : Promise.resolve();
    void (prefersReducedMotion() ? Promise.resolve() : moved).finally(() => {
      enterPendingRef.current = false;
      if (aliveRef.current) requestCalendarEnter();
    });
  }, [close]);
  openCalendarRef.current = openCalendar;

  useEffect(() => {
    modelRef.current = model;
    if (model) handleRef.current?.update(model);
  }, [model]);

  useEffect(() => {
    const observer = new MutationObserver(() => handleRef.current?.setDark(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-concept'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openId, close]);

  useEffect(() => {
    if (openId) headingRef.current?.focus();
  }, [openId]);

  const write = useCallback((action: () => Promise<unknown>) => writeRef.current(action), []);

  return (
    <section className="desk-stage" aria-label="Ledger Desk" ref={stageRef} tabIndex={-1}>
      {!note && <div className="desk-host" ref={hostRef} />}
      {note && (
        <div className="desk-fallback">
          <p className="desk-note">
            {note}
            {note === NOTE_OFFLINE && (
              <>
                {' '}
                <button type="button" className="desk-retry" onClick={onRetry}>
                  Reload
                </button>
              </>
            )}
          </p>
          <div className="desk-grid">
            {model && LISTED.filter((id) => id !== 'daily' || model.daily).map((id) => (
              <button type="button" className="desk-card" key={id} onClick={(e) => open(id, e.currentTarget)}>
                <span className="desk-card-title">{model.labels[id].title}</span>
                <span className="desk-card-line">{model.labels[id].line}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="desk-top">
        {error && (
          <p className="desk-error" role="alert">
            {error}{' '}
            <button type="button" className="desk-retry" onClick={onRetry}>
              Try again
            </button>
          </p>
        )}
        {saveFailed && (
          <p className="desk-error" role="alert">
            That did not save. Try again.
          </p>
        )}
      </div>
      {!model && !error && (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center p-6">
          <Skeleton className="h-[70%] w-[min(92%,760px)]" />
          <span className="sr-only">Loading your desk</span>
        </div>
      )}
      {model && !note && (
        <div className="desk-keys">
          {LISTED.filter((id) => id !== 'daily' || model.daily).map((id) => (
            <button type="button" key={id} onClick={(e) => open(id, e.currentTarget)}>
              {`${model.labels[id].title}, ${model.labels[id].line}`}
            </button>
          ))}
        </div>
      )}
      {model && !note && playground && !openId && (
        <>
          {!hintGone && <p className="desk-hint">Drag to look around</p>}
          <div className="desk-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => handleRef.current?.zoomBy(1.5)}>
              +
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => handleRef.current?.zoomBy(1 / 1.5)}>
              -
            </button>
          </div>
          <div className="desk-chips">
            {CHIPS.filter(({ id }) => id !== 'daily' || model.daily).map(({ id, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={flownTo === id}
                onClick={() => {
                  setFlownTo(id);
                  void handleRef.current?.flyTo(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      {model && openId && (
        <aside className="desk-panel" aria-label={`${model.labels[openId].title} panel`}>
          <header className="desk-panel-head">
            <h2 className="desk-panel-title" ref={headingRef} tabIndex={-1}>{model.labels[openId].title}</h2>
            <button type="button" className="desk-close" onClick={close}>
              Back to desk
            </button>
          </header>
          <div className="desk-panel-body">
            <DeskPanel
              key={openId}
              id={openId}
              model={model}
              write={write}
              onOpenObject={(id) => open(id)}
              onOpenCalendar={note ? undefined : openCalendar}
            />
          </div>
        </aside>
      )}
    </section>
  );
}

export default function DeskView() {
  const [attempt, setAttempt] = useState(0);
  return <DeskStage key={attempt} onRetry={() => setAttempt((n) => n + 1)} />;
}
