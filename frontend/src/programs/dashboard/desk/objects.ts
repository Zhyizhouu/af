import * as THREE from 'three';
import type { DeskModel, DeskObjectId } from './types';
import {
  BLOTTER_H,
  BLOTTER_PPU,
  BLOTTER_W,
  drawBlotter,
  drawBoardLabel,
  drawCard,
  drawCardAlpha,
  drawCassette,
  drawEnvelope,
  drawFolder,
  drawLedgerL,
  drawLedgerR,
  drawNote,
  drawPlanner,
  drawQR,
  drawRadio,
  drawSheet,
  drawStampTop,
  drawTab,
  drawTimesheet,
  sigs,
} from './textures';
import type { Painter } from './textures';

type Id = DeskObjectId;

export const PAD_TOP = 0.145;
export const BLT_WU = BLOTTER_W / BLOTTER_PPU;
export const BLT_DU = BLOTTER_H / BLOTTER_PPU;
/** Sheet-count stand-in (a medium-thick pad) when there is no checklist. */
const NO_CHECKLIST_PAD_TOTAL = 86;
const BOOK_W = 2.3;
const BOOK_D = 3.2;
const PPU = 240;
const MAX_STACK = 12;

export interface Tex {
  cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  draw: Painter;
  sig: (m: DeskModel) => string;
  last: string | null;
  alpha: { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; draw: Painter } | null;
  w: number;
  d: number;
}

export interface Obj {
  group: THREE.Group;
  node: THREE.Object3D;
  baseY: number;
  cur: number;
  tgt: number;
  box: THREE.Box3;
}

