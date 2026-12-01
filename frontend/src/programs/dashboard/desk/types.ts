import type { GoalRow } from '../../../data/db';
import type { WorkKind } from '../../../data/ledger';
import type { Quad } from '../../../app/transition/homography';
import type { DeskSnapshot } from '../../../app/transition/bridge';

export type { DeskSnapshot };

/** Everything the Ledger Desk draws, computed once per data change by `buildDeskModel`. */

export const DESK_OBJECTS = [
  'calendar', 'checklist', 'todo', 'habits', 'tasks', 'ledger', 'planner', 'timesheet', 'review', 'stamp', 'ai', 'audio', 'qr',
] as const;

export type DeskObjectId = (typeof DESK_OBJECTS)[number];

export type RowStatus = 'done' | 'ended' | 'missed' | 'now' | 'next' | 'later';

export interface DeskRow {
  id: string;
  source: 'event' | 'session' | 'todo';
  title: string;
  sub: string;
  start: Date;
  end: Date;
  status: RowStatus;
  /** Only to-dos can be stamped by hand; events and sessions only read 'ended' once over. */
  stampable: boolean;
  overlapsPrevious: boolean;
}

export interface DeskChecklist {
  title: string;
  done: number;
  total: number;
}

export interface DeskTodos {
  open: number;
  missed: number;
  next: { time: string; title: string } | null;
  untimed: { id: string; title: string; done: boolean }[];
}

export interface DeskHabit {
  id: string;
  name: string;
  /** Seven days, oldest first; the last cell is today, null while today is still open. */
  week: (0 | 1 | null)[];
}

export interface DeskTask {
  id: string;
  title: string;
  status: string;
  done: number;
  total: number;
}

export interface DeskLedgerRow {
  id: string;
  date: Date;
  title: string;
  kind: WorkKind;
  hours: number;
  logged: boolean;
}

export interface DeskLedger {
  monthLabel: string;
  rows: DeskLedgerRow[];
  loggedHours: Record<WorkKind, number>;
  pendingHours: Record<WorkKind, number>;
  totalLoggedHours: number;
  /** "Pay: add your rates in Profile to see it." or a formatted estimate. */
  payLine: string;
}

export interface DeskGoal {
  id: string;
  title: string;
  kind: GoalRow['kind'];
  unit: string;
  done: number;
  target: number;
  due: Date | null;
  status: 'on track' | 'behind' | 'done';
}

export interface DeskLabel {
  title: string;
  line: string;
}

export interface DeskModel {
  now: Date;
  dayKey: string;
  dateLabel: string;
  weekLabel: string;
  caption: string;
  rows: DeskRow[];
  checklist: DeskChecklist | null;
  todos: DeskTodos;
  habits: DeskHabit[];
  habitDayLabels: string[];
  tasks: DeskTask[];
  ledger: DeskLedger;
  plan: { plannedMinutes: number; signedMinutes: number };
  goals: DeskGoal[];
  servers: { ai: boolean; audio: boolean };
  labels: Record<DeskObjectId, DeskLabel>;
}

export interface DeskSceneOptions {
  dark: boolean;
  reducedMotion: boolean;
  onOpen: (id: DeskObjectId) => void;
  onStampRow: (rowId: string) => void;
  onHover?: (id: DeskObjectId | null) => void;
}

export interface DeskSceneHandle {
  update: (model: DeskModel) => void;
  setDark: (dark: boolean) => void;
  /** Ease the camera to one object, or back to the whole desk with null; resolves when the move has finished. */
  focus: (id: DeskObjectId | null) => Promise<void>;
  /** Viewport-space corners (tl, tr, br, bl) of an object's top paper face; null before the first render or when off screen. */
  quadOf: (id: DeskObjectId) => Quad | null;
  /** Renders the current frame as a JPEG data URL with the canvas rect; null before the first render or on error. */
  snapshot: () => DeskSnapshot | null;
  destroy: () => void;
}
