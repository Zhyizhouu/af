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
  if (!i.box) return { ...fitCamera(i.tcam, i.W, i.H, i.overviewPts, i.overviewCenter, i.portrait ? 64 : 58, i.W, i.H, 0.94), ox: 0, oy: 0 };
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
