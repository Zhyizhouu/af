import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import {
  Calendar,
  CircleDot,
  Hash,
  Link2,
  ListChecks,
  Maximize2,
  Minimize2,
  Settings,
  SquareCheck,
  Type,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { clock, dayStamp } from '../../data/format';
import { listSections } from './sections';
import { sessionsForTask } from './sessions';
import { Input } from '../../components/ui/input';
import type { TaskPageIcon, TaskPageRow, TaskPropertyRow, TaskPropertyType } from '../../data/db';
import { tintStyle, toneColor } from '../../data/tones';
import { dateValueFromKey, dateValueKey } from './dateValue';
import { IconPicker } from './IconPicker';
import { PageBody } from './PageBody';
import { PageSections } from './PageSections';
import { PageSteps } from './PageSteps';
import { deletePage, findPriorityProperty, savePageField, savePageValue } from './store';

function blurOnEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.currentTarget.blur();
}

/**
 * One page's detail: icon, title, and one field per active property.
 *
 * `mode` swaps the outer container (side-peek vs. fullscreen) — the content
 * itself never changes, so this is one component, not two.
 */
export function PageDetail({
  page,
  properties,
  mode,
  onClose,
  onFullscreen,
  onExitFullscreen,
  onChange,
}: {
  page: TaskPageRow;
  properties: TaskPropertyRow[];
  mode: 'peek' | 'fullscreen';
  onClose: () => void;
  onFullscreen: () => void;
  onExitFullscreen: () => void;
  onChange: () => void;
}) {
  const [title, setTitle] = useState(page.title);
  const titleDraft = useRef(page.title);
  const titleSaved = useRef(page.title);
  const flushCtx = useRef({ id: page.id, onChange });
  flushCtx.current = { id: page.id, onChange };
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // A different page opened into the same still-mounted detail view (side-peek
  // to side-peek without a close in between) — resync the local title draft.
  useEffect(() => {
    setTitle(page.title);
    titleDraft.current = page.title;
    titleSaved.current = page.title;
  }, [page.id, page.title]);

  useEffect(() => {
    setShowSettings(false);
    setConfirmingDelete(false);
  }, [page.id]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && mode === 'peek') {
        event.preventDefault();
        onFullscreen();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        // Steps back one level at a time, matching how Escape conventionally
        // backs out rather than discarding more than the last press implied.
        if (mode === 'fullscreen') onExitFullscreen();
        else onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mode, onFullscreen, onExitFullscreen, onClose]);

  const commitTitle = () => {
    const draft = titleDraft.current;
    if (!draft.trim() || draft === titleSaved.current) return;
    titleSaved.current = draft;
    const { id, onChange: notify } = flushCtx.current;
    void savePageField(id, { title: draft }).then(notify);
  };

  useEffect(() => commitTitle, []);

  const priorityId = findPriorityProperty(properties)?.id;

  const setValue = (propertyId: string, value: unknown) => {
    void savePageValue(page.id, propertyId, value).then(onChange);
  };

  const pickIcon = (icon: TaskPageIcon) => {
    setShowIconPicker(false);
    void savePageField(page.id, { icon }).then(onChange);
  };

  const runDelete = () => {
    void deletePage(page.id).then(() => {
      onChange();
      onClose();
    });
  };

  const content = (
    <>
      <div className="tsk__detail-head">
        <button
          type="button"
          className="tsk__detail-icon raised"
          aria-label="Change icon"
          onClick={() => setShowIconPicker(true)}
        >
          {page.icon?.kind === 'upload' ? (
            <img src={page.icon.value} alt="" className="tsk__detail-icon-img" />
          ) : (
            (page.icon?.value ?? '▢')
          )}
        </button>
        <input
          className="tsk__detail-title"
          value={title}
          onChange={(event) => {
            titleDraft.current = event.target.value;
            setTitle(event.target.value);
          }}
          onBlur={commitTitle}
          onKeyDown={blurOnEnter}
        />
        <div className="tsk__detail-actions">
          {mode === 'peek' ? (
            <button
              type="button"
              className="tsk__icon-btn raised"
              aria-label="Enter fullscreen"
              title="Enter fullscreen"
              onClick={onFullscreen}
            >
              <Maximize2 size={15} aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              className="tsk__icon-btn raised"
              aria-label="Exit fullscreen"
              title="Exit fullscreen"
              onClick={onExitFullscreen}
            >
              <Minimize2 size={15} aria-hidden />
            </button>
          )}
          <div className="tsk__detail-settings">
            <button
              type="button"
              className="tsk__icon-btn raised"
              aria-label="Page settings"
              title="Page settings"
              onClick={() => setShowSettings((open) => !open)}
            >
              <Settings size={15} aria-hidden />
            </button>
            {showSettings && (
              <div className="tsk__detail-settings-menu surface-3d rounded-xl" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowSettings(false);
                    setShowIconPicker(true);
                  }}
                >
                  Change icon
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="tsk__detail-settings-danger"
                  onClick={() => (confirmingDelete ? runDelete() : setConfirmingDelete(true))}
                >
                  {confirmingDelete ? 'Really delete?' : 'Delete page'}
                </button>
              </div>
            )}
          </div>
          {mode === 'peek' && (
            <button
              type="button"
              className="tsk__icon-btn raised"
              aria-label="Close"
              title="Close"
              onClick={onClose}
            >
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div className="tsk__detail-fields">
        {properties.map((property) => (
          <div key={property.id} className="tsk__field">
            <span className="tsk__field-label">
              <PropertyTypeIcon type={property.type} />
              {property.name}
            </span>
            <PropertyValueInput
              key={`${page.id}:${property.id}`}
              property={property}
              required={property.type === 'status' || property.id === priorityId}
              value={page.values[property.id]}
              onChange={(value) => setValue(property.id, value)}
            />
          </div>
        ))}
      </div>

      <PageSections key={`sections:${page.id}`} page={page} properties={properties} onChange={onChange} />

      <PageSessions key={`sessions:${page.id}`} taskId={page.id} />

      <PageSteps key={page.id} page={page} onChange={onChange} />

      <PageBody page={page} onChange={onChange} />

      {showIconPicker && (
        <IconPicker current={page.icon ?? undefined} onPick={pickIcon} onClose={() => setShowIconPicker(false)} />
      )}
    </>
  );

  if (mode === 'fullscreen') {
    return (
      <div className="tsk__full">
        <div className="tsk__full-bar">
          <span className="font-sans text-[12px] text-muted-foreground">
            Task Tracker <span className="text-subtle-foreground">/</span> {page.title || 'Untitled'}
          </span>
        </div>
        <div className="tsk__full-body">{content}</div>
      </div>
    );
  }

  return (
    <div className="tsk__peek-overlay" onClick={onClose}>
      <div className="tsk__peek surface-3d" onClick={(event) => event.stopPropagation()}>
        {content}
      </div>
    </div>
  );
}

