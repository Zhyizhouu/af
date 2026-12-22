import { useCallback, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

const INTENT = 10;
const COMMIT = 64;
const MAX = 96;

const coarse = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export function useSwipeTick(checked: boolean, onChange: (next: boolean) => void) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const engaged = useRef(false);

  const reset = useCallback(() => {
    start.current = null;
    engaged.current = false;
    setDx(0);
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!coarse()) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    engaged.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = start.current;
    if (!s) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!engaged.current) {
      if (Math.abs(my) > INTENT && Math.abs(my) > Math.abs(mx)) {
        start.current = null;
        return;
      }
      if (Math.abs(mx) <= INTENT) return;
      engaged.current = true;
    }
    setDx(Math.max(-MAX, Math.min(MAX, mx)));
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const s = start.current;
    if (s && engaged.current) {
      const mx = e.clientX - s.x;
      if (mx > COMMIT && !checked) onChange(true);
      else if (mx < -COMMIT && checked) onChange(false);
    }
    reset();
  };

  const rowProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: reset,
    style: {
      touchAction: 'pan-y',
      transform: dx ? `translateX(${dx}px)` : undefined,
      transition: dx ? undefined : 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
      position: 'relative',
    } as CSSProperties,
  };
  const fillStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    background: 'color-mix(in srgb, var(--primary) 18%, transparent)',
    opacity: Math.min(1, Math.abs(dx) / COMMIT),
    zIndex: -1,
  };
  return { rowProps, fillStyle, dragging: dx !== 0 };
}
