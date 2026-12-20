import * as THREE from 'three';
import { DESK_OBJECTS } from './types';
import { projectQuad } from './projection';
import type { DeskModel, DeskObjectId, DeskSceneHandle, DeskSceneOptions } from './types';
import {
  BLOTTER_CX,
  BLOTTER_H,
  BLOTTER_W,
  ROW0,
  ROWH,
  ROW_CY,
  blotterWindow,
  drawDeskGrain,
  paletteFor,
} from './textures';
import { habitUi } from './textures';
import { takeSnapshot } from './sceneGuards';
import {
  PG_MAX_WIDTH,
  boundsOf,
  boxCorners,
  clampDist,
  clampTarget,
  distOf,
  fitCamera,
  frameFor,
  overviewElev,
  panTarget,
  poseAt,
  zoomLimits,
  type Bounds,
  type CamPose,
  type CamState,
  type ZoomLimits,
} from './camera';
import { createTweens, easeIO } from './tween';
import { resetStamp, runStamp } from './stamp';
import type { DeskPalette } from './textures';
import { BLT_DU, BLT_WU, PAD_TOP, buildObjects, type Tex } from './objects';
import { attachInput } from './input';

type Id = DeskObjectId;
type Vec3 = [number, number, number];

const INLINE: Partial<Record<Id, true>> = { ledger: true, planner: true, timesheet: true, review: true, daily: true };
const SCALE: Partial<Record<Id, number>> = { qr: 0.8 };
const LAND: Record<Id, Vec3> = {
  calendar: [0.4, 0.4, 0], checklist: [-4.9, -2.3, 2], todo: [-3.9, 1.2, -3], ledger: [-4.9, 4.4, 0], planner: [0.4, -4.4, 0], review: [3.5, -3.9, -8],
  habits: [5.9, -2.4, -2], tasks: [5.9, 0.2, 1.5], timesheet: [5.7, 3.2, -4], stamp: [3.0, 5.0, 0], qr: [0.9, 5.0, -4], daily: [3.85, 3.0, 0],
};
const PORT: Record<Id, Vec3> = {
  planner: [-0.6, -8.6, 0], review: [2.9, -8.2, -8], habits: [-1.75, -6.4, 0], tasks: [1.85, -6.4, 0], calendar: [0, -1.6, 0], checklist: [-2.0, 4.3, 2],
  todo: [1.5, 3.2, -3], timesheet: [1.6, 5.6, -3], ledger: [0, 9.4, 0], stamp: [-2.9, 12.8, 0], qr: [-1.2, 12.8, -4], daily: [-2.0, 7.0, 0],
};
const BLT_TOP = 0.094;
const GRAIN = 512;


interface Res {
  renderer: THREE.WebGLRenderer;
  stage: HTMLDivElement;
  scene: THREE.Scene;
  texList: Tex[];
  grainCv: HTMLCanvasElement;
  grainTex: THREE.CanvasTexture;
  keyLight: THREE.DirectionalLight;
  ac: AbortController;
  ro: ResizeObserver | null;
}

function release(r: Res): void {
  r.ac.abort();
  r.ro?.disconnect();
  r.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const ms: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.map?.dispose();
        m.alphaMap?.dispose();
      }
      m.dispose();
    }
  });
  for (const t of r.texList) {
    t.tex.dispose();
    t.alpha?.tex.dispose();
    t.cv.width = 0;
    t.cv.height = 0;
    if (t.alpha) {
      t.alpha.cv.width = 0;
      t.alpha.cv.height = 0;
    }
  }
  r.grainTex.dispose();
  r.grainCv.width = 0;
  r.grainCv.height = 0;
  r.keyLight.shadow.map?.dispose();
  r.renderer.dispose();
  r.renderer.forceContextLoss();
  r.renderer.domElement.remove();
  r.stage.remove();
}

