export type Num = Record<string, number>;
export type Ease = (p: number) => number;

export const easeIO: Ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
export const easeIn: Ease = (p) => p * p;
export const easeOut: Ease = (p) => 1 - (1 - p) * (1 - p);

interface Tween {
  o: Num;
  from: Num;
  to: Num;
  t0: number;
  ms: number;
  ease: Ease;
  res: () => void;
}

export type Tw = <T extends object>(o: T, to: { [K in keyof T]?: number }, ms: number, ease?: Ease) => Promise<void>;

export interface TweenDeps {
  reduced: boolean;
  isDead: () => boolean;
  request: () => void;
  now?: () => number;
}

export interface Tweens {
  tw: Tw;
  step: (now: number) => boolean;
  resolveAll: () => void;
  size: () => number;
}

export function createTweens(deps: TweenDeps): Tweens {
  const list: Tween[] = [];
  const clock = deps.now ?? (() => performance.now());

  const tw: Tw = (o, to, ms, ease = easeIO) => {
    const rec = o as unknown as Num;
    const target = to as unknown as Num;
    return new Promise<void>((res) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const w = list[i];
        if (w && w.o === rec) {
          w.res();
          list.splice(i, 1);
        }
      }
      if (deps.reduced || deps.isDead() || ms <= 0) {
        Object.assign(rec, target);
        res();
        deps.request();
        return;
      }
      const from: Num = {};
      for (const k of Object.keys(target)) from[k] = rec[k] ?? 0;
      list.push({ o: rec, from, to: target, t0: clock(), ms, ease, res });
      deps.request();
    });
  };

  const step = (now: number): boolean => {
    for (let i = list.length - 1; i >= 0; i--) {
      const w = list[i];
      if (!w) continue;
      const p = (now - w.t0) / w.ms;
      if (p >= 1) {
        Object.assign(w.o, w.to);
        list.splice(i, 1);
        w.res();
      } else {
        const e = w.ease(p);
        for (const k of Object.keys(w.to)) {
          const a = w.from[k] ?? 0;
          w.o[k] = a + ((w.to[k] ?? 0) - a) * e;
        }
      }
    }
    return list.length > 0;
  };

  const resolveAll = (): void => {
    for (const t of list.splice(0)) t.res();
  };

  return { tw, step, resolveAll, size: () => list.length };
}
