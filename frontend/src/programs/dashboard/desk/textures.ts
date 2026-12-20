import { jakartaClock, jakartaNow, weekdayShort } from '../../habits/time';
import { formatDuration, oneDecimal } from './model';
import type { DeskModel, DeskRow, RowStatus } from './types';

export interface DeskPalette {
  dark: boolean;
  paper: string;
  card: string;
  ink: string;
  ink2: string;
  ink3: string;
  rule: string;
  note: string;
  wood: string;
  sage: string;
  ochre: string;
  ground: string;
  deskBase: [number, number, number];
  deskNoise: number;
  sans: string;
  mono: string;
}

const SANS = 'system-ui, sans-serif';
const MONO = 'ui-monospace, Menlo, monospace';

export function paletteFor(dark: boolean): DeskPalette {
  return dark
    ? { dark, paper: '#dcdfd6', card: '#cbc3a9', ink: '#1b211f', ink2: '#464e4b', ink3: '#656e6a', rule: '#c2c6bd', note: '#d2c78c', wood: '#8f6f47', sage: '#3d6b57', ochre: '#8a6116', ground: '#1a1f1c', deskBase: [26, 31, 28], deskNoise: 3, sans: SANS, mono: MONO }
    : { dark, paper: '#f7f6f0', card: '#e9dfc3', ink: '#171b1a', ink2: '#464e4b', ink3: '#69726e', rule: '#d8dbd3', note: '#efe39f', wood: '#b08c5c', sage: '#3d6b57', ochre: '#8a6116', ground: '#cfd6cf', deskBase: [207, 214, 207], deskNoise: 4, sans: SANS, mono: MONO };
}

export type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, model: DeskModel, pal: DeskPalette) => void;

export const ROW0 = 160;
export const ROWH = 116;
export const BLOTTER_W = 900;
export const BLOTTER_H = 1260;
export const BLOTTER_PPU = 200;
export const BLOTTER_CX = 760;
export const ROW_CY = 52;
const BLOTTER_FOOT = 60;
export const BLOTTER_ROWS = Math.max(0, Math.floor((BLOTTER_H - ROW0 - BLOTTER_FOOT) / ROWH));

/** Rows that fit on the blotter, starting at the first one not yet done, ended or missed, clamped to fill the cap at day end. */
export function blotterWindow(rows: DeskRow[]): { start: number; end: number } {
  const n = rows.length;
  const first = rows.findIndex((r) => r.status !== 'done' && r.status !== 'ended' && r.status !== 'missed');
  const start = Math.max(0, Math.min(first < 0 ? n : first, n - BLOTTER_ROWS));
  return { start, end: Math.min(n, start + BLOTTER_ROWS) };
}

/** v is the texture V coordinate counted from the top, 0..1. Returns the absolute row index. */
export function blotterRowAt(v: number, rowCount: number, start = 0): number | null {
  const i = Math.floor((v * BLOTTER_H - ROW0) / ROWH);
  return i >= 0 && i < Math.min(rowCount - start, BLOTTER_ROWS) ? start + i : null;
}

const hexA = (hex: string, a: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
};
const fmtTime = (d: Date): string => jakartaClock(d.getTime());
const dayLabel = (d: Date): string => {
  const j = jakartaNow(d);
  return (weekdayShort[j.getUTCDay()] ?? '') + ' ' + j.getUTCDate();
};
const ratio = (done: number, total: number): number => (total > 0 ? Math.max(0, Math.min(1, done / total)) : 0);
const font = (weight: number, size: number, fam: string): string => weight + ' ' + size + 'px ' + fam;

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function txt(c: CanvasRenderingContext2D, s: string, x: number, y: number, f: string, col: string, align: CanvasTextAlign = 'left'): void {
  c.font = f;
  c.fillStyle = col;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(s, x, y);
}

function ellipsize(c: CanvasRenderingContext2D, line: string, maxW: number): string {
  let l = line;
  while (l.length > 1 && c.measureText(l + '...').width > maxW) l = l.slice(0, -1);
  return l + '...';
}

function wrap(c: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number, f: string): string[] {
  c.font = f;
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const t = cur ? cur + ' ' + word : word;
    if (c.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = word;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = ellipsize(c, lines[maxLines - 1] ?? '', maxW);
  }
  return lines.map((l) => (c.measureText(l).width > maxW ? ellipsize(c, l, maxW) : l));
}

