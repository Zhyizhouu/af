import type { ComponentType } from 'react';
import { programs, type Program } from '../../../app/programs';
import { AppWidget } from './AppWidget';
import { DailyWidget } from './DailyWidget';
import { CompletionWidget } from './CompletionWidget';
import { HabitsWidget } from './HabitsWidget';
import { TasksWidget } from './TasksWidget';
import { TodayWidget } from './TodayWidget';
import { TodoWidget } from './TodoWidget';
import { UpNextWidget } from './UpNextWidget';
import { CompletionStatWidget, EventsStatWidget, HabitsStatWidget, TasksStatWidget } from './StatWidgets';
import { TaskStatusWidget } from './TaskStatusWidget';

export interface DashboardWidget {
  id: string;
  label: string;
  /** Stable across renders. An app launcher is `AppWidget` with its program
   *  passed as a prop, so one component type serves every tile and a tile is
   *  never remounted when the catalog is rebuilt. */
  Component: ComponentType<{ program?: Program }>;
  /** Handed to `Component` for an app launcher; absent for functional widgets. */
  program?: Program;
  /** App-launcher widgets default smaller — a tile, not a content panel. */
  app: boolean;
  /** Running order for the seed and for "Auto-adjust". Lower comes first. */
  rank: number;
  kind?: 'app' | 'stat' | 'panel';
  requiresAdmin?: boolean;
}

const functionalWidgets: readonly DashboardWidget[] = [
  { id: 'stat:habits', label: 'Habits today', Component: HabitsStatWidget, app: false, rank: 1, kind: 'stat' },
  { id: 'stat:tasks', label: 'Tasks due this week', Component: TasksStatWidget, app: false, rank: 2, kind: 'stat' },
  { id: 'stat:events', label: 'Events today', Component: EventsStatWidget, app: false, rank: 3, kind: 'stat' },
  { id: 'stat:completion', label: '7-day completion', Component: CompletionStatWidget, app: false, rank: 4, kind: 'stat' },
  { id: 'completion', label: 'Habit completion', Component: CompletionWidget, app: false, rank: 10 },
  { id: 'taskStatus', label: 'Task status', Component: TaskStatusWidget, app: false, rank: 11 },
  { id: 'today', label: 'Today', Component: TodayWidget, app: false, rank: 12 },
  { id: 'daily', label: 'Daily Checklists', Component: DailyWidget, app: false, rank: 12.5, requiresAdmin: true },
  { id: 'upNext', label: 'Up next', Component: UpNextWidget, app: false, rank: 13 },
  { id: 'tasks', label: 'Tasks', Component: TasksWidget, app: false, rank: 14 },
  { id: 'todo', label: 'To-Do', Component: TodoWidget, app: false, rank: 15 },
  { id: 'habits', label: 'Habits today', Component: HabitsWidget, app: false, rank: 16 },
];

/**
 * Every widget an account can place on the dashboard: one launcher per
 * application, plus the functional widgets above.
 *
 * Deliberately independent of Profile's "Displayed Applications" (header)
 * setting — hiding a program from the nav bar does not touch its dashboard
 * widget, and showing or hiding a dashboard widget does not touch the nav
 * bar. `admin` still gates an admin-only program's launcher from appearing
 * at all, the same presentation rule the nav bar and split picker already
 * follow — that one is a security posture, not a preference, so it is not
 * optional the way the header list is.
 */
export function widgetCatalogFor(admin: boolean): readonly DashboardWidget[] {
  const appWidgets: DashboardWidget[] = programs
    .filter((program) => program.slug !== 'dashboard' && !program.archived && (!program.requiresAdmin || admin))
    .map((program, index) => ({
      id: `app:${program.slug}`,
      label: program.name,
      Component: AppWidget,
      program,
      app: true,
      // Launchers keep the nav bar's own running order, so the dock and the
      // nav never disagree about where a program sits.
      rank: index,
    }));
  return [...appWidgets, ...functionalWidgets.filter((widget) => !widget.requiresAdmin || admin)];
}
