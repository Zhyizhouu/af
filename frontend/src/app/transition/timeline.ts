export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const X = (t: number) => ((ax * t + bx) * t + cx) * t;
  const Y = (t: number) => ((ay * t + by) * t + cy) * t;
  const dX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = X(t) - x;
      if (Math.abs(e) < 1e-6) return Y(t);
      const d = dX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = 0.5;
    for (let i = 0; i < 40; i++) {
      if (X(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return Y(t);
  };
}

export const STD = cubicBezier(0.2, 0, 0, 1);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const seg = (t: number, a: number, b: number): number => clamp((t - a) / (b - a), 0, 1);

export const ENTER_MS = 1000;
export const BACK_MS = 720;
export const ACCORDION_START = 480;
export const PANEL_MS = 260;

const peelShape = (q: number) => Math.sin(Math.PI * q) * q * q * (1 - q);

let peelMax = 0;
for (let i = 0; i <= 1000; i++) peelMax = Math.max(peelMax, peelShape(i / 1000));
const PEEL = 8 / peelMax;

export interface LiftFrame {
  press: number;
  p: number;
  lift: number;
  peel: number;
  deskAmount: number;
  headerAmount: number;
}

export function liftFrame(t: number): LiftFrame {
  const press = STD(seg(t, 0, 80)) - STD(seg(t, 80, 200));
  const p = STD(seg(t, 80, 900));
  const lift = Math.sin(Math.PI * p);
  const peel = PEEL * lift * p * p * (1 - p);
  const headerAmount = STD(seg(t, 820, 1000));
  return {
    press,
    p,
    lift,
    peel,
    deskAmount: STD(seg(t, 360, 900)),
    headerAmount,
  };
}

export function panelAngle(t: number, index: number, stagger: number): number | null {
  const start = ACCORDION_START + index * stagger;
  if (t <= start) return null;
  const w = seg(t, start, start + PANEL_MS);
  if (w >= 1) return 0;
  return 90 * (1 - STD(w)) - 2 * Math.sin(Math.PI * seg(w, 0.45, 1));
}

export function accordionStagger(panelCount: number): number {
  return Math.min(35, 160 / Math.max(1, panelCount - 1));
}

export function backTime(elapsed: number, from: number = ENTER_MS): number {
  return clamp(from - (elapsed * ENTER_MS) / BACK_MS, 0, ENTER_MS);
}

export function enterTime(elapsed: number, from: number = 0): number {
  return clamp(from + elapsed, 0, ENTER_MS);
}
