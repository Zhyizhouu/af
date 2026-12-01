import type { DeskSnapshot } from './types';

export interface SnapshotIo {
  canvas: HTMLCanvasElement;
  getRatio: () => number;
  setRatio: (ratio: number) => void;
  render: () => void;
}

export function takeSnapshot(live: boolean, io: SnapshotIo): DeskSnapshot | null {
  if (!live) return null;
  const ratio = io.getRatio();
  const lowered = ratio > 1.5;
  try {
    if (lowered) io.setRatio(1);
    io.render();
    const url = io.canvas.toDataURL('image/jpeg', 0.85);
    const r = io.canvas.getBoundingClientRect();
    return { url, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
  } catch {
    return null;
  } finally {
    if (lowered) {
      io.setRatio(ratio);
      try {
        io.render();
      } catch {
        void 0;
      }
    }
  }
}