/** Throws if the canvas or WebGL context cannot be created; callers must catch. */
export function createDeskScene(host: HTMLElement, options: DeskSceneOptions): DeskSceneHandle {
  const doc = host.ownerDocument;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const grainCv = doc.createElement('canvas');
  const res: Res = {
    renderer,
    stage: doc.createElement('div'),
    scene: new THREE.Scene(),
    texList: [],
    grainCv,
    grainTex: new THREE.CanvasTexture(grainCv),
    keyLight: new THREE.DirectionalLight(0xffffff, 0.36 * Math.PI),
    ac: new AbortController(),
    ro: null,
  };
  try {
    return buildDesk(host, options, res);
  } catch (e) {
    release(res);
    throw e;
  }
}

function buildDesk(host: HTMLElement, options: DeskSceneOptions, res: Res): DeskSceneHandle {
  const { renderer, stage, scene, texList, grainCv, grainTex, keyLight, ac } = res;
  const doc = host.ownerDocument;
  const win = doc.defaultView ?? window;
  const reduced = options.reducedMotion;

  let dark = options.dark;
  let model: DeskModel | null = null;
  let dead = false;
  let W = 0;
  let H = 0;
  let portrait = false;
  let playground = false;
  let sheetMode = false;
  let laidOut = false;
  let hoverKey: Id | null = null;
  let focusKey: Id | null = null;
  let stampBusy = false;
  let rendered = false;
  let raf = 0;
  let lastTs = 0;

  const cstyle = win.getComputedStyle(host);
  const sans = cstyle.getPropertyValue('--font-sans').trim();
  const mono = cstyle.getPropertyValue('--font-mono').trim();
  const mkPal = (d: boolean): DeskPalette => {
    const p = paletteFor(d);
    return { ...p, sans: sans || p.sans, mono: mono || p.mono };
  };
  let pal = mkPal(dark);

  stage.className = 'desk-stage';
  Object.assign(stage.style, { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' });
  const cvs = renderer.domElement;
  cvs.classList.add('desk-canvas');
  Object.assign(cvs.style, { display: 'block', width: '100%', height: '100%', touchAction: 'manipulation' });
  stage.appendChild(cvs);

  const labelEl = doc.createElement('div');
  labelEl.className = 'desk-label';
  labelEl.setAttribute('aria-hidden', 'true');
  Object.assign(labelEl.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    zIndex: '2',
    pointerEvents: 'none',
    opacity: '0',
    transition: reduced ? 'none' : 'opacity .12s',
    background: 'var(--c-panel, #fff)',
    color: 'var(--c-ink, #171b1a)',
    border: '1px solid var(--c-line-strong, #c7ccc5)',
    borderRadius: '4px',
    padding: '6px 10px',
    whiteSpace: 'nowrap',
    fontSize: '13px',
    lineHeight: '1.35',
    fontVariantNumeric: 'tabular-nums',
  });
  const labTitle = doc.createElement('b');
  labTitle.className = 'desk-label-title';
  const labLine = doc.createElement('span');
  labLine.className = 'desk-label-line';
  labLine.style.color = 'var(--c-ink-2, #464e4b)';
  labelEl.append(labTitle, labLine);
  stage.appendChild(labelEl);
  host.appendChild(stage);

  renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 220);
  const tcam = new THREE.PerspectiveCamera(30, 1, 0.5, 220);
  const ambient = new THREE.AmbientLight(0xffffff, 0.72 * Math.PI);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(ambient, keyLight, keyLight.target);

  function paint(t: Tex, m: DeskModel, force: boolean): boolean {
    const s = t.sig(m) + (dark ? 'd' : 'l');
    if (!force && s === t.last) return false;
    t.last = s;
    t.ctx.setTransform(1, 0, 0, 1, 0, 0);
    t.ctx.clearRect(0, 0, t.cv.width, t.cv.height);
    t.draw(t.ctx, t.cv.width, t.cv.height, m, pal);
    t.tex.needsUpdate = true;
    if (t.alpha) {
      t.alpha.ctx.clearRect(0, 0, t.cv.width, t.cv.height);
      t.alpha.draw(t.alpha.ctx, t.cv.width, t.cv.height, m, pal);
      t.alpha.tex.needsUpdate = true;
    }
    return true;
  }
  function paintAll(force: boolean): boolean {
    if (!model) return false;
    let any = false;
    for (const t of texList) if (paint(t, model, force)) any = true;
    return any;
  }

  grainCv.width = GRAIN;
  grainCv.height = GRAIN;
  grainTex.colorSpace = THREE.SRGBColorSpace;
  grainTex.wrapS = grainTex.wrapT = THREE.RepeatWrapping;
  grainTex.repeat.set(18, 18);
  grainTex.anisotropy = aniso;
  function paintDesk(): void {
    const c = grainCv.getContext('2d');
    if (!c) return;
    drawDeskGrain(c, GRAIN, pal);
    grainTex.needsUpdate = true;
  }
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ map: grainTex, roughness: 1, metalness: 0 }));
  desk.rotation.x = -Math.PI / 2;
  desk.receiveShadow = true;
  scene.add(desk);

  const objs = buildObjects({ doc, aniso, scene, texList });
  const { OBJ, pickables, meta, paper, themed } = objs;

  function applyTheme(): void {
    pal = mkPal(dark);
    paintDesk();
    for (const t of themed) t.m.color.set(dark ? t.d : t.l);
    ambient.intensity = (dark ? 0.62 : 0.72) * Math.PI;
    keyLight.intensity = (dark ? 0.34 : 0.36) * Math.PI;
    scene.background = new THREE.Color(pal.ground);
    paintAll(true);
    request();
  }

  const tmpBox = new THREE.Box3();
  let ovPts: THREE.Vector3[] = [];
  const ovCenter = new THREE.Vector3();
  function computeBoxes(): void {
    const all = new THREE.Box3();
    for (const k of DESK_OBJECTS) {
      const o = OBJ[k];
      o.group.updateMatrixWorld(true);
      o.box.setFromObject(o.group);
      const sg = objs.stampG;
      if (k === 'stamp' && sg) {
        sg.updateMatrixWorld(true);
        o.box.union(tmpBox.setFromObject(sg));
      }
      if (o.group.visible) all.union(o.box);
    }
    ovPts = boxCorners(all);
    all.getCenter(ovCenter);
    ovCenter.y = 0;
    const r = Math.hypot(all.max.x - all.min.x, all.max.z - all.min.z) / 2 + 1;
    const sc = keyLight.shadow.camera;
    sc.left = -r;
    sc.right = r;
    sc.top = r;
    sc.bottom = -r;
    sc.near = 1;
    sc.far = 60;
    sc.updateProjectionMatrix();
    keyLight.position.set(ovCenter.x - 7, 14, ovCenter.z - 5);
    keyLight.target.position.copy(ovCenter);
    keyLight.target.updateMatrixWorld();
    pgRecalc();
  }
  function stampHome(): { x: number; z: number; ry: number } {
    const p = (portrait ? PORT : LAND).stamp;
    return { x: p[0], z: p[1], ry: ((p[2] + 5) * Math.PI) / 180 };
  }
  function applyLayout(): void {
    const L = portrait ? PORT : LAND;
    for (const k of DESK_OBJECTS) {
      const o = OBJ[k];
      const p = L[k];
      o.group.position.set(p[0], 0, p[1]);
      o.group.rotation.y = (p[2] * Math.PI) / 180;
      o.group.scale.setScalar(SCALE[k] ?? 1);
    }
    const sg = objs.stampG;
    if (!stampBusy && sg) {
      const h = stampHome();
      sg.position.set(h.x, PAD_TOP, h.z);
      sg.rotation.y = h.ry;
    }
    laidOut = true;
    computeBoxes();
  }

  const cs: CamState = { px: 0, py: 20, pz: 20, tx: 0, ty: 0, tz: 0, ox: 0, oy: 0 };
  let view: CamPose | null = null;
  let pgBounds: Bounds | null = null;
  let pgLim: ZoomLimits = { min: 1, max: 2 };
  const pgElev = (): number => overviewElev(portrait);
  const pgObjectPose = (key: Id): CamPose => {
    const c = new THREE.Vector3();
    OBJ[key].box.getCenter(c);
    const fit = fitCamera(tcam, W, H, boxCorners(OBJ[key].box), c, pgElev(), Math.max(1, W - 32), H, 1);
    return poseAt(c.x, c.z, distOf(fit), pgElev());
  };
  function pgPose(tx: number, tz: number, dist: number): CamPose {
    const t = pgBounds ? clampTarget(tx, tz, pgBounds) : { x: tx, z: tz };
    return poseAt(t.x, t.z, clampDist(dist, pgLim), pgElev());
  }
  function pgRecalc(): void {
    if (!playground || !W || !H) return;
    pgBounds = boundsOf(ovPts);
    const ov = fitCamera(tcam, W, H, ovPts, ovCenter, pgElev(), W, H, 0.94);
    const st = pgObjectPose('calendar');
    pgLim = zoomLimits(distOf(st), distOf(ov));
    view = view ? pgPose(view.tx, view.tz, distOf(view)) : pgPose(st.tx, st.tz, distOf(st));
  }
  const camFor = (key: Id | null): CamState =>
    playground && !key && view
      ? { ...view, ox: 0, oy: 0 }
      : frameFor({ tcam, W, H, portrait, sheetMode, overviewPts: ovPts, overviewCenter: ovCenter, box: key ? OBJ[key].box : null });
  function applyCam(): void {
    camera.position.set(cs.px, cs.py, cs.pz);
    camera.lookAt(cs.tx, cs.ty, cs.tz);
    camera.updateMatrixWorld(true);
    if (Math.abs(cs.ox) > 0.01 || Math.abs(cs.oy) > 0.01) camera.setViewOffset(W, H, cs.ox, cs.oy, W, H);
    else camera.clearViewOffset();
  }

  const tweens = createTweens({ reduced, isDead: () => dead, request });
  const { tw } = tweens;
  function goCam(key: Id | null): Promise<void> {
    const target = camFor(key);
    if (reduced) {
      Object.assign(cs, target);
      request();
      return Promise.resolve();
    }
    return tw(cs, target, 600, easeIO);
  }

  function request(): void {
    if (!raf && !dead && model && laidOut) raf = win.requestAnimationFrame(frame);
  }
  function frame(ts: number): void {
    raf = 0;
    if (dead) return;
    const now = performance.now();
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    let busy = tweens.step(now);
    const k = 1 - Math.exp(-dt * 16);
    for (const key of DESK_OBJECTS) {
      const o = OBJ[key];
      if (key === 'stamp' && stampBusy) continue;
      const d = o.tgt - o.cur;
      if (!reduced && Math.abs(d) > 0.0004) {
        o.cur += d * k;
        busy = true;
      } else o.cur = o.tgt;
      o.node.position.y = o.baseY + o.cur;
    }
    applyCam();
    renderer.render(scene, camera);
    rendered = true;
    updateLabel();
    if (busy) request();
  }

  const labV = new THREE.Vector3();
  function updateLabel(): void {
    const k = hoverKey && hoverKey !== focusKey ? hoverKey : null;
    const lab = k && model ? model.labels[k] : null;
    if (!k || !lab) {
      labelEl.style.opacity = '0';
      return;
    }
    const inline = INLINE[k] === true;
    const t = inline ? lab.title + ',' : lab.title;
    const l = inline ? ' ' + lab.line : lab.line;
    if (labTitle.textContent !== t) labTitle.textContent = t;
    if (labLine.textContent !== l) labLine.textContent = l;
    labTitle.style.display = inline ? 'inline' : 'block';
    const o = OBJ[k];
    const b = o.box;
    labV.set((b.min.x + b.max.x) / 2, b.max.y + o.cur, (b.min.z + b.max.z) / 2).project(camera);
    const x = (labV.x * 0.5 + 0.5) * W;
    const y = (-labV.y * 0.5 + 0.5) * H;
    const lw = labelEl.offsetWidth;
    const lh = labelEl.offsetHeight;
    const lx = Math.max(8, Math.min(W - lw - 8, x - lw / 2));
    const ly = Math.max(8, y - lh - 12);
    labelEl.style.transform = 'translate(' + Math.round(lx) + 'px,' + Math.round(ly) + 'px)';
    labelEl.style.opacity = '1';
  }

  function refreshLifts(): void {
    for (const k of DESK_OBJECTS) OBJ[k].tgt = k === hoverKey && k !== focusKey ? 0.04 : 0;
    request();
  }
  function syncHabitUi(row: number | null = habitUi.hoverRow): void {
    const focused = focusKey === 'habits';
    habitUi.hoverCard = hoverKey === 'habits';
    habitUi.focused = focused;
    habitUi.hoverRow = focused ? row : null;
    if (paintAll(false)) request();
  }
  function setHabitRow(row: number | null): void {
    if (habitUi.hoverRow !== row) syncHabitUi(row);
  }
  function setHover(k: Id | null): void {
    if (hoverKey === k) return;
    hoverKey = k;
    syncHabitUi();
    cvs.style.cursor = k ? 'pointer' : 'default';
    refreshLifts();
    options.onHover?.(k);
  }

  function rowWorld(i: number): THREE.Vector3 {
    const g = OBJ.calendar.group;
    g.updateMatrixWorld(true);
    const lx = (BLOTTER_CX / BLOTTER_W - 0.5) * BLT_WU;
    const lz = ((ROW0 + (i - (model ? blotterWindow(model.rows).start : 0)) * ROWH + ROW_CY) / BLOTTER_H - 0.5) * BLT_DU;
    return g.localToWorld(new THREE.Vector3(lx, 0, lz));
  }
  async function stampRow(i: number): Promise<void> {
    const row = model?.rows[i];
    const s = objs.stampG;
    if (!row || !s || stampBusy) return;
    if (reduced) {
      options.onStampRow(row.id);
      return;
    }
    stampBusy = true;
    try {
      const t = rowWorld(i);
      await runStamp({
        stamp: s,
        tw,
        isDead: () => dead,
        target: { x: t.x, z: t.z },
        calendarRy: OBJ.calendar.group.rotation.y,
        home: stampHome,
        padTop: PAD_TOP,
        blotterTop: BLT_TOP,
        onPress: () => options.onStampRow(row.id),
      });
    } finally {
      stampBusy = false;
      if (!dead) {
        resetStamp(s, stampHome(), PAD_TOP);
        OBJ.stamp.cur = 0;
        request();
      }
    }
  }

  const pgLive = (): boolean => playground && focusKey === null && !dead && view !== null && laidOut;
  function pgSet(tx: number, tz: number, dist: number): void {
    view = pgPose(tx, tz, dist);
    Object.assign(cs, view);
    request();
  }
  function panBy(dx: number, dy: number): void {
    if (!pgLive()) return;
    void tw(cs, {}, 0);
    const d = distOf(cs);
    const t = panTarget(cs.tx, cs.tz, dx, dy, d, H, pgElev());
    pgSet(t.x, t.z, d);
  }
  function zoomNow(factor: number): void {
    if (!pgLive() || !(factor > 0)) return;
    void tw(cs, {}, 0);
    pgSet(cs.tx, cs.tz, distOf(cs) / factor);
  }

  const sig = { signal: ac.signal };
  const input = attachInput({
    cvs,
    win,
    camera,
    signal: ac.signal,
    pickables,
    meta,
    options,
    getModel: () => model,
    isPlayground: () => playground,
    onPan: panBy,
    onZoom: zoomNow,
    isDead: () => dead,
    getHoverKey: () => hoverKey,
    getFocusKey: () => focusKey,
    setHover,
    stampRow,
    setHabitRow,
    onRestored: () => {
      if (dead) return;
      paintAll(true);
      request();
    },
  });
  function resize(): void {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h || dead) return;
    W = w;
    H = h;
    renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    sheetMode = w < 640;
    const pg = w < PG_MAX_WIDTH;
    if (pg !== playground) {
      playground = pg;
      if (!pg) view = null;
      cvs.style.touchAction = pg ? 'none' : 'manipulation';
      options.onPlayground?.(pg);
    }
    const np = w < 640 || w / h < 0.85;
    if (np !== portrait || !laidOut) {
      portrait = np;
      applyLayout();
    }
    pgRecalc();
    tweens.resolveAll();
    Object.assign(cs, camFor(focusKey));
    request();
  }
  res.ro = new ResizeObserver(resize);
  res.ro.observe(host);

  const refont = (): void => {
    if (dead || !model) return;
    paintAll(true);
    request();
  };
  if ('fonts' in doc) {
    void doc.fonts.ready.then(refont);
    doc.fonts.addEventListener('loadingdone', refont, sig);
  }

  applyTheme();
  resize();

  return {
    update(m: DeskModel): void {
      if (dead) return;
      const first = model === null;
      model = m;
      paintAll(false);
      const shown = m.daily !== null;
      const flipped = objs.OBJ.daily.group.visible !== shown;
      objs.OBJ.daily.group.visible = shown;
      const a = objs.syncTodo(m);
      const b = objs.syncClip(m);
      if ((a || b || flipped) && laidOut) {
        computeBoxes();
        if (first) Object.assign(cs, camFor(focusKey));
        else void goCam(focusKey);
      }
      request();
    },
    setDark(d: boolean): void {
      if (dead || d === dark) return;
      dark = d;
      applyTheme();
    },
    focus(id: Id | null): Promise<void> {
      if (dead) return Promise.resolve();
      focusKey = id;
      syncHabitUi();
      if (id === null || hoverKey === id) setHover(null);
      refreshLifts();
      return laidOut ? goCam(id) : Promise.resolve();
    },
    flyTo(id: Id): Promise<void> {
      if (!pgLive()) return Promise.resolve();
      const p = pgObjectPose(id);
      view = pgPose(p.tx, p.tz, distOf(p));
      return tw(cs, view, 600, easeIO);
    },
    zoomBy(factor: number): void {
      if (!pgLive() || !view || !(factor > 0)) return;
      view = pgPose(view.tx, view.tz, distOf(view) / factor);
      void tw(cs, view, 250, easeIO);
    },
    quadOf(id: Id) {
      const d = paper[id];
      if (!d) return null;
      if (dead || !rendered) return null;
      const g = d.geometry as THREE.PlaneGeometry;
      const { width: w, height: h } = g.parameters;
      d.updateWorldMatrix(true, false);
      const pts = (
        [
          [-w / 2, h / 2],
          [w / 2, h / 2],
          [w / 2, -h / 2],
          [-w / 2, -h / 2],
        ] as const
      ).map(([x, y]) => {
        const v = new THREE.Vector3(x, y, 0).applyMatrix4(d.matrixWorld);
        return [v.x, v.y, v.z] as const;
      });
      const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      return projectQuad(pts, vp.elements, cvs.getBoundingClientRect());
    },
    snapshot() {
      return takeSnapshot(!dead && rendered, {
        canvas: renderer.domElement,
        getRatio: () => renderer.getPixelRatio(),
        setRatio: (n) => renderer.setPixelRatio(n),
        render: () => {
          applyCam();
          renderer.render(scene, camera);
        },
      });
    },
    destroy(): void {
      if (dead) return;
      dead = true;
      habitUi.hoverCard = habitUi.focused = false;
      habitUi.hoverRow = null;
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      input.cancel();
      tweens.resolveAll();
      release(res);
    },
  };
}
