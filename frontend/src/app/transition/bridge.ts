import type { Quad } from './homography';

export interface DeskSnapshot {
  url: string;
  rect: { left: number; top: number; width: number; height: number };
}

export interface DeskBridge {
  quadOf(id: 'calendar'): Quad | null;
  snapshot(): DeskSnapshot | null;
}

let desk: DeskBridge | null = null;
const enterListeners = new Set<() => void>();
const backListeners = new Set<() => void>();

export function registerDesk(bridge: DeskBridge | null): void {
  desk = bridge;
}

export function currentDesk(): DeskBridge | null {
  return desk;
}

export function whenDeskReady(timeoutMs: number, signal?: AbortSignal): Promise<DeskBridge | null> {
  const ready = () => (desk && desk.quadOf('calendar') ? desk : null);
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (signal?.aborted) return resolve(null);
      const d = ready();
      if (d) return resolve(d);
      if (Date.now() - start >= timeoutMs) return resolve(null);
      setTimeout(tick, 16);
    };
    tick();
  });
}

export function requestCalendarEnter(): void {
  enterListeners.forEach((fn) => fn());
}

export function onCalendarEnterRequest(fn: () => void): () => void {
  enterListeners.add(fn);
  return () => void enterListeners.delete(fn);
}

export function requestDashboardBack(): void {
  backListeners.forEach((fn) => fn());
}

export function onDashboardBackRequest(fn: () => void): () => void {
  backListeners.add(fn);
  return () => void backListeners.delete(fn);
}

export function hasDashboardBackListener(): boolean {
  return backListeners.size > 0;
}
