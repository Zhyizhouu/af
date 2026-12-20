import * as THREE from 'three';
import { blotterRowAt, blotterWindow, habitRowAt } from './textures';
import { PG_DRAG_PX } from './camera';
import type { DeskModel, DeskObjectId, DeskSceneOptions } from './types';

type Id = DeskObjectId;

export interface InputEnv {
  cvs: HTMLCanvasElement;
  win: Window;
  camera: THREE.PerspectiveCamera;
  signal: AbortSignal;
  pickables: THREE.Mesh[];
  meta: Map<THREE.Object3D, { key: Id; face: boolean }>;
  options: DeskSceneOptions;
  getModel: () => DeskModel | null;
  isDead: () => boolean;
  getHoverKey: () => Id | null;
  getFocusKey: () => Id | null;
  setHover: (k: Id | null) => void;
  stampRow: (i: number) => Promise<void>;
  setHabitRow: (row: number | null) => void;
  onRestored: () => void;
  isPlayground: () => boolean;
  onPan: (dxPx: number, dyPx: number) => void;
  onZoom: (factor: number) => void;
}

export function attachInput(env: InputEnv): { cancel: () => void } {
  const { cvs, win, camera, signal, pickables, meta, options, getModel, isDead, getHoverKey, getFocusKey, setHover, stampRow, setHabitRow, onRestored, isPlayground, onPan, onZoom } = env;
  let ptype = 'mouse';
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(ev: MouseEvent): THREE.Intersection | null {
    const r = cvs.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(pickables, false).find((hit) => shown(hit.object)) ?? null;
  }
  const shown = (o: THREE.Object3D | null): boolean => o === null || (o.visible && shown(o.parent));
  const keyOf = (h: THREE.Intersection | null): { key: Id; face: boolean } | null => (h ? meta.get(h.object) ?? null : null);
  const pts = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0 };
  let dragging = false;
  let multi = false;
  let suppress = false;
  let pinchDist = 0;
  const gap = (): number => {
    const [a, b] = [...pts.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onDown = (e: PointerEvent): void => {
    ptype = e.pointerType || 'mouse';
    if (!isPlayground() || pts.size >= 2) return;
    if (pts.size === 0) {
      suppress = dragging = multi = false;
      start = { x: e.clientX, y: e.clientY };
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      cvs.setPointerCapture?.(e.pointerId);
    } catch {
      pts.delete(e.pointerId);
    }
    if (pts.size === 2) {
      multi = true;
      pinchDist = gap();
    }
  };
  const gesture = (e: PointerEvent): void => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (getFocusKey() !== null) return;
    if (pts.size === 2) {
      const g = gap();
      if (pinchDist > 0 && g > 0) onZoom(g / pinchDist);
      pinchDist = g;
      return;
    }
    if (multi) return;
    if (!dragging) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= PG_DRAG_PX) return;
      dragging = true;
      setHover(null);
      env.options.onDrag?.();
      onPan(e.clientX - start.x, e.clientY - start.y);
      return;
    }
    onPan(dx, dy);
  };
  const onUp = (e: PointerEvent): void => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size === 1) pinchDist = 0;
    if (pts.size > 0) return;
    suppress = dragging || multi;
    dragging = multi = false;
  };
  const onWheel = (e: WheelEvent): void => {
    if (!isPlayground() || getFocusKey() !== null) return;
    e.preventDefault();
    onZoom(Math.exp(-e.deltaY * 0.0015));
  };
  let moveEv: PointerEvent | null = null;
  let moveRaf = 0;
  const onMove = (e: PointerEvent): void => {
    if (pts.size > 0) gesture(e);
    if (e.pointerType === 'touch' || dragging || multi || !getModel()) return;
    moveEv = e;
    if (moveRaf) return;
    moveRaf = win.requestAnimationFrame(() => {
      moveRaf = 0;
      const ev = moveEv;
      moveEv = null;
      if (isDead() || !ev || !getModel()) return;
      const h = pick(ev);
      const info = keyOf(h);
      setHover(info?.key ?? null);
      if (getFocusKey() === 'habits') {
        const m = getModel();
        setHabitRow(m && h?.uv && info?.key === 'habits' && info.face ? habitRowAt(1 - h.uv.y, m.habits.length) : null);
      }
    });
  };
  const onLeave = (): void => {
    moveEv = null;
    if (ptype !== 'touch') setHover(null);
  };
  const onLost = (e: Event): void => e.preventDefault();
  const onClick = (e: MouseEvent): void => {
    const model = getModel();
    if (!model) return;
    if (suppress) {
      suppress = false;
      return;
    }
    const h = pick(e);
    const info = keyOf(h);
    if (!h || !info) {
      setHover(null);
      return;
    }
    const k = info.key;
    if (getFocusKey() === 'calendar' && k === 'calendar' && info.face) {
      const row = h.uv ? blotterRowAt(1 - h.uv.y, model.rows.length, blotterWindow(model.rows).start) : null;
      const r = row === null ? undefined : model.rows[row];
      if (row === null || !r) return;
      if (r.stampable) void stampRow(row);
      else options.onOpen('calendar');
      return;
    }
    if (getFocusKey() === 'habits' && k === 'habits' && info.face) {
      const row = h.uv ? habitRowAt(1 - h.uv.y, model.habits.length) : null;
      const hb = row === null ? undefined : model.habits[row];
      if (hb) options.onToggleHabit(hb.id);
      return;
    }
    if (ptype === 'touch' && !isPlayground() && getHoverKey() !== k) {
      setHover(k);
      return;
    }
    if (k === 'stamp' || getFocusKey() === k) return;
    options.onOpen(k);
  };
  const sig = { signal };
  cvs.addEventListener('pointerdown', onDown, sig);
  cvs.addEventListener('pointermove', onMove, sig);
  cvs.addEventListener('pointerup', onUp, sig);
  cvs.addEventListener('pointercancel', onUp, sig);
  cvs.addEventListener('wheel', onWheel, { signal, passive: false });
  cvs.addEventListener('pointerleave', onLeave, sig);
  cvs.addEventListener('click', onClick, sig);
  cvs.addEventListener('webglcontextlost', onLost, sig);
  cvs.addEventListener('webglcontextrestored', onRestored, sig);

  return {
    cancel(): void {
      if (moveRaf) win.cancelAnimationFrame(moveRaf);
      moveRaf = 0;
    },
  };
}
