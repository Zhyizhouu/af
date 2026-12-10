import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { ChunkErrorBoundary } from '../../components/ChunkErrorBoundary';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useSession } from '../../app/session';
import type { DashboardLayout } from '../../data/db';
import {
  autoArrange,
  hideWidget,
  moveWidget,
  resizeAt,
  setHeight,
  showWidget,
  visibleIds,
  type DropTarget,
} from './layout';
import { widgetCatalogFor } from './widgets/registry';
import { useDashboardDrag } from './widgets/useDashboardDrag';
import { useHeightPin, useRowResize } from './widgets/useDashboardResize';
import { AgendaProvider } from './AgendaContext';
import { NextSlip } from './upnext/NextSlip';
import { PhoneTiles } from './phone/PhoneTiles';
import { useIsMobile } from '../../hooks/use-mobile';
import { WidgetFrame } from './widgets/WidgetFrame';
import { WidgetPicker } from './widgets/WidgetPicker';
import './dashboard.css';

const loadDesk = () => lazy(() => import('./desk/DeskView'));

type View = 'desk' | 'widgets';
const VIEW_KEY = 'af.dashboard.view';
const views: { id: View; label: string }[] = [
  { id: 'desk', label: 'Desk' },
  { id: 'widgets', label: 'Widgets' },
];

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'widgets' ? 'widgets' : 'desk';
  } catch {
    return 'desk';
  }
}

/** The dashboard: the Ledger Desk or the widget grid, remembered per device. */
export function DashboardScreen() {
  const [view, setView] = useState<View>(readView);
  const [attempt, setAttempt] = useState(0);
  const DeskView = useMemo(() => loadDesk(), [attempt]);
  const mobile = useIsMobile();

  const choose = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      return;
    }
  };

  return (
    <div className="page dash p-6! px-8! max-[720px]:p-4! font-sans text-foreground">
      <div className="dash__head">
        <SegmentedControl
          label="Dashboard view"
          options={views}
          value={view}
          onChange={choose}
        />
      </div>
      {view === 'desk' ? (
        <>
          <AgendaProvider>
            <NextSlip variant="strip" />
          </AgendaProvider>
          <ChunkErrorBoundary
            message="The desk could not load."
            fallbackLabel="Use widgets"
            onFallback={() => choose('widgets')}
            onRetry={() => setAttempt((n) => n + 1)}
          >
            <Suspense
              fallback={
                <p role="status" className="dash__loading">
                  Loading your desk
                </p>
              }
            >
              <DeskView />
            </Suspense>
          </ChunkErrorBoundary>
        </>
      ) : (
        <AgendaProvider>
          {mobile ? <PhoneTiles /> : <DashboardGrid />}
        </AgendaProvider>
      )}
    </div>
  );
}

/**
 * The widget grid: rows and columns the account arranges itself.
 *
 * The layout model is Notion's: a widget dropped on a row's middle joins it
 * as a column, dropped near a row's edge becomes a row of its own, and the
 * dividers between columns trade width continuously. Every arrangement is
 * reachable and none of them can come out broken, because `layout.ts` holds
 * the two invariants (a row's widths sum to 100, and no row sits empty)
 * rather than the interaction constraining what the pointer is allowed to do.
 *
 * It lives in `settings.dashboard` (`app/session.tsx`), synced like
 * everything else. Applications are widgets here too (`widgetCatalogFor`'s
 * `app:<slug>` entries), independent of Profile's "Displayed Applications"
 * header setting; the two lists don't read each other.
 */