function PropertyTypeIcon({ type }: { type: TaskPropertyType }) {
  switch (type) {
    case 'text':
      return <Type size={13} aria-hidden />;
    case 'number':
      return <Hash size={13} aria-hidden />;
    case 'select':
      return <CircleDot size={13} aria-hidden />;
    case 'multiSelect':
      return <ListChecks size={13} aria-hidden />;
    case 'status':
      return <CircleDot size={13} aria-hidden />;
    case 'date':
      return <Calendar size={13} aria-hidden />;
    case 'checkbox':
      return <SquareCheck size={13} aria-hidden />;
    case 'url':
      return <Link2 size={13} aria-hidden />;
  }
}

function PropertyValueInput({
  property,
  required,
  value,
  onChange,
}: {
  property: TaskPropertyRow;
  required: boolean;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  switch (property.type) {
    case 'text':
      return (
        <DraftInput
          className="inset-field rounded-[10px]"
          saved={typeof value === 'string' ? value : ''}
          onCommit={onChange}
        />
      );

    case 'url':
      return (
        <DraftInput
          className="af-mono inset-field rounded-[10px]"
          saved={typeof value === 'string' ? value : ''}
          onCommit={onChange}
        />
      );

    case 'number':
      return (
        <DraftInput
          type="number"
          className="af-mono inset-field rounded-[10px]"
          saved={typeof value === 'number' ? String(value) : ''}
          onCommit={(text) => onChange(text === '' ? null : Number(text))}
        />
      );

    case 'date': {
      const iso = typeof value === 'number' ? dateValueKey(value) : '';
      return (
        <DraftInput
          type="date"
          className="inset-field rounded-[10px]"
          saved={iso}
          onCommit={(text) => onChange(text ? dateValueFromKey(text) : null)}
        />
      );
    }

    case 'checkbox':
      return (
        <Checkbox
          checked={Boolean(value)}
          aria-label={property.name}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
      );

    case 'select':
    case 'status':
      return (
        <div className="tsk__option-picker">
          {value == null && <span className="tsk__field-empty">Empty</span>}
          {property.options.map((option) => {
            const active = value === option.id;
            const color = toneColor(option.toneIndex);
            return (
              <button
                key={option.id}
                type="button"
                className={`tsk__option tsk__pill${active ? ' is-active glow-active' : ''}`}
                style={tintStyle(color)}
                onClick={() => {
                  if (active && required) return;
                  onChange(active ? null : option.id);
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      );

    case 'multiSelect': {
      const selected = new Set(Array.isArray(value) ? (value as unknown[]).map(String) : []);
      return (
        <div className="tsk__option-picker">
          {selected.size === 0 && <span className="tsk__field-empty">Empty</span>}
          {property.options.map((option) => {
            const active = selected.has(option.id);
            const color = toneColor(option.toneIndex);
            return (
              <button
                key={option.id}
                type="button"
                className={`tsk__option tsk__pill${active ? ' is-active glow-active' : ''}`}
                style={tintStyle(color)}
                onClick={() => {
                  const next = new Set(selected);
                  if (next.has(option.id)) next.delete(option.id);
                  else next.add(option.id);
                  onChange([...next]);
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      );
    }
  }
}

function DraftInput({
  saved,
  onCommit,
  type,
  className,
}: {
  saved: string;
  onCommit: (text: string) => void;
  type?: string;
  className?: string;
}) {
  const [shown, setShown] = useState(saved);
  const draft = useRef(saved);
  const savedRef = useRef(saved);
  const dirty = useRef(false);
  const focused = useRef(false);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  savedRef.current = saved;

  const flush = () => {
    if (!dirty.current) return;
    dirty.current = false;
    if (draft.current !== savedRef.current) commitRef.current(draft.current);
  };

  useEffect(() => {
    if (focused.current || dirty.current) return;
    draft.current = saved;
    setShown(saved);
  }, [saved]);

  useEffect(() => flush, []);

  return (
    <Input
      type={type}
      className={className}
      placeholder="Empty"
      value={shown}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(event) => {
        dirty.current = true;
        draft.current = event.target.value;
        setShown(event.target.value);
      }}
      onKeyDown={blurOnEnter}
      onBlur={() => {
        focused.current = false;
        if (dirty.current) flush();
        else {
          draft.current = savedRef.current;
          setShown(savedRef.current);
        }
      }}
    />
  );
}

function PageSessions({ taskId }: { taskId: string }) {
  return useInRouterContext() ? <ScheduleSession taskId={taskId} /> : null;
}

function ScheduleSession({ taskId }: { taskId: string }) {
  const navigate = useNavigate();
  const [upcoming, setUpcoming] = useState<{ id: string; when: string; names: string }[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [rows, sections] = await Promise.all([sessionsForTask(taskId), listSections(taskId)]);
      if (cancelled) return;
      const now = Date.now();
      setUpcoming(
        rows
          .filter((row) => row.end > now)
          .map((row) => ({
            id: row.id,
            when: `${dayStamp.format(new Date(row.start))}, ${clock.format(new Date(row.start))}`,
            names: (row.sectionIds ?? [])
              .map((id) => sections.find((section) => section.id === id)?.title)
              .filter(Boolean)
              .join(', '),
          })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  return (
    <div className="mb-3.5 flex flex-col gap-2">
      <div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate('/calendar', { state: { newSession: { taskId } } })}
        >
          Schedule session
        </Button>
      </div>
      {upcoming.length > 0 && (
        <ul aria-label="Upcoming sessions" className="m-0 list-none p-0">
          {upcoming.map((item) => (
            <li key={item.id} className="flex items-baseline gap-2 border-b border-border py-1.5 text-[13px] last:border-b-0">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{item.when}</span>
              <span className="min-w-0 flex-1 truncate">{item.names || 'No sections'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
