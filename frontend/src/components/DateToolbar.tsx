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
  views: readonly { id: T; label: string }[];
  view: T;
  onView: (id: T) => void;
  extra?: ReactNode;
  trailing?: ReactNode;
  prevLabel?: string;
  nextLabel?: string;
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
}: Props<T>) {
  return (
    <div className="date-toolbar mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <div className="flex items-center gap-1.5">
        <Button variant="outline" size="icon" className="dt-ctl dt-square" aria-label={prevLabel} onClick={onPrev}>
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <Button variant="outline" size="icon" className="dt-ctl dt-square" aria-label={nextLabel} onClick={onNext}>
          <ChevronRight size={16} aria-hidden />
        </Button>
      </div>
      <span className="min-w-[12ch] text-[15px] font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Button variant="outline" className="dt-ctl" onClick={onToday}>
          Today
        </Button>
        {extra}
        <SegmentedControl label="View" options={views} value={view} onChange={onView} size="toolbar" />
      </div>
      {trailing && <div className="ml-auto flex items-center">{trailing}</div>}
    </div>
  );
}
