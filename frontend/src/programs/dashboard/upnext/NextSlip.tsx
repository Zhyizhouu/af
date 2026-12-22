import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AgendaEntry } from '../../../data/agenda';
import { clock } from '../../../data/format';
import { entryColour } from '../../calendar/categories';
import { useAgenda } from '../AgendaContext';
import { useCategories } from '../widgets/useCategories';
import { countdown, noteLine, pickNextUp } from './nextUp';
import { useNow } from './useNow';
import './nextSlip.css';

interface View {
  entry: AgendaEntry;
  then: AgendaEntry | null;
}

const PHASES = ['a-arrive', 'a-live', 'a-stamp', 'a-tear-flat'];
const isLive = (entry: AgendaEntry, at: Date) =>
  entry.start.getTime() <= at.getTime() && at.getTime() < entry.end.getTime();

export function NextSlip({ variant }: { variant: 'strip' | 'widget' }) {
  const entries = useAgenda();
  const categories = useCategories();
  const now = useNow();

  const pick = useMemo(() => pickNextUp(entries, now), [entries, now]);
  const shown = pick.current ?? pick.next;
  const target = useMemo<View | null>(() => (shown ? { entry: shown, then: pick.then } : null), [shown, pick.then]);

  const [view, setView] = useState<View | null>(null);
  const [handing, setHanding] = useState(false);
  const [rolling, setRolling] = useState<string | null>(null);

  const root = useRef<HTMLAnchorElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const targetRef = useRef<View | null>(target);
  const viewRef = useRef<View | null>(null);
  const handingRef = useRef(false);
  const frozen = useRef(now);
  const prevLive = useRef<{ id: string; live: boolean } | null>(null);
  const prevNum = useRef<{ id: string; num: string } | null>(null);
  targetRef.current = target;
  if (!handing) frozen.current = now;

  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };
  const restart = (...add: string[]) => {
    const el = root.current;
    if (!el) return;
    el.classList.remove(...PHASES);
    void el.offsetWidth;
    el.classList.add(...add);
  };

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  useLayoutEffect(() => {
    if (handingRef.current) return;
    const cur = viewRef.current;
    const show = (next: View | null) => {
      viewRef.current = next;
      setView(next);
    };
    const handover = () => {
      handingRef.current = true;
      setHanding(true);
      restart('a-stamp');
      later(() => root.current?.classList.add('a-tear-flat'), 300);
      later(() => {
        handingRef.current = false;
        setHanding(false);
        const next = targetRef.current;
        show(next);
        restart(...(next ? ['a-arrive'] : []));
      }, 620);
    };
    if (!target) {
      if (cur) handover();
    } else if (!cur) {
      show(target);
      restart('a-arrive');
    } else if (cur.entry.id === target.entry.id) {
      show(target);
    } else {
      handover();
    }
  }, [target]);

  const at = handing ? frozen.current : now;
  const live = view ? isLive(view.entry, at) : false;
  const count = view ? countdown(view.entry, at, live) : null;

  useLayoutEffect(() => {
    if (!view) {
      prevLive.current = null;
      return;
    }
    const before = prevLive.current;
    prevLive.current = { id: view.entry.id, live };
    if (before && before.id === view.entry.id && !before.live && live && !handingRef.current) restart('a-live');
  }, [view, live]);

  const num = count?.num ?? null;
  useLayoutEffect(() => {
    if (!view || num === null) {
      prevNum.current = null;
      return;
    }
    const before = prevNum.current;
    prevNum.current = { id: view.entry.id, num };
    if (before && before.id === view.entry.id && before.num !== num) {
      setRolling(before.num);
      later(() => setRolling(null), 380);
    }
  }, [view, num]);

  const note = view ? noteLine(view.entry) : '';
  const label = view && count
    ? `${count.lead}: ${view.entry.title}, ${note || 'no note'}, ${count.pre} ${count.num} ${count.post}`
        .replace(/\s+/g, ' ')
        .trim()
    : 'Nothing else today';
  const range = view
    ? view.entry.end.getTime() > view.entry.start.getTime()
      ? `${clock.format(view.entry.start)} to ${clock.format(view.entry.end)}`
      : clock.format(view.entry.start)
    : '';
  const elapsed = view && live
    ? Math.min(1, Math.max(0, (at.getTime() - view.entry.start.getTime()) / (view.entry.end.getTime() - view.entry.start.getTime())))
    : 0;

  const counter = count && (
    <div className="count stag">
      {count.pre && <span className="pre unit">{count.pre}</span>}
      <span className="num">
        {rolling !== null && <span key={`out-${rolling}`} className="out">{rolling}</span>}
        <span key={count.num} className={rolling !== null ? 'in' : undefined}>{count.num}</span>
      </span>
      {count.post && <span className="post unit">{count.post}</span>}
    </div>
  );

  const lead = (
    <div className={`lead stag${variant === 'widget' ? ' body' : ''}`}>
      {view && <span className="dot" style={{ background: entryColour(view.entry, categories) }} aria-hidden />}
      {count ? count.lead : 'Nothing else today'}
    </div>
  );

  return (
    <Link
      to="/calendar"
      ref={root}
      className={`slip slip--${variant}`}
      data-live={live}
      data-empty={!view}
      aria-label={label}
    >
      <span className="wash" />
      <span className="rule" />
      <span className="elapsed" style={{ width: `${elapsed * 100}%` }} />
      {view && count ? (
        variant === 'strip' ? (
          <>
            <div className="when-col when stag">{range}</div>
            <div className="info body">
              <div className="row stag">
                <span className="title">{view.entry.title}</span>
                {note && <span className="note">{note}</span>}
              </div>
              {view.then && (
                <div className="then stag">
                  Then {view.then.title} at {clock.format(view.then.start)}
                </div>
              )}
            </div>
            <div className="side body">{counter}</div>
          </>
        ) : (
          <>
            {lead}
            <div className="title stag">{view.entry.title}</div>
            {note && <div className="note stag">{note}</div>}
            {counter}
          </>
        )
      ) : (
        <div className="info">{lead}</div>
      )}
      <span className="stamp" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" className="size-3.5" aria-hidden="true">
          <path
            d="M3.5 8.5l3 3 6-7"
            pathLength={1}
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </Link>
  );
}