function fitText(c: CanvasRenderingContext2D, s: string, maxW: number, weight: number, size: number, fam: string, minSize = 13): { font: string; text: string } {
  let f = size;
  let fs = font(weight, f, fam);
  c.font = fs;
  while (c.measureText(s).width > maxW && f > minSize) {
    f--;
    fs = font(weight, f, fam);
    c.font = fs;
  }
  return { font: fs, text: c.measureText(s).width > maxW ? ellipsize(c, s, maxW) : s };
}

function fitTxt(c: CanvasRenderingContext2D, s: string, x: number, y: number, maxW: number, weight: number, size: number, fam: string, col: string, align: CanvasTextAlign = 'left', minSize = 13): void {
  const r = fitText(c, s, maxW, weight, size, fam, minSize);
  txt(c, r.text, x, y, r.font, col, align);
}

const moreLine = (c: CanvasRenderingContext2D, n: number, x: number, y: number, size: number, fam: string, col: string, align: CanvasTextAlign = 'left', word = 'more'): void => {
  if (n > 0) txt(c, '+' + n + ' ' + word, x, y, font(500, size, fam), col, align);
};

function afMark(c: CanvasRenderingContext2D, cx: number, cy: number, s: number, a: number, col: string, fam: string): void {
  c.save();
  c.translate(cx, cy);
  c.rotate((-7 * Math.PI) / 180);
  c.globalAlpha = a;
  c.strokeStyle = col;
  c.fillStyle = col;
  c.lineWidth = Math.max(2, s * 0.09);
  const w = s * 2.1;
  const h = s * 1.35;
  rr(c, -w / 2, -h / 2, w, h, Math.max(3, s * 0.1));
  c.stroke();
  c.font = font(800, s, fam);
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const sp = s * 0.04;
  const wa = c.measureText('A').width;
  const wf = c.measureText('F').width;
  const tw = wa + wf + sp;
  c.fillText('A', -tw / 2, s * 0.04);
  c.fillText('F', -tw / 2 + wa + sp, s * 0.04);
  c.restore();
}

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tally(c: CanvasRenderingContext2D, hrs: number, x: number, y: number, w: number, sage: string): void {
  const sz = 24;
  const gap = 7;
  const per = Math.max(1, Math.floor((w - x - 40 + gap) / (sz + gap)));
  const full = Math.min(Math.floor(hrs + 1e-9), per * 4);
  const frac = hrs - Math.floor(hrs + 1e-9);
  const n = full + (frac > 0.04 && full < per * 4 ? 1 : 0);
  c.fillStyle = sage;
  c.strokeStyle = sage;
  c.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const bx = x + (i % per) * (sz + gap);
    const by = y + Math.floor(i / per) * (sz + gap);
    if (i < full) c.fillRect(bx, by, sz, sz);
    else {
      c.fillRect(bx, by, sz * frac, sz);
      c.strokeRect(bx + 1, by + 1, sz - 2, sz - 2);
    }
  }
}

export function nowY(rows: DeskRow[], now: Date): number {
  const t = now.getTime();
  const cur = rows.findIndex((r) => r.start.getTime() <= t && t < r.end.getTime());
  const row = rows[cur];
  if (row) return ROW0 + cur * ROWH + (ROWH * (t - row.start.getTime())) / Math.max(1, row.end.getTime() - row.start.getTime());
  const nx = rows.findIndex((r) => r.start.getTime() > t);
  return nx >= 0 ? ROW0 + nx * ROWH : ROW0 + rows.length * ROWH;
}

export const BLOTTER_TIME_X = 50;
/** Right margin of the blotter text, mirroring BLOTTER_TIME_X on the left. */
const BLOTTER_RIGHT = 50;
/** Left edge of the now-time chip at the right of the blotter. */
const NOW_CHIP_X = 92;

export function nowLineSpans(w: number): [[number, number], [number, number]] {
  return [[0, BLOTTER_TIME_X - 6], [BLOTTER_CX + 32, w - NOW_CHIP_X]];
}

