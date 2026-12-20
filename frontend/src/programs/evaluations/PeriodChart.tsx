import { useEffect, useState } from 'react';
import { periodBars, type PeriodBar } from '../../data/evaluations';
import type { EvaluationKind } from '../../data/periods';
import { toneColor } from '../../data/tones';
import './evaluations.css';

interface Props {
  kind: EvaluationKind;
  start: string;
  end: string;
  today: string;
  firstDay: string;
  reloadKey?: number;
}

const tint = (color: string) => ({
  background: `color-mix(in srgb, ${color} 14%, transparent)`,
  borderColor: `color-mix(in srgb, ${color} 35%, transparent)`,
});

export function PeriodChart({ kind, start, end, today, firstDay, reloadKey = 0 }: Props) {
  const [bars, setBars] = useState<PeriodBar[] | null>(null);
  const [grown, setGrown] = useState(false);

  useEffect(() => {
    let live = true;
    void periodBars(kind, start, end, today, firstDay).then((next) => {
      if (!live) return;
      setBars(next);
      requestAnimationFrame(() => live && setGrown(true));
    });
    return () => {
      live = false;
    };
  }, [kind, start, end, today, firstDay, reloadKey]);

  if (!bars) return null;
  const legend: { id: string; title: string }[] = [];
  for (const bar of bars) for (const s of bar.sections) if (!legend.some((l) => l.id === s.id)) legend.push({ id: s.id, title: s.title });
  const toneOf = (id: string) => toneColor(legend.findIndex((l) => l.id === id));

  return (
    <div className="flex flex-col gap-3">
      <div className="eval-chart">
        {bars.map((bar) => {
          const counted = bar.start <= today && bar.end >= firstDay;
          const missed = counted && !bar.filled && bar.end < today;
          const pct = bar.total > 0 ? Math.round((bar.ticked / bar.total) * 100) : 0;
          const shown = counted && bar.filled;
          return (
            <div key={bar.start} className="eval-chart__col">
              <span className="font-mono text-xs text-muted-foreground">{shown ? `${pct}%` : missed ? '-' : '\u00a0'}</span>
              <div
                className="eval-chart__bar"
                role="img"
                aria-label={`${bar.label}: ${bar.ticked} of ${bar.total} ticked`}
              >
                {shown ? (
                  <div
                    className="eval-chart__fill motion-safe:transition-[height] motion-safe:duration-200"
                    style={{ height: grown ? `${pct}%` : '0%' }}
                  >
                    {bar.sections.filter((s) => s.ticked > 0).map((s) => (
                      <div key={s.id} className="eval-chart__seg" style={{ flexGrow: s.ticked, ...tint(toneOf(s.id)) }} />
                    ))}
                  </div>
                ) : missed ? (
                  <span className="eval-chart__miss" />
                ) : null}
              </div>
              <span className="text-xs text-muted-foreground">{bar.label}</span>
            </div>
          );
        })}
      </div>
      {legend.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {legend.map((l) => (
            <li key={l.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="eval-chart__swatch" style={tint(toneOf(l.id))} aria-hidden="true" />
              {l.title}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
