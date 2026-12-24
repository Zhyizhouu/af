import { useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import type { ListSection } from '../../data/db';
import { LIMITS } from '../../data/limits';
import { CharCount } from '../../components/ui/char-count';
import { newItemId, newSectionId } from '../../data/lists';

export const emptySection = (title = ''): ListSection => ({ id: newSectionId(), title, items: [], notes: [] });

export function cleanSections(sections: ListSection[]): ListSection[] {
  return sections
    .map((s) => ({
      ...s,
      title: s.title.trim(),
      items: s.items.map((i) => ({ ...i, label: i.label.trim() })).filter((i) => i.label),
      notes: s.notes.map((n) => n.trim()).filter(Boolean),
    }))
    .filter((s) => s.title || s.items.length);
}

const move = <T,>(rows: T[], index: number, by: number): T[] => {
  const to = index + by;
  if (to < 0 || to >= rows.length) return rows;
  const next = rows.slice();
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
};

const head = 'text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground';
const rowCls = 'flex items-start gap-1 border-b border-border py-2 last:border-b-0';

const fieldCls =
  'block w-full resize-none rounded-[4px] border border-transparent! bg-transparent! px-2 py-1 text-[13px] outline-none [field-sizing:content] placeholder:text-muted-foreground hover:border-border! focus-visible:border-ring! focus-visible:ring-[3px] focus-visible:ring-ring/50';

const nativeGrow = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

function Field({ className = '', ...props }: ComponentProps<'textarea'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (nativeGrow || !el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit);
  return <textarea ref={ref} rows={1} className={`${fieldCls} ${className}`} onInput={fit} {...props} />;
}

interface MenuProps {
  label: string;
  upLabel?: string;
  downLabel?: string;
  deleteLabel: string;
  atStart?: boolean;
  atEnd?: boolean;
  onUp?: () => void;
  onDown?: () => void;
  onDelete: () => void;
}

function RowMenu({ label, upLabel, downLabel, deleteLabel, atStart, atEnd, onUp, onDown, onDelete }: MenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label}>
          <MoreHorizontal size={16} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onUp && (
          <DropdownMenuItem disabled={atStart} onSelect={onUp}>
            {upLabel}
          </DropdownMenuItem>
        )}
        {onDown && (
          <DropdownMenuItem disabled={atEnd} onSelect={onDown}>
            {downLabel}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          {deleteLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ');

function onEnter(event: KeyboardEvent, action: () => void) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  action();
}

type Props = {
  list: string;
  sections: ListSection[];
  onChange: (sections: ListSection[]) => void;
};

export function ListEditor({ list, sections, onChange }: Props) {
  const prompts = list === 'prompts';
  const daily = list === 'daily';
  const set = (i: number, patch: Partial<ListSection>) =>
    onChange(sections.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const added = useRef<string>(undefined);
  const addItem = (i: number, at: number) => {
    const id = newItemId();
    added.current = id;
    const items = sections[i]!.items;
    set(i, { items: [...items.slice(0, at), { id, label: '' }, ...items.slice(at)] });
  };

  return (
    <div className="flex flex-col gap-3.5">
      {sections.map((section, si) => (
        <section key={section.id} className="rounded-md border border-border bg-card p-5">
          <div className="mb-3.5 flex items-start gap-1">
            {prompts ? (
              <h2 className="flex-1 text-[15px] font-semibold">Prompts</h2>
            ) : (
              <>
                <Field
                  aria-label={`Section ${si + 1} title`}
                  className="flex-1 text-[15px]! font-semibold"
                  maxLength={LIMITS.title}
                  placeholder="Section title"
                  value={section.title}
                  onChange={(e) => set(si, { title: oneLine(e.target.value) })}
                  onKeyDown={(e) =>
                    onEnter(e, () => {
                      const first = e.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-item]');
                      if (first) first.focus();
                      else addItem(si, 0);
                    })
                  }
                />
                <CharCount length={section.title.length} max={LIMITS.title} className="mt-2 shrink-0" />
                <RowMenu
                  label={`Actions for section ${section.title || si + 1}`}
                  upLabel="Move section up"
                  downLabel="Move section down"
                  deleteLabel="Delete section"
                  atStart={si === 0}
                  atEnd={si === sections.length - 1}
                  onUp={() => onChange(move(sections, si, -1))}
                  onDown={() => onChange(move(sections, si, 1))}
                  onDelete={() => onChange(sections.filter((_, k) => k !== si))}
                />
              </>
            )}
          </div>

          <div>
            {section.items.map((item, ii) => {
              const name = item.label || `item ${ii + 1}`;
              return (
                <div key={item.id} className={rowCls}>
                  <Field
                    aria-label={`Item ${ii + 1} in ${section.title || 'section'}`}
                    maxLength={LIMITS.label}
                    className="flex-1"
                    value={item.label}
                    data-item
                    autoFocus={item.id === added.current}
                    onFocus={() => {
                      added.current = undefined;
                    }}
                    onChange={(e) => {
                      const label = prompts ? e.target.value : oneLine(e.target.value);
                      set(si, { items: section.items.map((x, k) => (k === ii ? { ...x, label } : x)) });
                    }}
                    onKeyDown={(e) => {
                      if (prompts) return;
                      onEnter(e, () => {
                        if (item.label.trim()) addItem(si, ii + 1);
                      });
                    }}
                  />
                  <CharCount length={item.label.length} max={LIMITS.label} className="shrink-0" />
                  <RowMenu
                    label={`Actions for ${name}`}
                    upLabel="Move up"
                    downLabel="Move down"
                    deleteLabel="Delete"
                    atStart={ii === 0}
                    atEnd={ii === section.items.length - 1}
                    onUp={() => set(si, { items: move(section.items, ii, -1) })}
                    onDown={() => set(si, { items: move(section.items, ii, 1) })}
                    onDelete={() => set(si, { items: section.items.filter((_, k) => k !== ii) })}
                  />
                </div>
              );
            })}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => addItem(si, section.items.length)}
          >
            <Plus size={16} aria-hidden />
            Add item
          </Button>

          {daily && (
            <div className="mt-3.5">
              <div className={`${head} mb-1`}>Notes</div>
              {section.notes.map((note, ni) => (
                <div key={ni} className={rowCls}>
                  <Field
                    aria-label={`Note ${ni + 1} in ${section.title || 'section'}`}
                    maxLength={LIMITS.note}
                    className="flex-1"
                    value={note}
                    onChange={(e) => set(si, { notes: section.notes.map((x, k) => (k === ni ? e.target.value : x)) })}
                  />
                  <CharCount length={note.length} max={LIMITS.note} className="shrink-0" />
                  <RowMenu
                    label={`Actions for note ${ni + 1}`}
                    deleteLabel="Delete"
                    onDelete={() => set(si, { notes: section.notes.filter((_, k) => k !== ni) })}
                  />
                </div>
              ))}
              <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => set(si, { notes: [...section.notes, ''] })}>
                <Plus size={16} aria-hidden />
                Add note
              </Button>
            </div>
          )}
        </section>
      ))}
      {!prompts && (
        <div>
          <Button type="button" variant="outline" onClick={() => onChange([...sections, emptySection()])}>
            <Plus size={16} aria-hidden />
            Add section
          </Button>
        </div>
      )}
    </div>
  );
}