export function rowInk(status: RowStatus, P: DeskPalette): { title: string; time: string; sub: string } {
  return status === 'ended' || status === 'missed'
    ? { title: P.ink2, time: P.ink3, sub: P.ink3 }
    : { title: P.ink, time: P.ink, sub: P.ink3 };
}

export const drawBlotter: Painter = (c, w, h, m, P) => {
  const all = m.rows;
  const { start, end } = blotterWindow(all);
  const rows = all.slice(start, end);
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  txt(c, 'Calendar', BLOTTER_TIME_X, 84, font(700, 46, P.sans), P.ink);
  txt(c, m.dateLabel, w - BLOTTER_RIGHT, 80, font(500, 26, P.mono), P.ink3, 'right');
  const todoRows = all.filter((r) => r.source === 'todo');
  if (todoRows.length > 0) {
    const stamped = todoRows.filter((r) => r.status === 'done').length;
    txt(c, stamped + ' of ' + todoRows.length + ' to-dos stamped', BLOTTER_TIME_X, 124, font(500, 22, P.mono), P.ink3);
  }
  moreLine(c, start, w - BLOTTER_RIGHT, 124, 22, P.mono, P.ink3, 'right', 'earlier');
  c.fillStyle = P.rule;
  c.fillRect(0, ROW0 - 2, w, 2);
  let overlaps = false;
  rows.forEach((r, i) => {
    if (r.status !== 'now') return;
    const y = ROW0 + i * ROWH;
    c.fillStyle = hexA(P.sage, 0.17);
    c.fillRect(0, y, w, ROWH);
    c.fillStyle = P.sage;
    c.fillRect(0, y, 7, ROWH);
  });
  const ny = nowY(rows, m.now);
  c.fillStyle = hexA(P.sage, 0.75);
  for (const [x0, x1] of nowLineSpans(w)) c.fillRect(x0, ny - 1, x1 - x0, 2);
  rows.forEach((r, i) => {
    const y = ROW0 + i * ROWH;
    const ink = rowInk(r.status, P);
    txt(c, fmtTime(r.start), BLOTTER_TIME_X, y + 48, font(600, 30, P.mono), ink.time);
    txt(c, fmtTime(r.end), BLOTTER_TIME_X, y + 84, font(500, 22, P.mono), P.ink3);
    const lines = wrap(c, r.title, 450, 2, font(600, 28, P.sans));
    lines.forEach((l, j) => txt(c, l, 190, y + 42 + j * 32, font(600, 28, P.sans), ink.title));
    if (lines.length === 1) fitTxt(c, r.sub, 190, y + 80, 530, 400, 22, P.sans, ink.sub, 'left', 16);
    const cx = BLOTTER_CX;
    const cy = y + ROW_CY;
    if (r.status === 'done') afMark(c, cx, cy, 36, 0.93, P.sage, P.sans);
    else if (r.status === 'missed') {
      c.globalAlpha = 0.5;
      c.strokeStyle = P.ink3;
      c.lineWidth = 2;
      c.setLineDash([7, 6]);
      rr(c, cx - 28, cy - 30, 56, 56, 7);
      c.stroke();
      c.setLineDash([]);
      txt(c, r.status, cx, y + 106, font(500, 17, P.mono), P.ink3, 'center');
      c.globalAlpha = 1;
    } else if (r.status !== 'ended') {
      c.strokeStyle = P.ink3;
      c.lineWidth = 2;
      rr(c, cx - 28, cy - 30, 56, 56, 7);
      c.stroke();
    }
    c.fillStyle = P.rule;
    c.fillRect(0, y + ROWH - 1, w, 1);
    if (i > 0 && r.overlapsPrevious) {
      overlaps = true;
      c.fillStyle = P.ink2;
      c.fillRect(24, y - ROWH + 58, 4, ROWH);
    }
  });
  moreLine(c, all.length - end, BLOTTER_TIME_X, ROW0 + rows.length * ROWH + 44, 22, P.mono, P.ink3);
  if (overlaps) txt(c, 'Bar on the left: these two entries overlap.', BLOTTER_TIME_X, h - 22, font(500, 18, P.mono), P.ink3);
  c.fillStyle = P.sage;
  rr(c, w - NOW_CHIP_X, ny - 16, 84, 32, 4);
  c.fill();
  txt(c, fmtTime(m.now), w - BLOTTER_RIGHT, ny + 7, font(700, 21, P.mono), '#ffffff', 'center');
};

