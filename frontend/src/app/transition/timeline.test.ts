import { describe, expect, it } from 'vitest';
import {
  ACCORDION_START,
  BACK_MS,
  ENTER_MS,
  PANEL_MS,
  STD,
  accordionStagger,
  backTime,
  enterTime,
  liftFrame,
  panelAngle,
  seg,
} from './timeline';

describe('liftFrame', () => {
  it('starts at rest', () => {
    const f = liftFrame(0);
    expect(f.press).toBe(0);
    expect(f.p).toBe(0);
    expect(f.lift).toBe(0);
    expect(f.peel).toBe(0);
    expect(f.deskAmount).toBe(0);
    expect(f.headerAmount).toBe(0);
  });

  it('presses fully down at 80 ms', () => {
    const f = liftFrame(80);
    expect(f.press).toBeCloseTo(STD(1), 10);
    expect(f.p).toBe(0);
  });

  it('matches the prototype formulas at 300 ms', () => {
    const f = liftFrame(300);
    const p = STD(seg(300, 80, 900));
    expect(f.press).toBeCloseTo(STD(1) - STD(1), 10);
    expect(f.p).toBeCloseTo(p, 12);
    expect(f.lift).toBeCloseTo(Math.sin(Math.PI * p), 12);
    expect(f.deskAmount).toBe(0);
    expect(f.headerAmount).toBe(0);
  });

  it('reaches p = 1 exactly at 900 ms', () => {
    const f = liftFrame(900);
    expect(f.p).toBe(1);
    expect(f.lift).toBeCloseTo(0, 12);
    expect(f.peel).toBeCloseTo(0, 12);
    expect(f.deskAmount).toBe(1);
  });

  it('finishes the header at 1000 ms', () => {
    const f = liftFrame(1000);
    expect(f.headerAmount).toBe(1);
  });

  it('peel peaks at 8 degrees', () => {
    let max = 0;
    for (let t = 0; t <= 1000; t += 0.5) max = Math.max(max, liftFrame(t).peel);
    expect(Math.abs(max - 8)).toBeLessThan(0.05);
  });
});

describe('panelAngle', () => {
  const stagger = accordionStagger(7);

  it('is hidden before it starts', () => {
    expect(panelAngle(0, 0, stagger)).toBeNull();
    expect(panelAngle(ACCORDION_START, 0, stagger)).toBeNull();
    expect(panelAngle(ACCORDION_START + 2 * stagger, 3, stagger)).toBeNull();
  });

  it('is 0 once done', () => {
    expect(panelAngle(ACCORDION_START + PANEL_MS, 0, stagger)).toBe(0);
    expect(panelAngle(ENTER_MS, 6, stagger)).toBe(0);
  });

  it('settles with a 2 degree overshoot', () => {
    let min = Infinity;
    let prev = Infinity;
    let fell = true;
    for (let t = ACCORDION_START + 1; t < ACCORDION_START + PANEL_MS; t += 1) {
      const a = panelAngle(t, 0, stagger) as number;
      min = Math.min(min, a);
      const w = seg(t, ACCORDION_START, ACCORDION_START + PANEL_MS);
      if (w < 0.45 && a > prev + 1e-9) fell = false;
      prev = a;
    }
    expect(fell).toBe(true);
    expect(min).toBeLessThan(0);
    expect(min).toBeGreaterThan(-2.01);
  });
});

describe('accordionStagger', () => {
  it('ends the last of 7 panels by 900 ms', () => {
    expect(ACCORDION_START + 6 * accordionStagger(7) + PANEL_MS).toBeLessThanOrEqual(900 + 1e-9);
  });

  it('is the 35 ms cap for zero or one panel', () => {
    expect(accordionStagger(1)).toBe(35);
    expect(accordionStagger(0)).toBe(35);
  });

  it('caps at 35 ms and spreads wider counts', () => {
    expect(accordionStagger(3)).toBe(35);
    expect(accordionStagger(7)).toBeCloseTo(26.6667, 3);
  });
});

describe('backTime', () => {
  it('maps the back run onto the reversed enter clock', () => {
    expect(backTime(0)).toBe(ENTER_MS);
    expect(backTime(BACK_MS)).toBe(0);
    expect(backTime(BACK_MS / 2)).toBeCloseTo(ENTER_MS / 2, 10);
  });

  it('clamps outside the run', () => {
    expect(backTime(-50)).toBe(ENTER_MS);
    expect(backTime(BACK_MS + 100)).toBe(0);
  });
});

describe('mid-motion reversals', () => {
  it('backTime starts from the given clock and runs at the back rate', () => {
    expect(backTime(0, 400)).toBe(400);
    expect(backTime(BACK_MS / 4, 400)).toBeCloseTo(400 - ENTER_MS / 4, 10);
    expect(backTime(BACK_MS, 400)).toBe(0);
  });

  it('enterTime starts from the given clock and clamps', () => {
    expect(enterTime(0)).toBe(0);
    expect(enterTime(100, 300)).toBe(400);
    expect(enterTime(900, 300)).toBe(ENTER_MS);
    expect(enterTime(-50, 20)).toBe(0);
  });
});
