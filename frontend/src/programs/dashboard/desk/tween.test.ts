import { describe, expect, it, vi } from 'vitest';
import { createTweens, easeIO } from './tween';

function make(over: { reduced?: boolean; dead?: boolean } = {}) {
  let t = 0;
  const request = vi.fn();
  const tweens = createTweens({ reduced: over.reduced ?? false, isDead: () => over.dead ?? false, request, now: () => t });
  return { tweens, request, at: (n: number) => (t = n) };
}

describe('tween engine', () => {
  it('eases between the endpoints', () => {
    expect(easeIO(0)).toBe(0);
    expect(easeIO(1)).toBe(1);
    expect(easeIO(0.5)).toBeCloseTo(0.5);
  });

  it('interpolates and resolves at the end', async () => {
    const m = make();
    const o = { x: 0 };
    const done = vi.fn();
    void m.tweens.tw(o, { x: 10 }, 100, (p) => p).then(done);
    expect(m.request).toHaveBeenCalled();
    expect(m.tweens.step(50)).toBe(true);
    expect(o.x).toBeCloseTo(5);
    expect(m.tweens.step(100)).toBe(false);
    expect(o.x).toBe(10);
    await Promise.resolve();
    expect(done).toHaveBeenCalled();
  });

  it('applies at once when reduced, dead or zero length', async () => {
    for (const over of [{ reduced: true }, { dead: true }]) {
      const m = make(over);
      const o = { x: 0 };
      await m.tweens.tw(o, { x: 3 }, 100);
      expect(o.x).toBe(3);
      expect(m.tweens.size()).toBe(0);
    }
    const m = make();
    const o = { x: 0 };
    await m.tweens.tw(o, { x: 2 }, 0);
    expect(o.x).toBe(2);
  });

  it('resolves a superseded tween on the same object', async () => {
    const m = make();
    const o = { x: 0 };
    const first = vi.fn();
    void m.tweens.tw(o, { x: 1 }, 100).then(first);
    void m.tweens.tw(o, { x: 2 }, 100);
    await Promise.resolve();
    expect(first).toHaveBeenCalled();
    expect(m.tweens.size()).toBe(1);
  });

  it('resolves everything on destroy', async () => {
    const m = make();
    const a = vi.fn();
    void m.tweens.tw({ x: 0 }, { x: 1 }, 100).then(a);
    m.tweens.resolveAll();
    await Promise.resolve();
    expect(a).toHaveBeenCalled();
    expect(m.tweens.size()).toBe(0);
  });
});
