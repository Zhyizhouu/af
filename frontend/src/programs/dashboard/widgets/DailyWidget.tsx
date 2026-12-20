import { Link } from 'react-router-dom';
import { DailyList, useJakartaToday } from '../../daily/DailyList';

export function DailyWidget() {
  const today = useJakartaToday();

  return (
    <div className="flex h-full flex-col gap-3.5">
      <h2 className="text-[15px] font-semibold">Daily Checklists</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <DailyList day={today} compact />
      </div>
      <Link to="/daily" className="text-xs text-muted-foreground hover:text-foreground">
        Open Daily Checklists
      </Link>
    </div>
  );
}
