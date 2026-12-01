import type { DeskBridge, DeskSnapshot } from './bridge';
import { SEL, ATTR } from './attrs';
import { lerpQuad, liftQuad, peelQuad, PERSPECTIVE, rectToQuad, toMatrix3d, type Quad } from './homography';
import { accordionStagger, liftFrame, panelAngle, seg } from './timeline';

export interface PanelRef {
  el: HTMLElement;
  k: number;
  sign: 1 | -1;
}

export interface Scene {
  sheet: HTMLElement;
  shadow: HTMLElement;
  panels: PanelRef[];
  stagger: number;
  head: HTMLElement | null;
  tool: HTMLElement | null;
  w: number;
  h: number;
  rect: Quad;
  quad: Quad;
  desk: HTMLImageElement | null;
  bridge: DeskBridge | null;
}

const ARC_RAISE = 56;
const ARC_GROW = 0.06;
const DESK_SCALE = 0.08;
const DESK_BLUR = 6;
const DESK_DIM = 0.2;
const HEADER_SHIFT = 8;
const SHADOW_DROP = 12;
const SHADOW_GROW = 0.12;
const SHADOW_BASE = 0.34;
const SHADOW_PRESS = 0.12;
const SHADOW_LIFT = 0.14;
const SHADOW_LEAVE_FROM = 300;
const SHADOW_LEAVE_TO = 700;

const rectQuad = (r: { left: number; top: number; width: number; height: number }): Quad => [
  { x: r.left, y: r.top },
  { x: r.left + r.width, y: r.top },
  { x: r.left + r.width, y: r.top + r.height },
  { x: r.left, y: r.top + r.height },
];

export const liveEl = (root: HTMLElement, sel: string): HTMLElement | undefined =>
  Array.from(document.querySelectorAll<HTMLElement>(sel)).find((e) => !root.contains(e));

export function makeDeskImg(snap: DeskSnapshot): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'sl-desk';
  img.alt = '';
  img.src = snap.url;
  const r = snap.rect;
  img.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  return img;
}