export const drawSheet: Painter = (c, w, h, m, P) => {
  const k = m.checklist;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  if (!k) return;
  const lines = wrap(c, k.title, w - 72, 2, font(700, 30, P.sans));
  lines.forEach((l, i) => txt(c, l, 36, 150 + i * 36, font(700, 30, P.sans), P.ink));
  const y0 = 150 + lines.length * 36;
  const p = ratio(k.done, k.total);
  txt(c, k.done + ' / ' + k.total + ' checked', 36, y0 + 14, font(600, 26, P.mono), P.ink2);
  c.fillStyle = P.rule;
  c.fillRect(36, y0 + 36, w - 72, 8);
  c.fillStyle = P.sage;
  c.fillRect(36, y0 + 36, (w - 72) * p, 8);
  const ticked = Math.round(8 * p);
  for (let i = 0; i < 8; i++) {
    const y = y0 + 90 + i * 46;
    c.strokeStyle = P.ink3;
    c.lineWidth = 2;
    rr(c, 36, y - 22, 24, 24, 4);
    c.stroke();
    if (i < ticked) {
      c.strokeStyle = P.sage;
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(41, y - 9);
      c.lineTo(47, y - 3);
      c.lineTo(56, y - 18);
      c.stroke();
    }
    c.fillStyle = P.rule;
    c.fillRect(76, y + 2, w - 112, 2);
  }
};

export const drawBoardLabel: Painter = (c, w, h, _m, P) => {
  txt(c, 'Checklists', w / 2, h * 0.7, font(700, 40, P.sans), 'rgba(40,30,16,0.78)', 'center');
};

export const drawNote: Painter = (c, w, h, m, P) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, P.note);
  g.addColorStop(1, P.dark ? '#c4b97f' : '#e4d78c');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  txt(c, 'To-Do', 24, 44, font(600, 22, P.mono), P.ink2);
  const n = m.todos.next;
  if (n) {
    txt(c, n.time, 24, 116, font(700, 66, P.mono), P.ink);
    wrap(c, n.title, w - 48, 3, font(600, 28, P.sans)).forEach((l, i) => txt(c, l, 24, 164 + i * 34, font(600, 28, P.sans), P.ink));
  } else {
    txt(c, 'All clear', 24, 150, font(700, 50, P.sans), P.ink);
  }
  if (m.todos.missed) txt(c, m.todos.missed + ' missed earlier', 24, h - 22, font(500, 20, P.mono), P.ink3);
};

const HABIT_ROWS = 4;
const habitY = (r: number): number => 146 + r * 64;
const habitX = (i: number): number => 288 + i * 56;
const HABIT_ROWH = 64;
const HABIT_TOP = habitY(0) - HABIT_ROWH / 2;
const HABIT_TEXTURE_H = 420;

export interface HabitUi {
  hoverCard: boolean;
  focused: boolean;
  hoverRow: number | null;
}
export const habitUi: HabitUi = { hoverCard: false, focused: false, hoverRow: null };

/** v is the texture V coordinate counted from the top, 0..1. Returns the habit row index, or null outside the visible rows. */
export function habitRowAt(v: number, count: number): number | null {
  const i = Math.floor((v * HABIT_TEXTURE_H - HABIT_TOP) / HABIT_ROWH);
  return i >= 0 && i < Math.min(count, HABIT_ROWS) ? i : null;
}

