import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from 'cn';

export type ToastInput = { text: string; tone?: 'info' | 'error' };
type Item = { id: number; text: string; tone: 'info' | 'error'; count: number };

const Ctx = createContext<(t: ToastInput) => void>(() => {});

export const useToast = () => ({ toast: useContext(Ctx) });

export const toastDuration = (text: string): number => Math.max(2500, 60 * text.length);

function ToastCard({ item, onClose, onBump }: { item: Item; onClose: () => void; onBump: number }) {
  const [paused, setPaused] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (item.tone === 'error' || paused) return;
    const t = setTimeout(() => closeRef.current(), toastDuration(item.text));
    return () => clearTimeout(t);
  }, [item.tone, item.text, paused, onBump]);
  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        'pointer-events-auto flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-[13px] text-foreground raised motion-safe:animate-[toast-in_160ms_ease-out]',
        item.tone === 'error' ? 'border-destructive' : 'border-border',
      )}
    >
      <span className="min-w-0 flex-1">{item.text}</span>
      {item.count > 1 && <span className="af-mono font-mono text-xs text-muted-foreground">x{item.count}</span>}
      <button
        type="button"
        aria-label="Close notification"
        onClick={onClose}
        className="grid size-5 shrink-0 place-items-center rounded-[4px] text-muted-foreground hover:bg-primary/[0.07]"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [fanned, setFanned] = useState(false);
  const next = useRef(1);
  const toast = useCallback((t: ToastInput) => {
    setItems((cur) => {
      const same = cur.find((i) => i.text === t.text);
      if (same) return cur.map((i) => (i === same ? { ...i, count: i.count + 1 } : i));
      return [...cur, { id: next.current++, text: t.text, tone: t.tone ?? 'info', count: 1 }];
    });
  }, []);
  const close = useCallback((id: number) => setItems((cur) => cur.filter((i) => i.id !== id)), []);
  const value = useMemo(() => toast, [toast]);
  const shown = items.slice(-3);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        data-testid="toast-region"
        onMouseEnter={() => setFanned(true)}
        onMouseLeave={() => setFanned(false)}
        className={cn(
          'pointer-events-none fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-1/2 z-[60] w-[min(360px,calc(100vw-24px))] -translate-x-1/2 md:bottom-4 md:left-auto md:right-4 md:translate-x-0',
          fanned ? 'flex flex-col gap-2' : 'grid items-end',
        )}
      >
        {shown.map((item, i) => {
          const depth = shown.length - 1 - i;
          return (
            <div
              key={item.id}
              style={!fanned && depth > 0 ? { transform: `translateY(-${depth * 6}px)`, zIndex: i } : undefined}
              className={cn(!fanned && '[grid-area:1/1]')}
            >
              <ToastCard item={item} onClose={() => close(item.id)} onBump={item.count} />
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