export function gridReady(root: HTMLElement): boolean {
  const g = liveEl(root, SEL.grid);
  if (!g || !liveEl(root, SEL.today) || !g.hasAttribute(ATTR.ready)) return false;
  const r = g.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function noGridView(root: HTMLElement): boolean {
  const v = liveEl(root, SEL.view)?.getAttribute(ATTR.view);
  return !!v && !liveEl(root, SEL.grid);
}

function fixedClone(root: HTMLElement, src: HTMLElement | undefined): HTMLElement | null {
  if (!src) return null;
  const r = src.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'sl-fixed';
  box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;overflow:visible`;
  const copy = src.cloneNode(true) as HTMLElement;
  copy.style.cssText = `position:absolute;left:0;top:0;margin:0;width:${r.width}px;height:${r.height}px`;
  box.appendChild(copy);
  root.appendChild(box);
  return box;
}

export function buildScene(root: HTMLElement): Scene | null {
  const grid = liveEl(root, SEL.grid);
  const today = liveEl(root, SEL.today);
  const card = grid?.parentElement;
  if (!grid || !today || !card) return null;
  const cols = Array.from(document.querySelectorAll<HTMLElement>(SEL.col)).filter((e) => !root.contains(e));
  const ti = cols.indexOf(today);
  if (ti < 0) return null;
  const cr = card.getBoundingClientRect();
  const tr = today.getBoundingClientRect();
  const gutter = liveEl(root, SEL.gutter);
  const cardLeft = Math.round(cr.left);
  const todayLeft = Math.round(tr.left);
  const w = Math.round(tr.right) - todayLeft;
  const h = Math.round(cr.height);

  const head = fixedClone(root, liveEl(root, SEL.header));
  const tool = fixedClone(root, liveEl(root, SEL.toolbar));

  const shadow = document.createElement('div');
  shadow.className = 'sl-shadow';
  shadow.style.width = `${w}px`;
  shadow.style.height = `${h}px`;
  root.appendChild(shadow);

  const sheet = document.createElement('div');
  sheet.className = 'sl-sheet';
  sheet.style.width = `${w}px`;
  sheet.style.height = `${h}px`;
  root.appendChild(sheet);

  const addPanel = (r: DOMRect, origin: string) => {
    const a = Math.round(r.left);
    const b = Math.round(r.right);
    const el = document.createElement('div');
    el.className = 'sl-panel';
    el.style.cssText = `left:${a - todayLeft}px;top:0;width:${b - a}px;height:${h}px;transform-origin:${origin}`;
    const copy = card.cloneNode(true) as HTMLElement;
    // Each panel hinges on its own transform, so it needs its own clone; ids are stripped to keep them unique.
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    copy.style.cssText = `position:absolute;left:${cardLeft - a}px;top:0;width:${Math.round(cr.width)}px;height:${h}px`;
    el.appendChild(copy);
    sheet.appendChild(el);
    const g = copy.querySelector<HTMLElement>(SEL.grid);
    if (g) g.scrollTop = grid.scrollTop;
    return el;
  };

  addPanel(tr, '50% 50%');
  const others: { el: HTMLElement; dist: number; sign: 1 | -1 }[] = [];
  cols.forEach((c, i) => {
    if (i === ti) return;
    const left = i < ti;
    others.push({
      el: addPanel(c.getBoundingClientRect(), left ? '100% 50%' : '0% 50%'),
      dist: Math.abs(i - ti),
      sign: left ? -1 : 1,
    });
  });
  if (gutter) {
    others.push({ el: addPanel(gutter.getBoundingClientRect(), '100% 50%'), dist: ti + 1, sign: -1 });
  }
  others.sort((a, b) => a.dist - b.dist);
  const panels = others.map((o, k) => ({ el: o.el, k, sign: o.sign }));
  const rect = rectQuad({ left: todayLeft, top: Math.round(cr.top), width: w, height: h });
  return {
    sheet,
    shadow,
    panels,
    stagger: accordionStagger(panels.length),
    head,
    tool,
    w,
    h,
    rect,
    quad: rect,
    desk: null,
    bridge: null,
  };
}

export function render(sc: Scene, t: number): void {
  const f = liftFrame(t);
  const base = lerpQuad(sc.quad, sc.rect, f.p);
  const q = peelQuad(liftQuad(base, f.lift, ARC_RAISE, ARC_GROW), f.peel);
  sc.sheet.style.transform = `translate(0,${f.press}px) ${toMatrix3d(rectToQuad(sc.w, sc.h, q))}`;
  const sq = liftQuad(base, f.lift, -SHADOW_DROP, SHADOW_GROW);
  sc.shadow.style.transform = toMatrix3d(rectToQuad(sc.w, sc.h, sq));
  const leave = seg(t, SHADOW_LEAVE_FROM, SHADOW_LEAVE_TO);
  sc.shadow.style.opacity = String(
    Math.max(0, (SHADOW_BASE + SHADOW_PRESS * f.press - SHADOW_LIFT * f.lift) * (1 - leave)),
  );
  for (const p of sc.panels) {
    const a = panelAngle(t, p.k, sc.stagger);
    if (a === null) {
      p.el.style.visibility = 'hidden';
    } else {
      p.el.style.visibility = 'visible';
      p.el.style.transform = `perspective(${PERSPECTIVE}px) rotateY(${a * p.sign}deg)`;
    }
  }
  if (sc.desk) {
    sc.desk.style.transform = `scale(${1 - DESK_SCALE * f.deskAmount})`;
    sc.desk.style.filter = `blur(${DESK_BLUR * f.deskAmount}px) brightness(${1 - DESK_DIM * f.deskAmount})`;
  }
  for (const h of [sc.head, sc.tool]) {
    if (!h) continue;
    h.style.opacity = String(f.headerAmount);
    h.style.transform = `translateY(${-HEADER_SHIFT * (1 - f.headerAmount)}px)`;
  }
}