export const drawCard: Painter = (c, w, h, m, P) => {
  c.fillStyle = P.card;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.18)';
  c.lineWidth = 2;
  c.strokeRect(6, 6, w - 12, h - 12);
  const rows = Math.min(m.habits.length, HABIT_ROWS);
  if ((habitUi.hoverCard || habitUi.focused) && rows > 0) {
    c.fillStyle = hexA(P.sage, 0.12);
    c.fillRect(habitX(6) - 28, HABIT_TOP, 56, rows * HABIT_ROWH);
  }
  if (habitUi.focused && habitUi.hoverRow !== null && habitUi.hoverRow < rows) {
    c.fillStyle = hexA(P.sage, 0.08);
    c.fillRect(24, HABIT_TOP + habitUi.hoverRow * HABIT_ROWH, w - 48, HABIT_ROWH);
    c.strokeStyle = P.sage;
    c.lineWidth = 1.5;
    rr(c, habitX(6) - 15, habitY(habitUi.hoverRow) - 22, 30, 44, 5);
    c.stroke();
  }
  txt(c, 'Habits', 30, 58, font(700, 34, P.sans), P.ink);
  m.habitDayLabels.slice(0, 7).forEach((d, i) => txt(c, d, habitX(i), 96, font(600, 17, P.mono), P.ink2, 'center'));
  m.habits.slice(0, HABIT_ROWS).forEach((hb, r) => {
    const y = habitY(r);
    fitTxt(c, hb.name, 30, y + 7, 205, 600, 23, P.sans, P.ink, 'left', 15);
    hb.week.slice(0, 7).forEach((v, i) => {
      if (v !== 0) return;
      c.strokeStyle = P.ink3;
      c.lineWidth = 2;
      rr(c, habitX(i) - 12, y - 19, 24, 38, 4);
      c.stroke();
    });
  });
  txt(c, 'Hole: done. Outline: missed. Blank: not yet.', 30, h - 26, font(500, 17, P.mono), P.ink3);
  moreLine(c, m.habits.length - HABIT_ROWS, w - 30, h - 26, 17, P.mono, P.ink3, 'right');
};

export const drawCardAlpha: Painter = (c, w, h, m) => {
  c.fillStyle = '#fff';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#000';
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(54, 0);
  c.lineTo(0, 54);
  c.closePath();
  c.fill();
  m.habits.slice(0, HABIT_ROWS).forEach((hb, r) => {
    const y = habitY(r);
    hb.week.slice(0, 7).forEach((v, i) => {
      if (v !== 1) return;
      rr(c, habitX(i) - 12, y - 19, 24, 38, 4);
      c.fill();
    });
  });
};

const TASK_ROWS = 3;
const TASK_RANK: Record<string, number> = { 'In progress': 0, 'In correction': 1, 'Not started': 2 };
const sortedTasks = (m: DeskModel) => m.tasks.slice().sort((a, b) => (TASK_RANK[a.status] ?? 9) - (TASK_RANK[b.status] ?? 9));

export const drawFolder: Painter = (c, w, h, m, P) => {
  c.fillStyle = P.dark ? '#b3a272' : '#dccb94';
  c.fillRect(0, 0, w, h);
  txt(c, 'Task Tracker', 36, 62, font(700, 36, P.sans), P.ink);
  const tasks = sortedTasks(m);
  tasks.slice(0, TASK_ROWS).forEach((t, i) => {
    const y = 128 + i * 82;
    fitTxt(c, t.title, 36, y, w - 72 - 110, 600, 30, P.sans, P.ink);
    txt(c, t.done + ' / ' + t.total, w - 36, y, font(700, 30, P.mono), P.ink, 'right');
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.fillRect(36, y + 16, w - 72, 8);
    c.fillStyle = P.sage;
    c.fillRect(36, y + 16, (w - 72) * ratio(t.done, t.total), 8);
  });
  moreLine(c, tasks.length - TASK_ROWS, 36, h - 14, 20, P.mono, P.ink2);
};

export const drawTab: Painter = (c, w, h, _m, P) => {
  txt(c, 'Task Tracker', w / 2, h * 0.68, font(700, 30, P.sans), 'rgba(30,24,10,0.8)', 'center');
};

export const drawQR: Painter = (c, w, h, _m, P) => {
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  const N = 21;
  const m = 9;
  const ox = (w - N * m) / 2;
  const oy = 16;
  const rnd = seeded(20261130);
  const finder = (fx: number, fy: number): void => {
    c.fillStyle = '#171b1a';
    c.fillRect(ox + fx * m, oy + fy * m, 7 * m, 7 * m);
    c.fillStyle = P.paper;
    c.fillRect(ox + (fx + 1) * m, oy + (fy + 1) * m, 5 * m, 5 * m);
    c.fillStyle = '#171b1a';
    c.fillRect(ox + (fx + 2) * m, oy + (fy + 2) * m, 3 * m, 3 * m);
  };
  const inFinder = (x: number, y: number): boolean => (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
  c.fillStyle = '#171b1a';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!inFinder(x, y) && rnd() > 0.52) c.fillRect(ox + x * m, oy + y * m, m, m);
  finder(0, 0);
  finder(14, 0);
  finder(0, 14);
  txt(c, 'QR Generator', w / 2, h - 12, font(700, 17, P.sans), P.ink, 'center');
};

