export type Pt = { x: number; y: number };
export type Quad = [Pt, Pt, Pt, Pt];

/** The element must be position fixed at the viewport origin (left 0, top 0) with transform-origin 0 0 for the result to land in viewport coordinates. */
export function rectToQuad(w: number, h: number, quad: Quad): number[] {
  const [p0, p1, p2, p3] = quad;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let hh = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = p1.x - p2.x;
    const dx2 = p3.x - p2.x;
    const dy1 = p1.y - p2.y;
    const dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    const ng = den !== 0 ? (sx * dy2 - dx2 * sy) / den : 0;
    const nh = den !== 0 ? (dx1 * sy - sx * dy1) / den : 0;
    const ok = Math.abs(den) > 1e-9 && 1 + ng > 1e-6 && 1 + nh > 1e-6 && 1 + ng + nh > 1e-6;
    if (ok) {
      g = ng;
      hh = nh;
    }
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + hh * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + hh * p3.y;
  return [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, p0.x, p0.y, 0, 1];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function lerpQuad(a: Quad, b: Quad, p: number): Quad {
  const f = (u: Pt, v: Pt): Pt => ({ x: lerp(u.x, v.x, p), y: lerp(u.y, v.y, p) });
  return [f(a[0], b[0]), f(a[1], b[1]), f(a[2], b[2]), f(a[3], b[3])];
}

export function liftQuad(q: Quad, lift: number, raise: number, grow: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const s = 1 + grow * lift;
  const f = (pt: Pt): Pt => ({ x: cx + (pt.x - cx) * s, y: cy + (pt.y - cy) * s - raise * lift });
  return [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
}

export const PERSPECTIVE = 1500;

export function peelQuad(q: Quad, deg: number, perspective: number = PERSPECTIVE): Quad {
  if (deg === 0) return q;
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const a = (deg * Math.PI) / 180;
  const f = (pt: Pt): Pt => {
    const dy = pt.y - cy;
    const k = perspective / (perspective + dy * Math.sin(a));
    return { x: cx + (pt.x - cx) * k, y: cy + dy * Math.cos(a) * k };
  };
  return [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
}

export function toMatrix3d(m: number[]): string {
  return `matrix3d(${m.join(',')})`;
}
