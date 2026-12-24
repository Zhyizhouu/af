import { useEffect, useState } from 'react';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useSession } from '../../app/session';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { useToast } from '../../components/ui/toast';
import type { DayTypeRow } from '../../data/db';
import { isDayEditable } from '../../data/dailyChecks';
import { addRange, listDayTypes, loadDayData, NORMAL, typeIdAt } from '../../data/dayTypes';
import { firstOpenDay, listEvaluations } from '../../data/evaluations';
import { addDaysToKey } from '../habits/time';
import { DailyList, useJakartaToday } from './DailyList';

type Choice = 'today' | 'yesterday';

export function DailyScreen() {
  const { revision, requestSync } = useSession();
  const { toast } = useToast();
  const today = useJakartaToday();
  const [choice, setChoice] = useState<Choice>('today');
  const [editable, setEditable] = useState(true);
  const day = choice === 'today' ? today : addDaysToKey(today, -1);
  const [types, setTypes] = useState<DayTypeRow[]>([]);
  const [todayType, setTodayType] = useState(NORMAL);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void Promise.all([listDayTypes(), loadDayData()]).then(([live, { ranges }]) => {
      setTypes(live);
      setTodayType(typeIdAt(ranges, today));
    });
  }, [today, revision, tick]);

  const changeToday = async (typeId: string) => {
    try {
      await addRange({ typeId, start: today, end: today }, firstOpenDay(today, await listEvaluations()));
      requestSync();
    } catch (error) {
      toast({ text: error instanceof Error ? error.message : 'Could not change today.' });
    }
    setTick((n) => n + 1);
  };

  useEffect(() => {
    void listEvaluations().then((saved) => setEditable(isDayEditable(day, today, saved)));
  }, [day, today, revision]);

  return (
    <div className="page px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Day"
          size="toolbar"
          value={choice}
          onChange={setChoice}
          options={[
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
          ]}
        />
        <span className="page__spacer" />
        {!editable && (
          <span
            className="text-xs text-muted-foreground"
            title="Days lock at the end of the next day, or when an evaluation covering them is saved."
          >
            Locked
          </span>
        )}
        {choice === 'today' && editable && types.length > 0 && (
          <Select value={todayType} onValueChange={(id) => void changeToday(id)}>
            <SelectTrigger aria-label="Change today" className="min-h-11 md:min-h-9">
              <span className="text-muted-foreground">Change today:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NORMAL}>Normal</SelectItem>
              {types.map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  {type.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <DailyList day={day} reloadKey={tick} />
    </div>
  );
}