export const drawStampTop: Painter = (c, w, h, _m, P) => {
  c.fillStyle = P.wood;
  c.fillRect(0, 0, w, h);
  afMark(c, w / 2, h / 2, Math.min(w, h) * 0.3, 0.92, '#f3ead3', P.sans);
};

const LEDGER_STEP = 46;
const LEDGER_Y0 = 100;

export const drawLedgerL: Painter = (c, w, h, m, P) => {
  const L = m.ledger;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  const gr = c.createLinearGradient(w - 64, 0, w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.15)');
  c.fillStyle = gr;
  c.fillRect(w - 64, 0, 64, h);
  txt(c, 'Work log', 36, 70, font(700, 32, P.sans), P.ink);
  txt(c, L.monthLabel, w - 64, 70, font(500, 22, P.mono), P.ink3, 'right');
  c.fillStyle = P.ink3;
  c.fillRect(36, 88, w - 100, 2);
  const maxRows = Math.max(0, Math.floor((h - LEDGER_Y0 - 18 - 60) / LEDGER_STEP));
  const rows = L.rows.slice(0, maxRows);
  rows.forEach((e, i) => {
    const y = LEDGER_Y0 + i * LEDGER_STEP;
    const pe = !e.logged;
    txt(c, dayLabel(e.date), 36, y + 31, font(600, 19, P.mono), P.ink2);
    fitTxt(c, e.title, 122, y + 31, 250, 500, 20, P.sans, pe ? P.ink3 : P.ink);
    txt(c, oneDecimal(e.hours), w - 56, y + 31, font(700, 21, P.mono), pe ? P.ink3 : P.ink, 'right');
    if (pe) txt(c, 'pending', w - 56 - 52, y + 30, font(500, 14, P.mono), P.ink3, 'right');
    c.fillStyle = P.rule;
    c.fillRect(36, y + LEDGER_STEP - 1, w - 100, 1);
  });
  const ty = LEDGER_Y0 + rows.length * LEDGER_STEP + 18;
  c.fillStyle = P.ink2;
  c.fillRect(36, ty, w - 100, 2);
  txt(c, 'Total ' + oneDecimal(L.totalLoggedHours) + ' h', 36, ty + 40, font(700, 28, P.mono), P.ink);
  moreLine(c, L.rows.length - rows.length, w - 56, ty + 40, 20, P.mono, P.ink3, 'right');
};

export const drawLedgerR: Painter = (c, w, h, m, P) => {
  const L = m.ledger;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  const gr = c.createLinearGradient(0, 0, 64, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.15)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = gr;
  c.fillRect(0, 0, 64, h);
  txt(c, 'This month', 64, 70, font(700, 32, P.sans), P.ink);
  c.fillStyle = P.ink3;
  c.fillRect(64, 88, w - 100, 2);
  const blocks: [string, 'proctor' | 'ta', number][] = [['Proctor', 'proctor', 140], ['TA', 'ta', 340]];
  for (const [label, kind, y] of blocks) {
    const hrs = L.loggedHours[kind];
    txt(c, label, 64, y, font(600, 24, P.sans), P.ink2);
    const ns = oneDecimal(hrs);
    txt(c, ns, 64, y + 86, font(700, 84, P.mono), P.ink);
    c.font = font(700, 84, P.mono);
    const nw = c.measureText(ns).width;
    txt(c, 'h', 64 + nw + 10, y + 86, font(600, 34, P.mono), P.ink2);
    tally(c, hrs, 64, y + 114, w, P.sage);
  }
  wrap(c, L.payLine, w - 100, 3, font(500, 20, P.sans)).forEach((l, i) => txt(c, l, 64, h - 90 + i * 28, font(500, 20, P.sans), P.ink3));
};

const GOAL_ROWS = 3;

