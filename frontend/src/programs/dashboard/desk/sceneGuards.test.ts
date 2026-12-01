import { describe, expect, it, vi } from 'vitest';
import { takeSnapshot, type SnapshotIo } from './sceneGuards';

function io(ratio: number, fail = false) {
  let current = ratio;
  const canvas = document.createElement('canvas');
  canvas.toDataURL = vi.fn(() => {
    if (fail) throw new Error('lost');
    return 'data:image/jpeg;base64,x';
  });
  canvas.getBoundingClientRect = () => ({ left: 1, top: 2, width: 300, height: 200 }) as DOMRect;
  const render = vi.fn();
  const setRatio = vi.fn((n: number) => {
    current = n;
  });
  const value: SnapshotIo = { canvas, getRatio: () => current, setRatio, render };
  return { value, render, setRatio, canvas };
}

describe('scene guards', () => {
  it('returns null when not live', () => {
    const h = io(1);
    expect(takeSnapshot(false, h.value)).toBeNull();
    expect(h.render).not.toHaveBeenCalled();
  });

  it('captures a jpeg with the canvas rect', () => {
    const h = io(1);
    expect(takeSnapshot(true, h.value)).toEqual({
      url: 'data:image/jpeg;base64,x',
      rect: { left: 1, top: 2, width: 300, height: 200 },
    });
    expect(h.canvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.85);
    expect(h.setRatio).not.toHaveBeenCalled();
  });

  it('drops to ratio 1 on dense screens and restores it', () => {
    const h = io(2);
    expect(takeSnapshot(true, h.value)?.url).toBe('data:image/jpeg;base64,x');
    expect(h.setRatio.mock.calls).toEqual([[1], [2]]);
    expect(h.render).toHaveBeenCalledTimes(2);
  });

  it('returns null on a capture error and still restores the ratio', () => {
    const h = io(2, true);
    expect(takeSnapshot(true, h.value)).toBeNull();
    expect(h.setRatio).toHaveBeenLastCalledWith(2);
  });
});
