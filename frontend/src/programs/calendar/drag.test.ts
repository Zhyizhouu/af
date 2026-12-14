import { describe, expect, it } from 'vitest';
import { dropTimes } from './drag';

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const run = (over: Partial<Parameters<typeof dropTimes>[0]>) =>
  dropTimes({ start: at(10, 9, 20), end: at(10, 11), mode: 'move', deltaMinutes: 0, deltaDays: 0, ...over });

describe('dropTimes', () => {
  it('snaps a move to 15 minutes and keeps the duration', () => {
    const { start, end } = run({ deltaMinutes: 33 });
    expect(start).toEqual(at(10, 10));
    expect(end).toEqual(at(10, 11, 40));
  });

  it('moves across days', () => {
    const { start, end } = run({ deltaDays: 2, deltaMinutes: 60 });
    expect(start).toEqual(at(12, 10, 15));
    expect(end).toEqual(at(12, 11, 55));
  });

  it('clamps a move at midnight, both ends', () => {
    const early = run({ deltaMinutes: -600 });
    expect(early.start).toEqual(at(10, 0));
    expect(early.end).toEqual(at(10, 1, 40));
    const late = run({ deltaMinutes: 900 });
    expect(late.end).toEqual(at(11, 0));
    expect(late.start).toEqual(at(10, 22, 20));
  });

  it('keeps a resize at least 15 minutes long', () => {
    expect(run({ mode: 'resize', deltaMinutes: -300 }).end).toEqual(at(10, 9, 35));
  });

  it('caps a resize at the end of the day', () => {
    const { start, end } = run({ mode: 'resize', deltaMinutes: 2000 });
    expect(start).toEqual(at(10, 9, 20));
    expect(end).toEqual(at(11, 0));
  });
});