export const drawPlanner: Painter = (c, w, h, m, P) => {
  const elapsed = ((jakartaNow(m.now).getUTCDay() + 6) % 7) + 1;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.16)';
  c.lineWidth = 3;
  c.strokeRect(6, 6, w - 12, h - 12);
  txt(c, 'This week', 40, 78, font(700, 46, P.sans), P.ink);
  txt(c, m.weekLabel, w - 40, 62, font(500, 22, P.mono), P.ink3, 'right');
  txt(c, 'Day ' + elapsed + ' of 7', w - 40, 92, font(500, 20, P.mono), P.ink3, 'right');
  c.fillStyle = P.ink3;
  c.fillRect(40, 108, w - 80, 2);
  m.goals.slice(0, GOAL_ROWS).forEach((g, i) => {
    const y = 116 + i * 140;
    const behind = g.status === 'behind';
    fitTxt(c, g.title, 40, y + 44, w - 80 - 150, 600, 28, P.sans, P.ink);
    txt(c, g.status, w - 40, y + 44, font(700, 26, P.sans), behind ? P.ochre : P.sage, 'right');
    const n = Math.max(1, g.target);
    const step = Math.min(38, 420 / n);
    const sz = Math.max(3, step - 8);
    for (let k = 0; k < n; k++) {
      const bx = 40 + k * step;
      const by = y + 66;
      if (k < g.done) {
        c.fillStyle = P.sage;
        c.fillRect(bx, by, sz, sz);
      } else {
        c.strokeStyle = P.ink3;
        c.lineWidth = 2;
        c.strokeRect(bx + 1, by + 1, sz - 2, sz - 2);
      }
    }
    txt(c, g.done + ' of ' + g.target + ' ' + g.unit, 40 + n * step + 14, y + 90, font(500, 22, P.mono), P.ink2);
    if (g.due) txt(c, 'due ' + dayLabel(g.due), w - 40, y + 90, font(500, 22, P.mono), P.ink3, 'right');
    c.fillStyle = P.rule;
    c.fillRect(40, y + 122, w - 80, 1);
  });
  txt(c, 'Filled: done. Outline: still to go.', 40, h - 24, font(500, 16, P.mono), P.ink3);
  moreLine(c, m.goals.length - GOAL_ROWS, w - 40, h - 24, 16, P.mono, P.ink3, 'right');
};

export const drawTimesheet: Painter = (c, w, h, m, P) => {
  const pl = m.plan.plannedMinutes;
  const sg = m.plan.signedMinutes;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.16)';
  c.lineWidth = 2;
  c.strokeRect(5, 5, w - 10, h - 10);
  txt(c, 'Time sheet', 26, 54, font(700, 30, P.sans), P.ink);
  txt(c, m.dateLabel, w - 26, 52, font(500, 19, P.mono), P.ink3, 'right');
  txt(c, 'Planned today', 26, 110, font(500, 21, P.sans), P.ink2);
  txt(c, formatDuration(pl), w - 26, 112, font(700, 30, P.mono), P.ink, 'right');
  txt(c, 'Signed', 26, 160, font(500, 21, P.sans), P.ink2);
  txt(c, formatDuration(sg), w - 26, 162, font(700, 30, P.mono), P.ink, 'right');
  const bx = 26;
  const bw = w - 52;
  const by = 192;
  c.fillStyle = P.sage;
  c.fillRect(bx + 3, by + 3, (bw - 6) * ratio(sg, pl), 10);
  c.strokeStyle = P.ink2;
  c.lineWidth = 2;
  c.strokeRect(bx + 1, by + 1, bw - 2, 18);
  txt(c, 'Outline: planned. Filled: signed.', 26, h - 34, font(500, 16, P.mono), P.ink3);
};

const DAILY_ROWS = 4;

