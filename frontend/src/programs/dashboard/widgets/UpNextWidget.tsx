import { clock, dayStamp } from '../../../data/format';
import { entryColour } from '../../calendar/categories';
import { useAgenda } from '../AgendaContext';
import { useCategories } from './useCategories';
import { NextSlip } from '../upnext/NextSlip';
import { noteLine, pickNextUp } from '../upnext/nextUp';
import { useNow } from '../upnext/useNow';

export function UpNextWidget() {
  const entries = useAgenda();
  const categories = useCategories();

  const now = useNow();
  // Forward-looking, so a session marked finished drops out even if its time
  // has not passed — "up next" is what is still owed.
  const upNext = entries
    .filter((entry) => !entry.finished && entry.end >= now)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const { current, next } = pickNextUp(entries, now);
  const shown = current ?? next;
  const rest = upNext.filter((entry) => entry !== shown).slice(0, 4);

  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Up next</h2>
        <span className="text-xs text-muted-foreground">{upNext.length}</span>
      </div>

      <NextSlip variant="widget" />

      {rest.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rest.map((entry) => {
            const note = noteLine(entry);
            return (
              <li key={entry.id} className="flex min-w-0 items-center gap-3">
                <span className="w-[92px] shrink-0 text-xs text-muted-foreground [font-variant-numeric:tabular-nums]">
                  {entry.allDay ? 'all day' : `${dayStamp.format(entry.start)} ${clock.format(entry.start)}`}
                </span>
                <span
                  className="h-7 w-1 shrink-0 rounded-sm"
                  style={{ background: entryColour(entry, categories) }}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{entry.title}</span>
                  {note && <span className="truncate text-xs text-[var(--c-ink-3)]">{note}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
