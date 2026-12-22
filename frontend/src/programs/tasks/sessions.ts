import { db, type CalendarEventRow, type TaskSectionRow, type TaskStepRow } from '../../data/db';
import { listSections, listSteps, sectionProgress, type SectionProgress } from './sections';

export async function sessionsForTask(taskId: string): Promise<CalendarEventRow[]> {
  const rows = await db().calendarEvents.filter((row) => !row.deleted && row.taskId === taskId).toArray();
  return rows.sort((a, b) => a.start - b.start);
}

export async function sessionAt(now: number): Promise<CalendarEventRow | undefined> {
  const rows = await db()
    .calendarEvents.filter((row) => !row.deleted && !!row.taskId && row.start <= now && now < row.end)
    .toArray();
  return rows.sort((a, b) => a.start - b.start)[0];
}

export interface SessionSection {
  section: TaskSectionRow;
  steps: TaskStepRow[];
  progress: SectionProgress;
}

export async function sessionSteps(event: CalendarEventRow): Promise<SessionSection[]> {
  if (!event.taskId) return [];
  const picked = new Set(event.sectionIds ?? []);
  const [sections, steps] = await Promise.all([listSections(event.taskId), listSteps(event.taskId)]);
  return sections
    .filter((section) => picked.has(section.id))
    .map((section) => {
      const own = steps.filter((step) => step.sectionId === section.id);
      return { section, steps: own, progress: sectionProgress(own) };
    });
}