export const drawDaily: Painter = (c, w, h, m, P) => {
  const d = m.daily;
  c.fillStyle = P.paper;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.16)';
  c.lineWidth = 2;
  c.strokeRect(5, 5, w - 10, h - 10);
  txt(c, 'Daily Checklists', 22, 46, font(700, 26, P.sans), P.ink);
  if (!d) return;
  txt(c, d.ticked + ' / ' + d.total, 22, 112, font(700, 52, P.mono), P.ink);
  if (d.total > 0 && d.ticked === d.total) afMark(c, w - 84, 94, 24, 0.93, P.sage, P.sans);
  d.sections.slice(0, DAILY_ROWS).forEach((s, i) => {
    const y = 150 + i * 40;
    fitTxt(c, s.title, 22, y, w - 110, 500, 19, P.sans, P.ink2);
    txt(c, s.ticked + '/' + s.total, w - 22, y, font(600, 18, P.mono), P.ink3, 'right');
    c.fillStyle = P.rule;
    c.fillRect(22, y + 9, w - 44, 6);
    c.fillStyle = P.sage;
    c.fillRect(22, y + 9, (w - 44) * ratio(s.ticked, s.total), 6);
  });
  moreLine(c, d.sections.length - DAILY_ROWS, w - 22, h - 14, 15, P.mono, P.ink3, 'right');
};

export const drawEnvelope: Painter = (c, w, h, _m, P) => {
  c.fillStyle = P.card;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.3)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w / 2, h * 0.5);
  c.lineTo(w, 0);
  c.moveTo(0, h);
  c.lineTo(w * 0.4, h * 0.52);
  c.moveTo(w, h);
  c.lineTo(w * 0.6, h * 0.52);
  c.stroke();
  c.fillStyle = P.paper;
  rr(c, w * 0.13, h * 0.56, w * 0.74, h * 0.3, 4);
  c.fill();
  txt(c, 'Weekly review', w / 2, h * 0.56 + h * 0.3 * 0.68, font(700, 26, P.sans), P.ink, 'center');
};

export function drawDeskGrain(c: CanvasRenderingContext2D, size: number, pal: DeskPalette): void {
  const img = c.createImageData(size, size);
  const rnd = seeded(7);
  const [r, g, b] = pal.deskBase;
  for (let i = 0; i < size * size; i++) {
    const n = (rnd() - 0.5) * 2 * pal.deskNoise;
    img.data[i * 4] = r + n;
    img.data[i * 4 + 1] = g + n;
    img.data[i * 4 + 2] = b + n;
    img.data[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

const rowKey = (r: DeskRow): string => [r.id, r.title, r.sub, r.start.getTime(), r.end.getTime(), r.status, r.overlapsPrevious ? 1 : 0].join('~');

export const sigs = {
  // the window start follows row statuses, which rowKey already holds
  blotter: (m: DeskModel): string => [m.dateLabel, fmtTime(m.now), m.rows.map(rowKey).join('|')].join('#'),
  sheet: (m: DeskModel): string => (m.checklist ? [m.checklist.title, m.checklist.done, m.checklist.total].join('~') : '-'),
  note: (m: DeskModel): string => [m.todos.next ? m.todos.next.time + m.todos.next.title : '-', m.todos.missed].join('#'),
  habits: (m: DeskModel): string =>
    m.habitDayLabels.join(',') + '#' + m.habits.map((h) => h.name + ':' + h.week.join('')).join('|') + '#' + [habitUi.hoverCard ? 1 : 0, habitUi.focused ? 1 : 0, habitUi.hoverRow ?? '-'].join(''),
  tasks: (m: DeskModel): string => m.tasks.map((t) => [t.title, t.status, t.done, t.total].join('~')).join('|'),
  ledgerL: (m: DeskModel): string => [m.ledger.monthLabel, m.ledger.totalLoggedHours, m.ledger.rows.map((e) => [e.id, e.date.getTime(), e.title, e.hours, e.logged ? 1 : 0].join('~')).join('|')].join('#'),
  ledgerR: (m: DeskModel): string => [m.ledger.loggedHours.proctor, m.ledger.loggedHours.ta, m.ledger.payLine].join('#'),
  planner: (m: DeskModel): string => [m.weekLabel, jakartaNow(m.now).getUTCDay(), m.goals.map((g) => [g.title, g.unit, g.done, g.target, g.status, g.due ? g.due.getTime() : 0].join('~')).join('|')].join('#'),
  timesheet: (m: DeskModel): string => [m.dateLabel, m.plan.plannedMinutes, m.plan.signedMinutes].join('#'),
  daily: (m: DeskModel): string => (m.daily ? [m.daily.ticked, m.daily.total, m.daily.sections.map((s) => [s.title, s.ticked, s.total].join('~')).join('|')].join('#') : '-'),
  none: (): string => '',
};
