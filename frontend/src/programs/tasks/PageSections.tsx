import { useCallback, useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { EmptyState } from '../../components/ui/empty-state';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import type { TaskPageRow, TaskPropertyRow, TaskSectionRow, TaskStepRow } from '../../data/db';
import { LIMITS } from '../../data/limits';
import { isDoneOption, optionOfPage, statusPropertyOf } from './roles';
import { SectionTrack } from './SectionTrack';
import { SwipeTickRow } from './SessionSteps';
import {
  addSection,
  addStep,
  allSectionsDone,
  deleteSection,
  deleteStep,
  editStep,
  listSections,
  listSteps,
  moveSection,
  moveStep,
  renameSection,
  sectionProgress,
  toggleStep,
} from './sections';
import { savePageValue } from './store';

const fieldCls =
  'w-full min-w-0 rounded-[4px] border border-transparent bg-transparent px-2 py-1 outline-none placeholder:text-muted-foreground hover:border-border focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

function InlineText({
  value,
  label,
  placeholder,
  className,
  fieldRef,
  onCommit,
  onEmpty,
}: {
  value: string;
  label: string;
  placeholder: string;
  className?: string;
  fieldRef: (el: HTMLInputElement | null) => void;
  onCommit: (text: string) => void;
  onEmpty?: () => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const text = draft.trim();
    if (!text) {
      setDraft(value);
      if (!value.trim()) onEmpty?.();
    }
    else if (text !== value) onCommit(text);
  };
  return (
    <input
      ref={fieldRef}
      aria-label={label}
      placeholder={placeholder}
      maxLength={LIMITS.label}
      value={draft}
      className={cn(fieldCls, className)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
  rename?: boolean;
}

function RowMenu({ label, items, onRename }: { label: string; items: MenuItem[]; onRename?: () => void }) {
  const renaming = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={label}>
          <MoreHorizontal size={16} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (!renaming.current) return;
          renaming.current = false;
          event.preventDefault();
          onRename?.();
        }}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            disabled={item.disabled}
            variant={item.destructive ? 'destructive' : undefined}
            onSelect={() => {
              if (item.rename) renaming.current = true;
              else item.onSelect();
            }}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PageSections({
  page,
  properties,
  onChange,
}: {
  page: TaskPageRow;
  properties: TaskPropertyRow[];
  onChange: () => void;
}) {
  const [sections, setSections] = useState<TaskSectionRow[]>([]);
  const [steps, setSteps] = useState<TaskStepRow[]>([]);
  const [prompt, setPrompt] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const pendingFocus = useRef<string | null>(null);

  const status = statusPropertyOf(properties);
  const doneOption = status?.options.find((option) => isDoneOption(status, option));
  const isDone = !!status && isDoneOption(status, optionOfPage(status, page));

  const load = useCallback(async () => {
    const [nextSections, nextSteps] = await Promise.all([listSections(page.id), listSteps(page.id)]);
    setSections(nextSections);
    setSteps(nextSteps);
  }, [page.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const field = fields.current.get(id);
    if (!field) return;
    pendingFocus.current = null;
    field.focus();
    field.select();
  });

  const act = async (action: () => Promise<unknown>, afterToggle = false) => {
    await action();
    await load();
    if (afterToggle) setPrompt(!isDone && (await allSectionsDone(page.id)));
    onChange();
  };

  const markDone = async () => {
    if (!status || !doneOption) return;
    setPrompt(false);
    await savePageValue(page.id, status.id, doneOption.id);
    onChange();
  };

  const track = sections.map((section) => ({
    section,
    ...sectionProgress(steps.filter((step) => step.sectionId === section.id)),
  }));

  const setField = (id: string) => (el: HTMLInputElement | null) => {
    if (el) fields.current.set(id, el);
    else fields.current.delete(id);
  };

  return (
    <section aria-label="Sections" className="mb-6 rounded-md border border-border bg-card p-5">
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold">Sections</h3>
      </div>

      {prompt && !isDone && doneOption && (
        <div
          role="status"
          className="mb-3.5 flex flex-wrap items-center gap-2 rounded-[4px] border border-border bg-primary/[0.07] px-3 py-2 text-[13px]"
        >
          <span className="mr-auto">Every section is done. Mark this task as Done?</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPrompt(false)}>
            Not yet
          </Button>
          <Button type="button" size="sm" onClick={() => void markDone()}>
            Mark as Done
          </Button>
        </div>
      )}

      {sections.length === 0 ? (
        <EmptyState className="m-0 mb-3.5 text-[13px]">No sections yet. Add one to plan this task in parts.</EmptyState>
      ) : (
        <div className="mb-3.5">
          <SectionTrack progress={track} />
        </div>
      )}

      {track.map(({ section, done, total }, si) => {
        const rows = steps.filter((step) => step.sectionId === section.id);
        return (
          <div key={section.id} className="border-b border-border py-3 first:pt-0">
            <div className="mb-1 flex items-center gap-1">
              <InlineText
                value={section.title}
                label={`Section ${si + 1} title`}
                placeholder="Section title"
                className="text-[15px] font-semibold"
                fieldRef={setField(section.id)}
                onCommit={(text) => void act(() => renameSection(section.id, text))}
                onEmpty={() => void act(() => deleteSection(section.id))}
              />
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {done}/{total}
              </span>
              {confirming === section.id ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      setConfirming(null);
                      void act(() => deleteSection(section.id));
                    }}
                  >
                    Delete section
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <RowMenu
                  label={`Actions for section ${section.title}`}
                  onRename={() => fields.current.get(section.id)?.focus()}
                  items={[
                    { label: 'Rename', rename: true, onSelect: () => undefined },
                    {
                      label: 'Move up',
                      disabled: si === 0,
                      onSelect: () => void act(() => moveSection(section.id, -1)),
                    },
                    {
                      label: 'Move down',
                      disabled: si === sections.length - 1,
                      onSelect: () => void act(() => moveSection(section.id, 1)),
                    },
                    { label: 'Delete section', destructive: true, onSelect: () => setConfirming(section.id) },
                  ]}
                />
              )}
            </div>

            {rows.map((step, at) => (
              <SwipeTickRow
                key={step.id}
                checked={step.checked}
                onChange={() => void act(() => toggleStep(step.id), true)}
                className="flex items-center gap-1 py-0.5"
              >
                <Checkbox
                  variant="tick"
                  className="mx-1.5"
                  checked={step.checked}
                  aria-label={`Done: ${step.text || 'step'}`}
                  onCheckedChange={() => void act(() => toggleStep(step.id), true)}
                />
                <InlineText
                  value={step.text}
                  label={`Step ${at + 1} of ${section.title}`}
                  placeholder="New step"
                  className={cn('text-[13px]', step.checked && 'is-done-text')}
                  fieldRef={setField(step.id)}
                  onCommit={(text) => void act(() => editStep(step.id, text))}
                  onEmpty={() => void act(() => deleteStep(step.id))}
                />
                <RowMenu
                  label={`Actions for step ${step.text || at + 1}`}
                  items={[
                    {
                      label: 'Move up',
                      disabled: at === 0,
                      onSelect: () => void act(() => moveStep(step.id, -1)),
                    },
                    {
                      label: 'Move down',
                      disabled: at === rows.length - 1,
                      onSelect: () => void act(() => moveStep(step.id, 1)),
                    },
                    { label: 'Delete', destructive: true, onSelect: () => void act(() => deleteStep(step.id)) },
                  ]}
                />
              </SwipeTickRow>
            ))}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1"
              onClick={() =>
                void act(async () => {
                  pendingFocus.current = (await addStep(page.id, section.id, '')).id;
                })
              }
            >
              <Plus size={16} aria-hidden />
              Add step
            </Button>
          </div>
        );
      })}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(sections.length > 0 && 'mt-3.5')}
        onClick={() =>
          void act(async () => {
            pendingFocus.current = (await addSection(page.id, 'Untitled')).id;
          })
        }
      >
        <Plus size={16} aria-hidden />
        Add section
      </Button>
    </section>
  );
}
