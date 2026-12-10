import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boundsOf, boxCorners, clampDist, clampTarget, distOf, fitCamera, frameFor, panTarget, panelWidth, poseAt, zoomLimits } from './camera';

const box = new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 0.5, 1));

function base(over: Partial<Parameters<typeof frameFor>[0]> = {}) {
  const c = new THREE.Vector3();
  box.getCenter(c);
  return {
    tcam: new THREE.PerspectiveCamera(30, 1, 0.5, 220),
    W: 1200,
    H: 800,
    portrait: false,
    sheetMode: false,
    overviewPts: boxCorners(box),
    overviewCenter: c,
    box: null as THREE.Box3 | null,
    ...over,
  };
}

describe('camera framing', () => {
  it('caps the side panel at 360 and scales with narrow views', () => {
    expect(panelWidth(2000)).toBe(360);
    expect(panelWidth(500)).toBe(190);
  });

  it('lists the eight corners of a box', () => {
    expect(boxCorners(box)).toHaveLength(8);
  });

  it('fits all points inside the margin', () => {
    const i = base();
    const c = new THREE.Vector3();
    box.getCenter(c);
    const pose = fitCamera(i.tcam, i.W, i.H, boxCorners(box), c, 58, i.W, i.H, 0.94);
    i.tcam.position.set(pose.px, pose.py, pose.pz);
    i.tcam.lookAt(c);
    i.tcam.updateMatrixWorld(true);
    for (const p of boxCorners(box)) {
      const v = p.clone().project(i.tcam);
      expect(Math.abs(v.x)).toBeLessThanOrEqual(0.94 + 1e-3);
      expect(Math.abs(v.y)).toBeLessThanOrEqual(0.94 + 1e-3);
    }
  });

  it('overview has no offset; a focused object offsets for the panel', () => {
    expect(frameFor(base())).toMatchObject({ ox: 0, oy: 0 });
    expect(frameFor(base({ box }))).toMatchObject({ ox: panelWidth(1200) / 2, oy: 0 });
  });

  it('uses a bottom sheet offset in sheet mode', () => {
    const s = frameFor(base({ box, sheetMode: true, W: 400, H: 800 }));
    expect(s.ox).toBe(0);
    expect(s.oy).toBe(Math.round(800 * 0.46) / 2);
  });
});

describe('playground camera', () => {
  const b = boundsOf(boxCorners(box));

  it('clamps the target to the desk bounds plus the margin', () => {
    expect(clampTarget(0, 0, b)).toEqual({ x: 0, z: 0 });
    expect(clampTarget(99, -99, b, 1)).toEqual({ x: 3, z: -2 });
    expect(clampTarget(-99, 99, b, 1)).toEqual({ x: -3, z: 2 });
  });

  it('limits zoom between half the start distance and the overview', () => {
    const l = zoomLimits(20, 50);
    expect(l).toEqual({ min: 10, max: 50 });
    expect(clampDist(3, l)).toBe(10);
    expect(clampDist(80, l)).toBe(50);
    expect(clampDist(25, l)).toBe(25);
    expect(zoomLimits(60, 50)).toEqual({ min: 25, max: 50 });
  });

  it('places the camera on the elevation ray at the requested distance', () => {
    const p = poseAt(1, 2, 20, 64);
    expect(distOf(p)).toBeCloseTo(20, 6);
    expect(p.tx).toBe(1);
    expect(p.tz).toBe(2);
    expect(p.py).toBeCloseTo(20 * Math.sin((64 * Math.PI) / 180), 6);
  });

  it('pans opposite to the drag and farther when zoomed out', () => {
    const near = panTarget(0, 0, 100, 0, 10, 800, 64);
    const far = panTarget(0, 0, 100, 0, 40, 800, 64);
    expect(near.x).toBeLessThan(0);
    expect(far.x).toBeCloseTo(near.x * 4, 6);
    expect(panTarget(0, 0, 0, 100, 10, 800, 64).z).toBeLessThan(0);
  });
});
