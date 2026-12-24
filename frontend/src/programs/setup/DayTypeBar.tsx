import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { SegmentedControl } from '../../components/SegmentedControl';
import type { DayTypeRow } from '../../data/db';
import { deleteDayType, NORMAL, saveDayType } from '../../data/dayTypes';
import { firstOpenDay, listEvaluations } from '../../data/evaluations';
import { LIMITS } from '../../data/limits';
import { jakartaDayKey } from '../habits/time';

interface Props {
  types: DayTypeRow[];
  value: string;
  onChoose: (id: string) => void;
  onChanged: () => void;
}

export function DayTypeBar({ types, value, onChoose, onChanged }: Props) {
  const [mode, setMode] = useState<'new' | 'rename' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const current = types.find((t) => t.id === value);

  const open = (next: 'new' | 'rename' | 'delete') => {
    setName(next === 'rename' ? (current?.name ?? '') : '');
    setError('');
    setMode(next);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const row = await saveDayType({ id: mode === 'rename' ? current?.id : undefined, name });
      setMode(null);
      onChanged();
      if (mode === 'new') onChoose(row.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save.');
    }
  };

  const remove = async () => {
    await deleteDayType(value, firstOpenDay(jakartaDayKey(), await listEvaluations()));
    setMode(null);
    onChanged();
  };

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2">
      <div className="max-w-full overflow-x-auto">
        <SegmentedControl
          label="Day type"
          options={[{ id: NORMAL, label: 'Normal' }, ...types.map((t) => ({ id: t.id, label: t.name }))]}
          value={value}
          onChange={onChoose}
        />
      </div>
      <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-8" onClick={() => open('new')}>
        <Plus size={16} aria-hidden />
        New
      </Button>
      {current && (
        <>
          <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-8" onClick={() => open('rename')}>
            Rename
          </Button>
          <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-8" onClick={() => open('delete')}>
            Delete
          </Button>
        </>
      )}

      <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent>
          {mode === 'delete' ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[15px] font-semibold">Delete {current?.name}?</DialogTitle>
                <DialogDescription className="text-[13px]">
                  Today and coming days go back to Normal. Past days keep their list.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
                <Button type="button" variant="destructive" onClick={() => void remove()}>Delete type</Button>
              </DialogFooter>
            </>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => void save(e)}>
              <DialogHeader>
                <DialogTitle className="text-[15px] font-semibold">{mode === 'new' ? 'New day type' : 'Rename day type'}</DialogTitle>
                <DialogDescription className="text-[13px]">A day type has its own daily list.</DialogDescription>
              </DialogHeader>
              <Input aria-label="Name" value={name} maxLength={LIMITS.typeName} onChange={(e) => setName(e.target.value)} />
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
                <Button type="submit" disabled={!name.trim()}>{mode === 'new' ? 'Create' : 'Rename'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
