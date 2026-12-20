import { describe, expect, it } from 'vitest';
import { drawBlotter, paletteFor, rowInk, BLOTTER_CX, BLOTTER_ROWS, BLOTTER_TIME_X, nowLineSpans, blotterRowAt, blotterWindow, nowY, ROW0, ROWH, BLOTTER_H, habitRowAt, habitUi, sigs } from './textures';
import type { DeskModel, DeskRow, RowStatus } from './types';

const mk = (statuses: RowStatus[]): DeskRow[] =>
  statuses.map((status, i) => ({
    id: 'r' + i,
    source: 'todo',
    title: 't' + i,
    sub: '',
    start: new Date(i * 3600000),
    end: new Date(i * 3600000 + 1800000),
    status,
    stampable: true,
    overlapsPrevious: false,
  }));

const busy = (done: number, total: number): DeskRow[] =>
  mk(Array.from({ length: total }, (_, i): RowStatus => (i < done ? 'done' : i === done ? 'now' : 'later')));

describe('blotterWindow', () => {
  it('handles no rows', () => {
    expect(blotterWindow([])).toEqual({ start: 0, end: 0 });
  });

  it('shows everything below the cap', () => {
    expect(blotterWindow(busy(1, 3))).toEqual({ start: 0, end: 3 });
  });

  it('starts at the top early in a busy day', () => {
    expect(blotterWindow(busy(0, 20))).toEqual({ start: 0, end: BLOTTER_ROWS });
  });

  it('starts at the first unfinished row mid day', () => {
    expect(blotterWindow(busy(5, 20))).toEqual({ start: 5, end: 5 + BLOTTER_ROWS });
  });

  it('skips missed rows before the current one', () => {
    const rows = mk(['done', 'missed', 'missed', 'now', ...Array<RowStatus>(16).fill('later')]);
    expect(blotterWindow(rows).start).toBe(3);
  });

  it('clamps late in the day so the cap stays filled', () => {
    expect(blotterWindow(busy(18, 20))).toEqual({ start: 20 - BLOTTER_ROWS, end: 20 });
  });

  it('treats ended like done when choosing the first unfinished row', () => {
    expect(blotterWindow(mk(['ended', 'done', 'now', ...Array<RowStatus>(BLOTTER_ROWS + 4).fill('later')])).start).toBe(2);
  });

  it('shows the last rows when everything is done', () => {
    expect(blotterWindow(busy(20, 20))).toEqual({ start: 20 - BLOTTER_ROWS, end: 20 });
  });
});

describe('blotterRowAt', () => {
  const v = (i: number): number => (ROW0 + i * ROWH + ROWH / 2) / BLOTTER_H;

  it('maps without an offset', () => {
    expect(blotterRowAt(v(2), 20)).toBe(2);
  });

  it('returns the absolute index with an offset', () => {
    expect(blotterRowAt(v(0), 20, 5)).toBe(5);
    expect(blotterRowAt(v(2), 20, 5)).toBe(7);
  });

  it('rejects the header and rows past the end of the window', () => {
    expect(blotterRowAt(0.01, 20, 5)).toBeNull();
    expect(blotterRowAt(v(BLOTTER_ROWS), 20, 5)).toBeNull();
    expect(blotterRowAt(v(3), 7, 5)).toBeNull();
  });
});

describe('nowY', () => {
  const hour = 3600000;

  it('sits inside the current row, in proportion to its progress', () => {
    const rows = mk(['done', 'now', 'later']);
    expect(nowY(rows, new Date(hour + 900000))).toBe(ROW0 + ROWH + ROWH / 2);
  });

  it('indexes into a windowed slice, not the full day', () => {
    const windowed = mk(['done', 'done', 'now', 'later']).slice(2);
    expect(nowY(windowed, new Date(2 * hour))).toBe(ROW0);
  });

  it('sits on the first row when now is before it', () => {
    expect(nowY(mk(['later', 'later']), new Date(-hour))).toBe(ROW0);
  });

  it('sits on the next row in a gap between rows', () => {
    expect(nowY(mk(['done', 'next']), new Date(hour - 1000))).toBe(ROW0 + ROWH);
  });

  it('sits below the last row when all rows are done', () => {
    expect(nowY(mk(['done', 'done', 'done']), new Date(10 * hour))).toBe(ROW0 + 3 * ROWH);
  });
});

