import * as THREE from 'three';
import { blotterRowAt, blotterWindow, habitRowAt } from './textures';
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
}

export function attachInput(env: InputEnv): { cancel: () => void } {
  const { cvs, win, camera, signal, pickables, meta, options, getModel, isDead, getHoverKey, getFocusKey, setHover, stampRow, setHabitRow, onRestored } = env;
  let ptype = 'mouse';
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(ev: MouseEvent): THREE.Intersection | null {
    const r = cvs.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(pickables, false)[0] ?? null;
  }
  const keyOf = (h: THREE.Intersection | null): { key: Id; face: boolean } | null => (h ? meta.get(h.object) ?? null : null);
  const onDown = (e: PointerEvent): void => {
    ptype = e.pointerType || 'mouse';
  };
  let moveEv: PointerEvent | null = null;
  let moveRaf = 0;
  const onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || !getModel()) return;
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
    if (ptype === 'touch' && getHoverKey() !== k) {
      setHover(k);
      return;
    }
    if (k === 'stamp' || getFocusKey() === k) return;
    options.onOpen(k);
  };
  const sig = { signal };
  cvs.addEventListener('pointerdown', onDown, sig);
  cvs.addEventListener('pointermove', onMove, sig);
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
