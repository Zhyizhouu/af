import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { useToast } from '../../components/ui/toast';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useSession } from '../../app/session';
import { db, type DayTypeRow, type ListSection, type ListVersionRow } from '../../data/db';
import { listDayTypes, listForType, NORMAL } from '../../data/dayTypes';
import { saveListVersion, versionFor } from '../../data/lists';
import { jakartaDayKey } from '../habits/time';
import { DayTypeBar } from './DayTypeBar';
import { cleanSections, emptySection, ListEditor } from './ListEditor';

const adminLists = [
  { id: 'daily', label: 'Daily' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'proctor:UAP', label: 'UAP' },
  { id: 'proctor:UAS', label: 'UAS' },
] as const;

const clone = (sections: ListSection[]): ListSection[] => structuredClone(sections);
const caption = 'text-xs text-muted-foreground';
const count = (v: ListVersionRow): number => v.sections.reduce((n, s) => n + s.items.length, 0);

const longDate = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function SetupScreen() {
  const { admin, revision, requestSync } = useSession();
  const { toast } = useToast();
  const today = jakartaDayKey();
  const options = useMemo(() => (admin ? adminLists : adminLists.slice(2)), [admin]);
  const [tab, setTab] = useState<string>(options[0]!.id);
  const [typeId, setTypeId] = useState(NORMAL);
  const [types, setTypes] = useState<DayTypeRow[]>([]);
  const [typesTick, setTypesTick] = useState(0);
  const [inherited, setInherited] = useState(false);
  const list = tab === 'daily' ? listForType(typeId) : tab;
  const latest = useRef(0);
  const [base, setBase] = useState<ListVersionRow | undefined>();
  const [draft, setDraft] = useState<ListSection[]>([]);
  const [versions, setVersions] = useState<ListVersionRow[]>([]);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const shown = useRef<{ base: ListVersionRow | undefined; draft: ListSection[] } | null>(null);
  const loadedList = useRef<string | null>(null);
  const forceDraft = useRef(false);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    const own = await versionFor(list, today);
    const fallback = !own && list.startsWith('daily:');
    const version = fallback ? await versionFor('daily', today) : own;
    const rows = await db().listVersions.where('list').equals(list).filter((r) => !r.deleted).toArray();
    if (ticket !== latest.current) return;
    setInherited(fallback);
    const sections = version ? clone(version.sections) : [];
    const initial = list === 'prompts' && sections.length === 0 ? [emptySection('Prompts')] : sections;
    const prev = shown.current;
    const untouched =
      !prev ||
      loadedList.current !== list ||
      forceDraft.current ||
      JSON.stringify(cleanSections(prev.draft)) === JSON.stringify(cleanSections(prev.base?.sections ?? []));
    forceDraft.current = false;
    loadedList.current = list;
    setBase(version);
    if (untouched) setDraft(initial);
    setVersions(rows.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.updatedAt - a.updatedAt));
  }, [list, today]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  useEffect(() => {
    void listDayTypes().then((next) => {
      setTypes(next);
      setTypeId((current) => (current === NORMAL || next.some((t) => t.id === current) ? current : NORMAL));
    });
  }, [revision, typesTick]);

  useEffect(() => {
    shown.current = { base, draft };
  }, [base, draft]);

  const dirty = useMemo(
    () => JSON.stringify(cleanSections(draft)) !== JSON.stringify(cleanSections(base?.sections ?? [])),
    [draft, base],
  );
  const twoStep = tab === 'daily' || tab === 'prompts';

  const commit = async (scope: 'onward' | 'day') => {
    setAsking(false);
    await saveListVersion(list, cleanSections(draft), scope, today);
    requestSync();
    forceDraft.current = true;
    await load();
    toast({ text: 'Saved.' });
  };

  const guard = (go: () => void) => {
    if (dirty) setPending(() => go);
    else go();
  };
  const choose = (id: string) => {
    if (id !== tab) guard(() => setTab(id));
  };
  const chooseType = (id: string) => {
    if (id !== typeId) guard(() => setTypeId(id));
  };
  const typesChanged = () => {
    setTypesTick((n) => n + 1);
    requestSync();
  };

  const inEffect = inherited
    ? 'Same as Normal until you save changes'
    : !base
    ? 'No items yet'
    : base.scope === 'day'
      ? 'Today only'
      : base.effectiveFrom === '2000-01-01'
        ? 'In effect since the start'
        : `In effect since ${longDate(base.effectiveFrom)}`;

  return (
    <div className="page px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SegmentedControl label="List" options={options} value={tab} onChange={choose} />
        <span className="ml-auto" />
        {dirty && (
          <Button type="button" variant="ghost" onClick={() => setDraft(base ? clone(base.sections) : list === 'prompts' ? [emptySection('Prompts')] : [])}>
            Discard
          </Button>
        )}
        <Button type="button" disabled={!dirty} onClick={() => (twoStep ? setAsking(true) : void commit('onward'))}>
          Save
        </Button>
      </div>

      {tab === 'daily' && <DayTypeBar types={types} value={typeId} onChoose={chooseType} onChanged={typesChanged} />}

      <div className="mb-3.5 flex flex-col gap-1">
        {base ? <p className={caption}>{inEffect}</p> : <EmptyState>{inEffect}</EmptyState>}
        {list.startsWith('proctor:') && (
          <p className={caption}>New sessions use this list. Sessions already created keep theirs.</p>
        )}
        {twoStep && (
          <p className={caption}>
            Saving asks whether the change holds from today onward or for today only. Earlier days keep the list they had.
          </p>
        )}
      </div>

      <ListEditor list={tab} sections={draft} onChange={setDraft} />

      <section className="mt-3.5 rounded-md border border-border bg-card p-5">
        <h2 className="mb-3.5 text-[15px] font-semibold">Earlier versions</h2>
        {versions.length === 0 && <p className={caption}>No versions yet</p>}
        {versions.map((v) => (
          <div key={v.id} className="flex items-center gap-3 border-b border-border py-2 text-[13px] last:border-b-0">
            {v.effectiveFrom === '2000-01-01' ? (
              <span className="w-24">From the start</span>
            ) : (
              <span className="af-mono w-24 font-mono">{v.effectiveFrom}</span>
            )}
            <span className="flex-1">{v.scope === 'day' ? 'That day only' : 'From this day on'}</span>
            <span className="text-xs text-muted-foreground">{count(v)} {count(v) === 1 ? 'item' : 'items'}</span>
          </div>
        ))}
      </section>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold">Apply from today onward?</DialogTitle>
            <DialogDescription className="text-[13px]">
              Yes keeps this list for today and every day after. Today only changes just today; tomorrow goes back to the current list.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            <Button type="button" variant="outline" onClick={() => void commit('day')}>Today only</Button>
            <Button type="button" onClick={() => void commit('onward')}>From today onward</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold">Discard your changes?</DialogTitle>
            <DialogDescription className="text-[13px]">Your edits to this list have not been saved.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPending(null)}>Keep editing</Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                pending?.();
                setPending(null);
              }}
            >
              Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
