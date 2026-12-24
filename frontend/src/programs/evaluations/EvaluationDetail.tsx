import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useSession } from '../../app/session';
import { Button } from '../../components/ui/button';
import { CharCount } from '../../components/ui/char-count';
import { HoldButton } from '../../components/ui/hold-button';
import { useToast } from '../../components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import type { EvaluationRow } from '../../data/db';
import { getEvaluation, saveEvaluation } from '../../data/evaluations';
import { LIMITS } from '../../data/limits';
import { versionFor } from '../../data/lists';
import { evaluationId, periodLabel, type EvaluationKind } from '../../data/periods';
import { dayFromKey, jakartaClock, jakartaOffsetMs } from '../habits/time';
import { GymCard } from './GymCard';
import { PeriodChart } from './PeriodChart';
import { WeekGrid } from './WeekGrid';

export const kindName: Record<EvaluationKind, string> = { week: 'Weekly', month: 'Monthly', year: 'Yearly' };

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function savedStamp(ms: number): string {
  const d = new Date(ms + jakartaOffsetMs);
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${jakartaClock(ms)}`;
}

export function dayText(key: string): string {
  const d = dayFromKey(key);
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

interface Props {
  kind: EvaluationKind;
  start: string;
  end: string;
  today: string;
  firstDay: string;
  onBack: () => void;
}

const heading = 'text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground';
const panel = 'rounded-md border border-border bg-card p-5';

export function EvaluationDetail({ kind, start, end, today, firstDay, onBack }: Props) {
  const { revision, requestSync } = useSession();
  const { toast } = useToast();
  const id = evaluationId(kind, end);
  const draftKey = `af.evalDraft:${id}`;
  const [saved, setSaved] = useState<EvaluationRow | undefined>();
  const [prompts, setPrompts] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');

  const load = useCallback(async () => {
    const row = await getEvaluation(id);
    if (row && row.savedAt > 0) {
      setSaved(row);
      setPrompts(row.prompts);
      setAnswers(row.answers);
    } else {
      setSaved(undefined);
      const version = await versionFor('prompts', end);
      const list = (version?.sections ?? []).flatMap((s) => s.items.map((item) => item.label));
      let draft: string[] = [];
      try {
        draft = JSON.parse(sessionStorage.getItem(draftKey) ?? '[]') as string[];
      } catch {
        draft = [];
      }
      setPrompts(list);
      setAnswers(list.map((_, i) => (typeof draft[i] === 'string' ? draft[i]! : '')));
    }
    setReady(true);
  }, [id, end, draftKey]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const edit = (i: number, value: string) => {
    const next = answers.map((a, n) => (n === i ? value : a));
    setAnswers(next);
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(next));
    } catch {
      return;
    }
  };

  const save = async () => {
    setBusy(true);
    setSaveError('');
    try {
      await saveEvaluation({ kind, start, end, prompts, answers });
      sessionStorage.removeItem(draftKey);
      requestSync();
      setConfirming(false);
      await load();
    } catch {
      const row = await getEvaluation(id).catch(() => undefined);
      if (row && row.savedAt > 0) {
        setConfirming(false);
        setNotice('Already saved on another device.');
        toast({ text: 'Already saved on another device.' });
        await load();
      } else {
        setSaveError('Could not save. Try again.');
        toast({ text: 'Could not save. Try again.', tone: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
      </div>
      <div className="flex flex-col gap-3.5">
        <div>
          <h2 className="text-[15px] font-semibold">{kindName[kind]} evaluation</h2>
          <p className="text-xs text-muted-foreground">{periodLabel(kind, start, end)}</p>
        </div>
        <section className={panel}>
          <h2 className="mb-3.5 text-[15px] font-semibold">Checklist results</h2>
          <PeriodChart kind={kind} start={start} end={end} today={today} firstDay={firstDay} reloadKey={revision} />
        </section>
        {kind === 'week' && (
          <section className={panel}>
            <h2 className="mb-3.5 text-[15px] font-semibold">By item</h2>
            <WeekGrid start={start} today={today} firstDay={firstDay} />
          </section>
        )}
        {ready && <GymCard start={start} end={end} today={today} saved={saved} reloadKey={revision} />}
        <section className={panel}>
          <h2 className="mb-3.5 text-[15px] font-semibold">Reflection</h2>
          {ready && saved && (
            <>
              {prompts.map((prompt, i) => (
                <div key={prompt + i} className="border-b border-border py-2 last:border-b-0">
                  <div className={heading}>{prompt}</div>
                  <p className="mt-1 whitespace-pre-wrap text-[13px]">{answers[i] ?? ''}</p>
                </div>
              ))}
              <p className="mt-3.5 text-xs text-muted-foreground">
                Saved {savedStamp(saved.savedAt)}. Saved evaluations cannot be changed.
              </p>
            </>
          )}
          {notice && <p className="mb-3.5 text-xs text-muted-foreground">{notice}</p>}
          {ready && !saved && (
            <div className="flex flex-col gap-3.5">
              {prompts.map((prompt, i) => (
                <div key={prompt + i} className="flex flex-col gap-1.5">
                  <label htmlFor={`${draftKey}:${i}`} className={heading}>
                    {prompt}
                  </label>
                  <textarea
                    id={`${draftKey}:${i}`}
                    rows={4}
                    maxLength={LIMITS.answer}
                    value={answers[i] ?? ''}
                    onChange={(e) => edit(i, e.target.value)}
                    className="w-full resize-y rounded-[4px] border border-input bg-card px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  />
                  <CharCount length={(answers[i] ?? '').length} max={LIMITS.answer} className="self-end" />
                </div>
              ))}
              <div>
                <Button disabled={!answers.some((a) => a.trim() !== '')} onClick={() => setConfirming(true)}>
                  Save evaluation
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save and lock?</DialogTitle>
            <DialogDescription>
              Saving locks your answers and every day from {dayText(start)} to {dayText(end)} for good. You can't change them later.
            </DialogDescription>
          </DialogHeader>
          <p aria-live="polite" className="text-xs text-muted-foreground">
            {saveError}
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep writing
            </Button>
            <HoldButton action="save and lock" variant="default" disabled={busy} onConfirm={() => void save()} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
