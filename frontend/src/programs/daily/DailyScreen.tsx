import { useEffect, useState } from 'react';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useSession } from '../../app/session';
import { isDayEditable } from '../../data/dailyChecks';
import { listEvaluations } from '../../data/evaluations';
import { addDaysToKey } from '../habits/time';
import { DailyList, useJakartaToday } from './DailyList';

type Choice = 'today' | 'yesterday';

export function DailyScreen() {
  const { revision } = useSession();
  const today = useJakartaToday();
  const [choice, setChoice] = useState<Choice>('today');
  const [editable, setEditable] = useState(true);
  const day = choice === 'today' ? today : addDaysToKey(today, -1);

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
      </div>
      <DailyList day={day} />
    </div>
  );
}
