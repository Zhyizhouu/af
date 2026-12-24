import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import type { DayRangeRow, DayTypeRow } from '../../data/db';
import { addRange, editRange, endRange, NORMAL } from '../../data/dayTypes';
import { firstOpenDay, listEvaluations } from '../../data/evaluations';
import { addDaysToKey, dayFromKey } from '../habits/time';

interface Props {
  initialStart: string;
  today: string;
  types: DayTypeRow[];
  ranges: DayRangeRow[];
  onChanged: () => void;
  onClose: () => void;
}

const shortDay = (key: string) =>
  dayFromKey(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function DayRangeDialog({ initialStart, today, types, ranges, onChanged, onClose }: Props) {
  const live = types.filter((t) => !t.deleted).sort((a, b) => a.sortOrder - b.sortOrder);
  const [firstOpen, setFirstOpen] = useState(today);
  const blank = () => {
    const start = initialStart < firstOpen ? firstOpen : initialStart;
    return { typeId: live[0]?.id ?? NORMAL, start, end: start };
  };
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const coming = ranges
    .filter((r) => !r.deleted && r.end >= firstOpen)
    .sort((a, b) => a.start.localeCompare(b.start) || a.createdAt - b.createdAt);
  const nameOf = (typeId: string) => types.find((t) => t.id === typeId)?.name ?? 'Normal';

  useEffect(() => {
    void listEvaluations().then((saved) => {
      const next = firstOpenDay(today, saved);
      setFirstOpen(next);
      setForm((f) => (f.start < next ? { ...f, start: next, end: f.end < next ? next : f.end } : f));
    });
  }, [today]);

  const run = async (action: (open: string) => Promise<unknown>) => {
    try {
      await action(firstOpenDay(today, await listEvaluations()));
      setError('');
      setEditing(null);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save.');
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run((open) => (editing ? editRange(editing, form, open) : addRange(form, open)));
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-[15px] font-semibold">Set days</DialogTitle>
          <DialogDescription className="text-[13px]">
            Marked days use that type&apos;s daily list. Past days cannot be changed.
          </DialogDescription>
        </DialogHeader>
        {firstOpen > today && (
          <p className="text-xs text-muted-foreground">
            Days through {shortDay(addDaysToKey(firstOpen, -1))} are locked by a saved evaluation.
          </p>
        )}
        <form className="grid gap-3" onSubmit={submit} noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs text-muted-foreground">
              First day
              <Input type="date" min={firstOpen} value={form.start} className="min-h-11 text-foreground sm:min-h-9"
                onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end < e.target.value ? e.target.value : form.end })} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Last day
              <Input type="date" min={form.start || firstOpen} value={form.end} className="min-h-11 text-foreground sm:min-h-9"
                onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </label>
          </div>
          <Select value={form.typeId} onValueChange={(typeId) => setForm({ ...form, typeId })}>
            <SelectTrigger aria-label="Day type" className="min-h-11 w-full sm:min-h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NORMAL}>Normal</SelectItem>
              {live.map((type) => (
                <SelectItem key={type.id} value={type.id}>{type.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <DialogFooter>
            {editing && (
              <Button type="button" variant="ghost" onClick={() => { setEditing(null); setForm(blank()); setError(''); }}>
                Cancel edit
              </Button>
            )}
            <Button type="submit">{editing ? 'Save days' : 'Add days'}</Button>
          </DialogFooter>
        </form>
        {coming.length > 0 && (
          <ul aria-label="Current and coming days" className="m-0 list-none p-0">
            {coming.map((range) => {
              const span = range.start === range.end ? shortDay(range.start) : `${shortDay(range.start)} to ${shortDay(range.end)}`;
              const label = `${nameOf(range.typeId)}, ${span}`;
              return (
                <li key={range.id} className="flex items-center gap-2 border-t border-border py-1.5 text-[13px]">
                  <span className="min-w-0 flex-1">{label}</span>
                  <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-8" aria-label={`Edit ${label}`}
                    onClick={() => {
                      setEditing(range.id);
                      setForm({ typeId: range.typeId, start: range.start < firstOpen ? firstOpen : range.start, end: range.end });
                      setError('');
                    }}>
                    Edit
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-8" aria-label={`Remove ${label}`}
                    onClick={() => void run((open) => endRange(range.id, open))}>
                    Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
