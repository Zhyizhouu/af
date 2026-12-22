import { act, renderHook } from '@testing-library/react';
import type { PointerEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSwipeTick } from './useSwipeTick';

const ev = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1 }) as unknown as PointerEvent<HTMLElement>;

const original = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('coarse') })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  window.matchMedia = original;
});

function drag(checked: boolean, to: { x: number; y: number }) {
  const onChange = vi.fn();
  const { result } = renderHook(() => useSwipeTick(checked, onChange));
  act(() => result.current.rowProps.onPointerDown(ev(0, 0)));
  act(() => result.current.rowProps.onPointerMove(ev(to.x, to.y)));
  act(() => result.current.rowProps.onPointerUp(ev(to.x, to.y)));
  return onChange;
}

describe('useSwipeTick', () => {
  it('ticks on a right drag past 64px', () => {
    expect(drag(false, { x: 80, y: 2 })).toHaveBeenCalledWith(true);
  });
  it('unticks on a left drag past 64px', () => {
    expect(drag(true, { x: -80, y: 2 })).toHaveBeenCalledWith(false);
  });
  it('ignores a short drag', () => {
    expect(drag(false, { x: 40, y: 0 })).not.toHaveBeenCalled();
  });
  it('ignores a vertical drag', () => {
    expect(drag(false, { x: 20, y: 120 })).not.toHaveBeenCalled();
  });
});
