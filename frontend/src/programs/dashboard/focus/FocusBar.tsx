import { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../../components/ui/sheet';
import { useSession } from '../../../app/session';
import { db, type CalendarEventRow } from '../../../data/db';
import { useIsMobile } from '../../../hooks/use-mobile';
import { SectionTrack } from '../../tasks/SectionTrack';
import { SessionPanel, trackOf, useSessionSections } from '../../tasks/SessionSteps';
import { sessionAt } from '../../tasks/sessions';
import { useNow } from '../upnext/useNow';

export function FocusBar() {
  const now = useNow();
  const { revision } = useSession();
  const mobile = useIsMobile();
  const [event, setEvent] = useState<CalendarEventRow | null>(null);
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState(false);
  const { sections, toggle } = useSessionSections(event);
  const at = now.getTime();

  useEffect(() => {
    let cancelled = false;
    void sessionAt(at).then((row) => {
      if (cancelled) return;
      setEvent((prev) => (prev?.id === row?.id && prev?.updatedAt === row?.updatedAt ? prev : (row ?? null)));
    });
    return () => {
      cancelled = true;
    };
  }, [at, revision]);

  const taskId = event?.taskId;
  useEffect(() => {
    if (!taskId) {
      setTitle('');
      return;
    }
    let cancelled = false;
    void db()
      .taskPages.get(taskId)
      .then((page) => {
        if (!cancelled) setTitle(page?.title ?? '');
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  if (!event) return null;

  const done = sections.reduce((sum, entry) => sum + entry.progress.done, 0);
  const total = sections.reduce((sum, entry) => sum + entry.progress.total, 0);

  return (
    <>
      <div
        role="region"
        aria-label="Focus session"
        className="mb-3.5 flex h-10 items-center gap-3 rounded-md border border-border bg-card px-3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
      >
        <span className="min-w-0 truncate text-[13px] font-semibold">{title || event.title}</span>
        <div className="min-w-0 flex-1">
          <SectionTrack progress={trackOf(sections)} compact />
        </div>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {done}/{total}
        </span>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Open
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={mobile ? 'bottom' : 'right'} className="overflow-y-auto p-5">
          <SheetHeader className="p-0">
            <SheetTitle className="text-[15px] font-semibold">{title || event.title}</SheetTitle>
            <SheetDescription className="sr-only">Steps for this focus session</SheetDescription>
          </SheetHeader>
          <SessionPanel sections={sections} onToggle={(id) => void toggle(id)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
