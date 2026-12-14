import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import { SegmentedControl } from './SegmentedControl';
import './DateToolbar.css';

type Props<T extends string> = {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  views: readonly { id: T; label: string; title?: string }[];
  view: T;
  onView: (id: T) => void;
  extra?: ReactNode;
  trailing?: ReactNode;
  prevLabel?: string;
  nextLabel?: string;
  /** One slim row for phones: the views move into a native select. */
  compact?: boolean;
};

export function DateToolbar<T extends string>({
  label,
  onPrev,
  onNext,
  onToday,
  views,
  view,
  onView,
  extra,
  trailing,
  prevLabel = 'Previous',
  nextLabel = 'Next',
  compact = false,
}: Props<T>) {
  if (compact) {
    return (
      <div className="date-toolbar date-toolbar--compact mb-3 flex items-center gap-1.5">
        <div className="flex min-w-0 flex-1 items-center">
          <Button variant="ghost" size="icon" className="dt-ctl dt-chev" aria-label={prevLabel} onClick={onPrev}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
          <span className="min-w-0 truncate text-[15px] font-semibold">{label}</span>
          <Button variant="ghost" size="icon" className="dt-ctl dt-chev" aria-label={nextLabel} onClick={onNext}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        </div>
        <select
          aria-label="View"
          className="dt-ctl dt-select"
          value={view}
          onChange={(event) => onView(event.target.value as T)}
        >
          {views.map((option) => (
            <option key={option.id} value={option.id}>
              {option.title ?? option.label}
            </option>
          ))}
        </select>
        <Button variant="outline" className="dt-ctl" onClick={onToday}>
          Today
        </Button>
        {trailing}
      </div>
    );
  }
  return (
    <div className="date-toolbar mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <div className="dt-nav flex items-center gap-1.5">
        <Button variant="outline" size="icon" className="dt-ctl dt-square" aria-label={prevLabel} onClick={onPrev}>
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <Button variant="outline" size="icon" className="dt-ctl dt-square" aria-label={nextLabel} onClick={onNext}>
          <ChevronRight size={16} aria-hidden />
        </Button>
      </div>
      <span className="dt-label min-w-[12ch] text-[15px] font-medium">{label}</span>
      <div className="dt-mid flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Button variant="outline" className="dt-ctl dt-today" onClick={onToday}>
          Today
        </Button>
        {extra && <div className="dt-side flex items-center">{extra}</div>}
        <SegmentedControl label="View" options={views} value={view} onChange={onView} size="toolbar" />
      </div>
      {trailing && <div className="dt-side ml-auto flex items-center">{trailing}</div>}
    </div>
  );
}
