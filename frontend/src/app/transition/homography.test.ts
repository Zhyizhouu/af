import { describe, expect, it } from 'vitest';
import { lerpQuad, liftQuad, peelQuad, rectToQuad, toMatrix3d, type Pt, type Quad } from './homography';

const apply = (m: number[], x: number, y: number): Pt => {
  const at = (i: number) => m[i] ?? 0;
  const wv = at(3) * x + at(7) * y + at(15);
  return { x: (at(0) * x + at(4) * y + at(12)) / wv, y: (at(1) * x + at(5) * y + at(13)) / wv };
};

describe('rectToQuad', () => {
  it('gives identity for the rect itself', () => {
    const m = rectToQuad(100, 200, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
      { x: 0, y: 200 },
    ]);
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    m.forEach((v, i) => expect(v).toBeCloseTo(id[i] ?? NaN, 10));
  });

  it('sends the corners of a 100 x 200 rect onto a trapezoid', () => {
    const quad: Quad = [
      { x: 30, y: 10 },
      { x: 170, y: 20 },
      { x: 220, y: 260 },
      { x: -10, y: 240 },
    ];
    const m = rectToQuad(100, 200, quad);
    const corners: Pt[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
      { x: 0, y: 200 },
    ];
    corners.forEach((c, i) => {
      const r = apply(m, c.x, c.y);
      const q = quad[i] as Pt;
      expect(Math.abs(r.x - q.x)).toBeLessThan(1e-6);
      expect(Math.abs(r.y - q.y)).toBeLessThan(1e-6);
    });
  });

  it('falls back to affine for a degenerate quad and stays finite', () => {
    const quad: Quad = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 0 },
      { x: 0, y: 0 },
    ];
    const m = rectToQuad(10, 10, quad);
    expect(m.every(Number.isFinite)).toBe(true);
    expect(m.at(3)).toBe(0);
    expect(m.at(7)).toBe(0);
  });

  it('formats a matrix3d string', () => {
    expect(toMatrix3d([1, 2, 3])).toBe('matrix3d(1,2,3)');
  });
});

describe('lerpQuad and liftQuad', () => {
  const a: Quad = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const b: Quad = [
    { x: 10, y: 20 },
    { x: 30, y: 20 },
    { x: 30, y: 40 },
    { x: 10, y: 40 },
  ];

  it('interpolates corners', () => {
    const q = lerpQuad(a, b, 0.5);
    expect(q[0]).toEqual({ x: 5, y: 10 });
    expect(q[2]).toEqual({ x: 20, y: 25 });
    expect(lerpQuad(a, b, 0)).toEqual(a);
    expect(lerpQuad(a, b, 1)).toEqual(b);
  });

  it('raises and grows about the centre', () => {
    const q = liftQuad(a, 1, 20, 0.5);
    expect(q[0]).toEqual({ x: -2.5, y: -22.5 });
    expect(q[2]).toEqual({ x: 12.5, y: -7.5 });
  });

  it('is a no-op at lift 0', () => {
    expect(liftQuad(a, 0, 20, 0.5)).toEqual(a);
  });

  it('peel leaves the quad alone at 0 degrees', () => {
    expect(peelQuad(a, 0)).toEqual(a);
  });

  it('peel widens and lifts the top edge relative to the bottom', () => {
    const q = peelQuad(a, 8);
    const top = q[1].x - q[0].x;
    const bottom = q[2].x - q[3].x;
    expect(top).toBeGreaterThan(bottom);
    expect(top).toBeGreaterThan(10);
    expect(q[0].y).toBeGreaterThan(0);
    expect(q[3].y).toBeLessThan(10);
  });
});
