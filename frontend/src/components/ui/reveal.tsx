import type { ReactNode } from 'react';
import { Skeleton } from './skeleton';

export function Reveal({ loading, rows = 3, className, children }: { loading: boolean; rows?: number; className?: string; children: ReactNode }) {
  if (loading) {
    return (
      <div className={className} role="status" aria-label="Loading" data-testid="reveal-skeleton">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="mb-2 h-8 w-full last:mb-0" />
        ))}
      </div>
    );
  }
  return <div className={`motion-safe:animate-[reveal-in_200ms_ease-out] ${className ?? ''}`}>{children}</div>;
}
