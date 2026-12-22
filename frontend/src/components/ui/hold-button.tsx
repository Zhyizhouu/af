import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { cn } from 'cn';
import { Button } from './button';

const HOLD_MS = 900;

type Props = Omit<ComponentProps<typeof Button>, 'onClick' | 'onPointerDown' | 'children'> & {
  action: string;
  onConfirm: () => void;
  holdMs?: number;
};

export function HoldButton({ action, onConfirm, holdMs = HOLD_MS, className, variant = 'outline', disabled, ...rest }: Props) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (disabled || reduced || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, holdMs);
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const label = reduced ? (armed ? 'Click again to confirm' : `Click to ${action}`) : `Hold to ${action}`;

  return (
    <Button
      type="button"
      variant={variant}
      disabled={disabled}
      className={cn('relative overflow-hidden', className)}
      aria-label={reduced ? undefined : `Hold to ${action}. Press and hold the button to confirm.`}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') cancel();
      }}
      onBlur={cancel}
      onClick={(e) => {
        if (!reduced) return;
        e.preventDefault();
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      {...rest}
    >
      <span
        aria-hidden
        data-testid="hold-fill"
        className="absolute inset-y-0 left-0 bg-primary/20 motion-safe:transition-[width] motion-safe:ease-linear"
        style={{ width: holding ? '100%' : '0%', transitionDuration: holding ? `${holdMs}ms` : '120ms' }}
      />
      <span className="relative">{label}</span>
    </Button>
  );
}