function DashboardGrid() {
  const { admin, settings, updateSettings } = useSession();
  const [showAdd, setShowAdd] = useState(false);
  const grid = useRef<HTMLDivElement>(null);

  const catalog = useMemo(() => widgetCatalogFor(admin), [admin]);

  /** Whatever is on the grid right now, described for `autoArrange`. */
  const entriesFor = useCallback(
    (ids: readonly string[]) =>
      ids
        .map((id) => catalog.find((widget) => widget.id === id))
        .filter((widget): widget is (typeof catalog)[number] => Boolean(widget))
        .map((widget) => ({ id: widget.id, app: widget.app, rank: widget.rank, kind: widget.kind })),
    [catalog],
  );

  // Seeded on first read rather than in `session.tsx`, like `seedDefaultProperties`.
  // A widget the catalog has grown since the last save is appended in its own row.
  const layout = useMemo(() => {
    const stored = settings.dashboard;
    // A first-time account gets the same arrangement "Auto-adjust" would
    // produce, so the default and the tidy-up never disagree about what
    // good looks like.
    if (stored.rows.length === 0 && stored.hidden.length === 0) {
      return autoArrange(
        catalog.map((widget) => ({ id: widget.id, app: widget.app, rank: widget.rank, kind: widget.kind })),
      );
    }
    const known = new Set([...visibleIds(stored), ...stored.hidden]);
    const missing = catalog.filter((widget) => !known.has(widget.id));
    return missing.reduce((current, widget) => showWidget(current, widget.id), stored);
  }, [settings.dashboard, catalog]);

  const write = useCallback(
    (next: DashboardLayout) => void updateSettings({ dashboard: next }),
    [updateSettings],
  );

  // The drag and resize hooks re-run their pointer-listener effects whenever
  // the callback they were handed changes identity, so these read the live
  // layout through a ref rather than closing over it; otherwise every
  // pointermove would rebuild the listeners it is being delivered through.
  const latest = useRef(layout);
  latest.current = layout;

  const onDrop = useCallback(
    (id: string, target: DropTarget) => write(moveWidget(latest.current, id, target)),
    [write],
  );
  const onResize = useCallback(
    (row: number, divider: number, basis: number) => write(resizeAt(latest.current, row, divider, basis)),
    [write],
  );
  const onPin = useCallback(
    (id: string, height: number) => write(setHeight(latest.current, id, height)),
    [write],
  );

  const drag = useDashboardDrag(grid, onDrop);
  const rowResize = useRowResize(onResize);
  const heightPin = useHeightPin(onPin);

  // What is actually on screen right now: the stored layout with whichever
  // gesture is mid-flight applied over the top of it.
  const rendered = useMemo(() => {
    let current = layout;
    if (rowResize.live) {
      current = resizeAt(current, rowResize.live.row, rowResize.live.divider, rowResize.live.basis);
    }
    if (heightPin.live) current = setHeight(current, heightPin.live.id, heightPin.live.height);
    return current;
  }, [layout, rowResize.live, heightPin.live]);

  return (
    <>
      <div className="dash__bar">
        <span className="page__spacer" />
        <Button
          variant="outline"
          title="Rearrange every widget into a tidy layout"
          onClick={() => write(autoArrange(entriesFor(visibleIds(layout)), layout.hidden))}
        >
          Auto-adjust
        </Button>
        <Button onClick={() => setShowAdd(true)}>
          <Plus size={16} aria-hidden />
          Add widgets
        </Button>
      </div>

      <div className="dash__grid" ref={grid}>
        {rendered.rows.map((row, rowIndex) => (
          <div className="dash__row" data-row-index={rowIndex} key={row.widgets.map((w) => w.id).join('+')}>
            {row.widgets.map((placement, columnIndex) => {
              const entry = catalog.find((candidate) => candidate.id === placement.id);
              if (!entry) return null;
              const Widget = entry.Component;
              return [
                columnIndex > 0 && (
                  <button
                    key={`${placement.id}-divider`}
                    type="button"
                    className="dash__divider group/divider appearance-none border-0 bg-transparent p-0"
                    aria-label="Drag to resize columns"
                    title="Drag to resize"
                    onPointerDown={rowResize.startResize(
                      rowIndex,
                      columnIndex - 1,
                      row.widgets[columnIndex - 1]!.basis,
                    )}
                  >
                    <span className="pointer-events-none absolute top-2 bottom-2 left-1.5 w-[2px] rounded-full bg-[var(--c-line-strong)] transition-colors group-hover/divider:bg-[var(--c-accent)] group-active/divider:bg-[var(--c-accent)]" />
                  </button>
                ),
                <WidgetFrame
                  key={placement.id}
                  id={placement.id}
                  title={entry.label}
                  appTile={entry.app}
                  basis={placement.basis}
                  height={placement.height}
                  isDragging={drag.dragId === placement.id}
                  dragOffset={drag.dragId === placement.id ? drag.offset : { x: 0, y: 0 }}
                  onDragStart={drag.startDrag(placement.id)}
                  onPinStart={heightPin.startPin(placement.id)}
                  onUnpin={() => write(setHeight(layout, placement.id, null))}
                  onHide={() => write(hideWidget(layout, placement.id))}
                >
                  <Widget program={entry.program} />
                </WidgetFrame>,
              ];
            })}
          </div>
        ))}

        {drag.indicator && (
          <span
            className="dash__drop"
            style={{
              left: drag.indicator.x,
              top: drag.indicator.y,
              width: drag.indicator.width,
              height: drag.indicator.height,
            }}
          />
        )}
      </div>

      {showAdd && (
        <WidgetPicker
          hidden={layout.hidden}
          catalog={catalog}
          onShow={(id) => write(showWidget(layout, id))}
          onClose={() => setShowAdd(false)}
        />
      )}
    </>
  );
}
