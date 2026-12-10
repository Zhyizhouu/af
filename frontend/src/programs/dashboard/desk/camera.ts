import * as THREE from 'three';

export interface CamState {
  px: number;
  py: number;
  pz: number;
  tx: number;
  ty: number;
  tz: number;
  ox: number;
  oy: number;
}

export type CamPose = Omit<CamState, 'ox' | 'oy'>;

export const overviewElev = (portrait: boolean): number => (portrait ? 64 : 58);

export const panelWidth = (W: number): number => Math.min(360, Math.round(W * 0.38));

export function boxCorners(b: THREE.Box3): THREE.Vector3[] {
  const p: THREE.Vector3[] = [];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) p.push(new THREE.Vector3(x, y, z));
  return p;
}

/** Smallest distance along the elevation ray at which every point lies inside the (aw x ah) share of a W x H view. */
export function fitCamera(
  tcam: THREE.PerspectiveCamera,
  W: number,
  H: number,
  pts: THREE.Vector3[],
  c: THREE.Vector3,
  elevDeg: number,
  aw: number,
  ah: number,
  margin: number,
): CamPose {
  tcam.aspect = W / H;
  tcam.updateProjectionMatrix();
  const ax = (aw / W) * margin;
  const ay = (ah / H) * margin;
  const el = (elevDeg * Math.PI) / 180;
  const dir = new THREE.Vector3(0, Math.sin(el), Math.cos(el));
  let lo = 3;
  let hi = 120;
  const v = new THREE.Vector3();
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    tcam.position.copy(c).addScaledVector(dir, mid);
    tcam.lookAt(c);
    tcam.updateMatrixWorld(true);
    let ok = true;
    for (let j = 0; j < pts.length && ok; j++) {
      const pt = pts[j];
      if (!pt) continue;
      v.copy(pt).project(tcam);
      if (Math.abs(v.x) > ax || Math.abs(v.y) > ay) ok = false;
    }
    if (ok) hi = mid;
    else lo = mid;
  }
  const p = c.clone().addScaledVector(dir, hi);
  return { px: p.x, py: p.y, pz: p.z, tx: c.x, ty: c.y, tz: c.z };
}

export interface FrameInput {
  tcam: THREE.PerspectiveCamera;
  W: number;
  H: number;
  portrait: boolean;
  sheetMode: boolean;
  overviewPts: THREE.Vector3[];
  overviewCenter: THREE.Vector3;
  box: THREE.Box3 | null;
}

/** Camera state for the whole desk (box null) or one object's box, leaving room for the side panel or bottom sheet. */
export function frameFor(i: FrameInput): CamState {
  if (!i.box) return { ...fitCamera(i.tcam, i.W, i.H, i.overviewPts, i.overviewCenter, overviewElev(i.portrait), i.W, i.H, 0.94), ox: 0, oy: 0 };
  const c = new THREE.Vector3();
  i.box.getCenter(c);
  const pts = boxCorners(i.box);
  if (i.sheetMode) {
    const sh = Math.round(i.H * 0.46);
    return { ...fitCamera(i.tcam, i.W, i.H, pts, c, 70, i.W, i.H - sh, 0.9), ox: 0, oy: sh / 2 };
  }
  const pw = panelWidth(i.W);
  return { ...fitCamera(i.tcam, i.W, i.H, pts, c, 70, i.W - pw, i.H, 0.9), ox: pw / 2, oy: 0 };
}

export const PG_MAX_WIDTH = 768;
export const PG_DRAG_PX = 8;
export const PG_MARGIN = 1.5;
const PG_FOV = 30;

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ZoomLimits {
  min: number;
  max: number;
}

export function boundsOf(pts: THREE.Vector3[]): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of pts) {
    b.minX = Math.min(b.minX, p.x);
    b.maxX = Math.max(b.maxX, p.x);
    b.minZ = Math.min(b.minZ, p.z);
    b.maxZ = Math.max(b.maxZ, p.z);
  }
  return b;
}

/** Keeps the look-at point inside the desk's bounding area plus a small margin. */
export function clampTarget(x: number, z: number, b: Bounds, margin = PG_MARGIN): { x: number; z: number } {
  return {
    x: Math.min(b.maxX + margin, Math.max(b.minX - margin, x)),
    z: Math.min(b.maxZ + margin, Math.max(b.minZ - margin, z)),
  };
}

/** Closest allowed is half the readable start distance; farthest is the whole-desk overview. */
export function zoomLimits(startDist: number, overviewDist: number): ZoomLimits {
  const start = Math.min(startDist, overviewDist);
  return { min: start / 2, max: overviewDist };
}

export const clampDist = (d: number, l: ZoomLimits): number => Math.min(l.max, Math.max(l.min, d));

export const distOf = (p: CamPose): number => Math.hypot(p.px - p.tx, p.py - p.ty, p.pz - p.tz);

/** Camera on the elevation ray above a point of the desk plane. */
export function poseAt(tx: number, tz: number, dist: number, elevDeg: number): CamPose {
  const el = (elevDeg * Math.PI) / 180;
  return { px: tx, py: Math.sin(el) * dist, pz: tz + Math.cos(el) * dist, tx, ty: 0, tz };
}

/** Moves the target so the desk follows a finger drag of (dxPx, dyPx); vertical drags stretch by the tilt. */
export function panTarget(tx: number, tz: number, dxPx: number, dyPx: number, dist: number, H: number, elevDeg: number): { x: number; z: number } {
  const perPx = (2 * dist * Math.tan((PG_FOV * Math.PI) / 360)) / H;
  return { x: tx - dxPx * perPx, z: tz - (dyPx * perPx) / Math.sin((elevDeg * Math.PI) / 180) };
}
