import { describe, expect, it } from 'vitest';
import { projectQuad } from './projection';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const rect = { left: 10, top: 20, width: 200, height: 100 };
const box = [
  [-0.5, 0.5, 0],
  [0.5, 0.5, 0],
  [0.5, -0.5, 0],
  [-0.5, -0.5, 0],
] as const;

describe('projectQuad', () => {
  it('maps clip space to viewport px, ordered tl tr br bl', () => {
    const q = projectQuad(box, I, rect);
    expect(q).toEqual([
      { x: 60, y: 45 },
      { x: 160, y: 45 },
      { x: 160, y: 95 },
      { x: 60, y: 95 },
    ]);
  });

  it('returns null when a corner is behind the camera', () => {
    const behind = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1];
    expect(projectQuad(box, behind, rect)).toBeNull();
  });

  it('returns null when fully off screen', () => {
    const shift = I.slice();
    shift[12] = 5;
    expect(projectQuad(box, shift, rect)).toBeNull();
  });

  it('returns null for a zero-size rect', () => {
    expect(projectQuad(box, I, { ...rect, width: 0 })).toBeNull();
  });
});