describe('nowLineSpans', () => {
  it('stays out of the title column', () => {
    const [gutter, tick] = nowLineSpans(900);
    expect(gutter[0]).toBe(0);
    expect(tick[0]).toBeGreaterThan(BLOTTER_CX);
    expect(tick[1]).toBe(808);
    expect(gutter[1]).toBeLessThanOrEqual(BLOTTER_TIME_X - 6);
    expect(gutter[1]).toBeGreaterThan(gutter[0]);
  });
});

describe('ended rows', () => {
  it('mute by colour, not alpha', () => {
    for (const dark of [false, true]) {
      const P = paletteFor(dark);
      expect(rowInk('ended', P)).toEqual({ title: P.ink2, time: P.ink3, sub: P.ink3 });
      expect(rowInk('missed', P)).toEqual(rowInk('ended', P));
      expect(rowInk('later', P).title).toBe(P.ink);
    }
  });

  it('never lowers globalAlpha while drawing an ended row', () => {
    const alphas: number[] = [];
    const target: Record<string | symbol, unknown> = {
      measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    const ctx = new Proxy(target, {
      get: (t, k) => (k in t ? t[k] : () => {}),
      set: (t, k, v) => {
        if (k === 'globalAlpha') alphas.push(v as number);
        t[k] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const model = { rows: mk(['ended', 'now']), dateLabel: 'x', now: new Date(1800000) } as unknown as DeskModel;
    drawBlotter(ctx, 1000, BLOTTER_H, model, paletteFor(false));
    expect(Math.min(...alphas, 1)).toBe(1);
  });
});

describe('habitRowAt', () => {
  it('maps the card rows from the top and ignores the header and the tail', () => {
    expect(habitRowAt(115 / 420, 6)).toBe(0);
    expect(habitRowAt(145 / 420, 6)).toBe(0);
    expect(habitRowAt(180 / 420, 6)).toBe(1);
    expect(habitRowAt(369 / 420, 6)).toBe(3);
  });

  it('is null in the header, below the visible rows and beyond the habit count', () => {
    expect(habitRowAt(96 / 420, 6)).toBeNull();
    expect(habitRowAt(371 / 420, 6)).toBeNull();
    expect(habitRowAt(180 / 420, 1)).toBeNull();
    expect(habitRowAt(0, 6)).toBeNull();
  });
});

describe('daily signature', () => {
  const at = (ticked: number) =>
    ({ daily: { ticked, total: 3, sections: [{ title: 'Morning', ticked, total: 3 }] } }) as unknown as DeskModel;

  it('changes with the ticks and is stable otherwise', () => {
    expect(sigs.daily(at(1))).not.toBe(sigs.daily(at(2)));
    expect(sigs.daily(at(1))).toBe(sigs.daily(at(1)));
    expect(sigs.daily({ daily: null } as unknown as DeskModel)).toBe('-');
  });
});

describe('habits signature', () => {
  const m = { habitDayLabels: ['a'], habits: [{ id: 'h', name: 'Run', week: [1, null] }] } as unknown as DeskModel;

  it('changes with the hover state', () => {
    const base = sigs.habits(m);
    habitUi.hoverCard = true;
    const card = sigs.habits(m);
    habitUi.focused = true;
    const focused = sigs.habits(m);
    habitUi.hoverRow = 0;
    const row = sigs.habits(m);
    habitUi.hoverCard = habitUi.focused = false;
    habitUi.hoverRow = null;
    expect(new Set([base, card, focused, row]).size).toBe(4);
    expect(sigs.habits(m)).toBe(base);
  });
});