function rrShape(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export interface ObjectEnv {
  doc: Document;
  aniso: number;
  scene: THREE.Scene;
  texList: Tex[];
}

export interface DeskObjects {
  OBJ: Record<Id, Obj>;
  pickables: THREE.Mesh[];
  meta: Map<THREE.Object3D, { key: Id; face: boolean }>;
  paper: Partial<Record<Id, THREE.Mesh>>;
  themed: { m: THREE.MeshStandardMaterial; l: string; d: string }[];
  stampG: THREE.Group | null;
  syncClip(m: DeskModel): boolean;
  syncTodo(m: DeskModel): boolean;
}

export function buildObjects(env: ObjectEnv): DeskObjects {
  const { doc, aniso, scene, texList } = env;
  const paper: Partial<Record<Id, THREE.Mesh>> = {};
  const themed: { m: THREE.MeshStandardMaterial; l: string; d: string }[] = [];
  const mat = (hex: string, rough = 0.85, metal = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
  const tm = (l: string, d: string, rough?: number): THREE.MeshStandardMaterial => {
    const m = mat(l, rough);
    themed.push({ m, l, d });
    return m;
  };

  function rbox(w: number, h: number, d: number, m: THREE.Material, r = 0.05, bs = 0.018): THREE.Mesh {
    const bt = Math.min(bs, h / 3);
    const g = new THREE.ExtrudeGeometry(rrShape(w - 2 * bs, d - 2 * bs, Math.max(0.001, r - bs)), {
      depth: h - 2 * bt,
      bevelEnabled: true,
      bevelThickness: bt,
      bevelSize: bs,
      bevelSegments: 2,
      curveSegments: 6,
    });
    g.translate(0, 0, bt);
    g.rotateX(-Math.PI / 2);
    const me = new THREE.Mesh(g, m);
    me.castShadow = true;
    me.receiveShadow = true;
    return me;
  }
  function decal(t: Tex, y: number, clear = false): THREE.Mesh {
    const me = new THREE.Mesh(
      new THREE.PlaneGeometry(t.w, t.d),
      new THREE.MeshStandardMaterial({ map: t.tex, roughness: 0.9, metalness: 0, transparent: clear, polygonOffset: clear, polygonOffsetFactor: -1 }),
    );
    me.rotation.x = -Math.PI / 2;
    me.position.y = y;
    me.receiveShadow = true;
    return me;
  }
  function cyl(r: number, h: number, m: THREE.Material, seg = 20): THREE.Mesh {
    const me = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
    me.castShadow = true;
    me.receiveShadow = true;
    return me;
  }

  function mkTex(wU: number, dU: number, ppu: number, draw: Painter, sig: (m: DeskModel) => string, drawAlpha?: Painter): Tex {
    const cv = doc.createElement('canvas');
    cv.width = Math.round(wU * ppu);
    cv.height = Math.round(dU * ppu);
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('2d canvas unavailable');
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    let alpha: Tex['alpha'] = null;
    if (drawAlpha) {
      const ac = doc.createElement('canvas');
      ac.width = cv.width;
      ac.height = cv.height;
      const actx = ac.getContext('2d');
      if (!actx) throw new Error('2d canvas unavailable');
      alpha = { cv: ac, ctx: actx, tex: new THREE.CanvasTexture(ac), draw: drawAlpha };
    }
    const t: Tex = { cv, ctx, tex, draw, sig, last: null, alpha, w: wU, d: dU };
    texList.push(t);
    return t;
  }

  const OBJ = {} as Record<Id, Obj>;
  const pickables: THREE.Mesh[] = [];
  const meta = new Map<THREE.Object3D, { key: Id; face: boolean }>();
  let stampG: THREE.Group | null = null;

  function tag(g: THREE.Object3D, key: Id): void {
    g.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        meta.set(m, { key, face: false });
        pickables.push(m);
      }
    });
  }
  function register(key: Id, g: THREE.Group, node?: THREE.Object3D, baseY = 0): void {
    tag(g, key);
    OBJ[key] = { group: g, node: node ?? g, baseY, cur: 0, tgt: 0, box: new THREE.Box3() };
    scene.add(g);
  }

  function buildCalendar(): void {
    const g = new THREE.Group();
    g.add(rbox(BLT_WU + 0.3, 0.09, BLT_DU + 0.3, mat('#3a413d', 0.8), 0.08, 0.03));
    const t = mkTex(BLT_WU, BLT_DU, BLOTTER_PPU, drawBlotter, sigs.blotter);
    const d = decal(t, 0.092);
    g.add(d);
    register('calendar', g);
    meta.set(d, { key: 'calendar', face: true });
    paper.calendar = d;
  }

  const clip = { layers: [] as THREE.Mesh[], plate: null as THREE.Mesh | null, bar: null as THREE.Mesh | null, sheet: null as THREE.Mesh | null, total: -1 };
  function buildClip(): void {
    const g = new THREE.Group();
    g.add(rbox(3.0, 0.08, 4.2, mat('#a88f6c', 0.8), 0.07, 0.02));
    for (let i = 0; i < 7; i++) {
      const L = rbox(2.6, 1, 3.5, tm(i % 2 ? '#ecebe3' : '#f4f3ec', i % 2 ? '#c9ccc3' : '#d3d6cd', 0.95), 0.01, 0.005);
      L.position.x = ((i % 3) - 1) * 0.012;
      L.position.z = -0.2 + (i % 2 ? 0.01 : -0.008);
      g.add(L);
      clip.layers.push(L);
    }
    const metal = mat('#aeb4b0', 0.4, 0.55);
    const plate = rbox(1.3, 0.05, 0.5, metal, 0.03, 0.01);
    plate.position.z = -1.82;
    g.add(plate);
    const bar = cyl(0.06, 1.5, metal, 16);
    bar.rotation.z = Math.PI / 2;
    bar.position.z = -1.98;
    g.add(bar);
    const st = mkTex(2.6, 3.5, 200, drawSheet, sigs.sheet);
    const sd = decal(st, 0);
    sd.position.z = -0.2;
    g.add(sd);
    const lt = mkTex(2.0, 0.4, 200, drawBoardLabel, sigs.none);
    const ld = decal(lt, 0.082, true);
    ld.position.z = 1.8;
    g.add(ld);
    clip.plate = plate;
    clip.bar = bar;
    clip.sheet = sd;
    register('checklist', g);
  }
  function syncClip(m: DeskModel): boolean {
    const total = m.checklist ? m.checklist.total : NO_CHECKLIST_PAD_TOTAL;
    if (total === clip.total || !clip.plate || !clip.bar || !clip.sheet) return false;
    clip.total = total;
    const TH = Math.min(0.36, 0.03 + total * 0.0026);
    const lh = TH / clip.layers.length;
    clip.layers.forEach((L, i) => {
      L.scale.y = lh;
      L.position.y = 0.08 + i * lh;
    });
    const top = 0.08 + TH;
    clip.plate.position.y = top;
    clip.bar.position.y = top + 0.09;
    clip.sheet.position.y = top + 0.002;
    return true;
  }

  const todoParts: { body: THREE.Mesh | null; wrapG: THREE.Group | null; open: number } = { body: null, wrapG: null, open: -1 };
  function buildTodo(): void {
    const g = new THREE.Group();
    const body = rbox(1.7, 1, 1.7, tm('#e4d88e', '#bcb274', 0.9), 0.05, 0.01);
    g.add(body);
    const t = mkTex(1.6, 1.6, 200, drawNote, sigs.note);
    const wrapG = new THREE.Group();
    wrapG.add(decal(t, 0));
    wrapG.rotation.y = 0.05;
    g.add(wrapG);
    todoParts.body = body;
    todoParts.wrapG = wrapG;
    register('todo', g);
  }
  function syncTodo(m: DeskModel): boolean {
    const open = m.todos.open;
    if (open === todoParts.open || !todoParts.body || !todoParts.wrapG) return false;
    todoParts.open = open;
    const th = 0.06 + Math.min(open, MAX_STACK) * 0.05;
    todoParts.body.scale.y = th;
    todoParts.wrapG.position.y = th + 0.002;
    return true;
  }

  function buildHabits(): void {
    const g = new THREE.Group();
    const t = mkTex(3.4, 2.1, 200, drawCard, sigs.habits, drawCardAlpha);
    const alphaTex = t.alpha?.tex;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(t.w, t.d), new THREE.MeshStandardMaterial({ map: t.tex, alphaMap: alphaTex, alphaTest: 0.5, roughness: 0.9, side: THREE.DoubleSide }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.03;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);
    const bot = new THREE.Mesh(new THREE.PlaneGeometry(t.w, t.d), new THREE.MeshStandardMaterial({ color: '#8f8870', alphaMap: alphaTex, alphaTest: 0.5, roughness: 0.95 }));
    bot.rotation.x = -Math.PI / 2;
    bot.position.y = 0.012;
    bot.receiveShadow = true;
    g.add(bot);
    register('habits', g);
  }

  function buildTasks(): void {
    const g = new THREE.Group();
    const manila = tm('#d9c58c', '#aa9a68', 0.9);
    g.add(rbox(3.2, 0.05, 2.3, manila, 0.05, 0.015));
    const tab = rbox(1.1, 0.05, 0.3, manila, 0.05, 0.015);
    tab.position.set(-1.0, 0, -1.27);
    g.add(tab);
    const front = rbox(3.2, 0.04, 2.0, tm('#dfcd96', '#b3a371', 0.9), 0.05, 0.015);
    front.position.set(0, 0.05, 0.15);
    g.add(front);
    const ft = mkTex(3.0, 1.8, 200, drawFolder, sigs.tasks);
    const fd = decal(ft, 0.094);
    fd.position.z = 0.15;
    g.add(fd);
    const tt = mkTex(1.0, 0.26, 260, drawTab, sigs.none);
    const td = decal(tt, 0.052, true);
    td.position.set(-1.0, 0, -1.27);
    g.add(td);
    register('tasks', g);
  }

  function buildStamp(): void {
    const pad = new THREE.Group();
    pad.add(rbox(1.2, 0.14, 0.9, mat('#4c5551', 0.5, 0.25), 0.06, 0.02));
    const ink = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), mat('#2f5545', 0.35));
    ink.rotation.x = -Math.PI / 2;
    ink.position.y = 0.143;
    ink.receiveShadow = true;
    pad.add(ink);
    const s = new THREE.Group();
    s.add(rbox(0.6, 0.06, 0.4, mat('#232825', 0.9), 0.03, 0.015));
    const wood = rbox(0.7, 0.42, 0.5, mat('#a98657', 0.7), 0.05, 0.02);
    wood.position.y = 0.06;
    s.add(wood);
    const kt = mkTex(0.62, 0.42, 260, drawStampTop, sigs.none);
    s.add(decal(kt, 0.482));
    stampG = s;
    register('stamp', pad, s, PAD_TOP);
    tag(s, 'stamp');
    scene.add(s);
  }

  function buildRadio(): void {
    const g = new THREE.Group();
    g.add(rbox(1.7, 0.45, 1.0, mat('#2f3a36', 0.55, 0.1), 0.12, 0.04));
    const t = mkTex(1.5, 0.8, 200, drawRadio, sigs.none);
    g.add(decal(t, 0.452));
    const kn = mat('#8d958f', 0.4, 0.4);
    for (const z of [-0.15, 0.15]) {
      const k = cyl(0.1, 0.1, kn, 20);
      k.position.set(0.68, 0.5, z);
      g.add(k);
    }
    const ant = cyl(0.014, 1.2, mat('#aeb4b0', 0.4, 0.5), 8);
    ant.position.set(-0.55, 0.9, -0.3);
    ant.rotation.z = -0.45;
    g.add(ant);
    register('ai', g);
  }
  function buildCassette(): void {
    const g = new THREE.Group();
    g.add(rbox(1.5, 0.1, 0.95, mat('#b9beb4', 0.5), 0.06, 0.02));
    const t = mkTex(1.44, 0.88, 200, drawCassette, sigs.none);
    g.add(decal(t, 0.102));
    register('audio', g);
  }
  function buildQR(): void {
    const g = new THREE.Group();
    g.add(rbox(1.3, 0.04, 1.3, tm('#f4f3ec', '#cfd2c9', 0.9), 0.04, 0.01));
    const t = mkTex(1.2, 1.2, 200, drawQR, sigs.none);
    g.add(decal(t, 0.042));
    register('qr', g);
  }

  function stand(w: number, h: number, th: number, m: THREE.Material, lean: number): THREE.Group {
    const pg = new THREE.Group();
    pg.add(rbox(w, th, h, m, 0.04, Math.min(0.015, th / 2.5)));
    const phi = Math.PI / 2 - (lean * Math.PI) / 180;
    pg.rotation.x = phi;
    pg.position.set(0, (Math.sin(phi) * h) / 2 + 0.03, (-Math.cos(phi) * h) / 2);
    return pg;
  }
  function buildLedger(): void {
    const g = new THREE.Group();
    g.add(rbox(5.2, 0.1, 3.5, tm('#34463e', '#2a3a33', 0.95), 0.08, 0.03));
    const spine = cyl(0.13, 3.58, tm('#4b6556', '#3a5144', 0.9), 20);
    spine.rotation.x = Math.PI / 2;
    spine.position.y = 0.06;
    g.add(spine);
    const n = 8;
    const th = 0.2;
    const lh = th / n;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const L = rbox(BOOK_W - (i % 2 ? 0.012 : 0), lh, BOOK_D - (i % 2 ? 0.01 : 0), tm(i % 2 ? '#e9e8df' : '#f5f4ec', i % 2 ? '#bfc2b8' : '#cfd2c8', 0.95), 0.01, 0.004);
        L.position.set(side * 1.2, 0.1 + i * lh, 0);
        g.add(L);
      }
      const t = mkTex(BOOK_W, BOOK_D, PPU, side < 0 ? drawLedgerL : drawLedgerR, side < 0 ? sigs.ledgerL : sigs.ledgerR);
      const d = decal(t, 0.1 + th + 0.003);
      d.position.x = side * 1.2;
      g.add(d);
    }
    register('ledger', g);
  }
  function buildPlanner(): void {
    const g = new THREE.Group();
    const pg = stand(4.6, 3.0, 0.07, tm('#efeee6', '#b9bdb2', 0.9), 25);
    const t = mkTex(4.6, 3.0, 200, drawPlanner, sigs.planner);
    pg.add(decal(t, 0.073));
    g.add(pg);
    const wood = mat('#a98657', 0.7);
    for (const x of [-1.7, 1.7]) {
      const f = rbox(0.5, 0.12, 0.95, wood, 0.04, 0.015);
      f.position.set(x, 0, 0.18);
      g.add(f);
    }
    register('planner', g);
  }
  function buildTimesheet(): void {
    const g = new THREE.Group();
    const metal = mat('#aeb4b0', 0.4, 0.55);
    const base = rbox(2.0, 0.1, 0.6, mat('#4c5551', 0.5, 0.25), 0.05, 0.02);
    base.position.set(0, 0, 0.12);
    g.add(base);
    const pg = stand(1.9, 1.3, 0.035, tm('#f4f3ec', '#cfd2c9', 0.9), 28);
    pg.position.y += 0.1;
    const t = mkTex(1.9, 1.3, 260, drawTimesheet, sigs.timesheet);
    pg.add(decal(t, 0.038));
    g.add(pg);
    const c = rbox(0.9, 0.2, 0.1, metal, 0.03, 0.01);
    c.position.set(0, 0.1, 0.14);
    g.add(c);
    register('timesheet', g);
  }
  function buildEnvelope(): void {
    const g = new THREE.Group();
    const pg = stand(1.5, 1.0, 0.03, tm('#e9dfc3', '#cbc3a9', 0.9), 42);
    const t = mkTex(1.5, 1.0, 240, drawEnvelope, sigs.none);
    pg.add(decal(t, 0.033));
    g.add(pg);
    register('review', g);
  }


  buildCalendar();
  buildClip();
  buildTodo();
  buildHabits();
  buildTasks();
  buildStamp();
  buildRadio();
  buildCassette();
  buildQR();
  buildLedger();
  buildPlanner();
  buildTimesheet();
  buildEnvelope();

  return {
    OBJ,
    pickables,
    meta,
    paper,
    themed,
    get stampG() {
      return stampG;
    },
    syncClip,
    syncTodo,
  };
}
