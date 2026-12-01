import type { Pt, Quad } from '../../../app/transition/homography';
export interface ViewRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** World corners through a column-major view-projection matrix into viewport CSS px; null when behind the camera or fully outside the rect. */
export function projectQuad(
  corners: readonly (readonly [number, number, number])[],
  viewProj: ArrayLike<number>,
  rect: ViewRect,
): Quad | null {
  if (corners.length !== 4 || rect.width <= 0 || rect.height <= 0) return null;
  const m = (i: number): number => viewProj[i] ?? 0;
  const out: Pt[] = [];
  for (const [x, y, z] of corners) {
    const w = m(3) * x + m(7) * y + m(11) * z + m(15);
    if (w <= 1e-6) return null;
    const nx = (m(0) * x + m(4) * y + m(8) * z + m(12)) / w;
    const ny = (m(1) * x + m(5) * y + m(9) * z + m(13)) / w;
    out.push({ x: rect.left + (nx * 0.5 + 0.5) * rect.width, y: rect.top + (-ny * 0.5 + 0.5) * rect.height });
  }
  const xs = out.map((p) => p.x);
  const ys = out.map((p) => p.y);
  if (
    Math.max(...xs) < rect.left ||
    Math.min(...xs) > rect.left + rect.width ||
    Math.max(...ys) < rect.top ||
    Math.min(...ys) > rect.top + rect.height
  ) {
    return null;
  }
  return out as Quad;
}
