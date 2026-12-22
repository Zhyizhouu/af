import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export function EmptyState({ children, className, ...rest }: { children: ReactNode; className?: string } & Omit<ComponentProps<'p'>, 'children' | 'className'>) {
  return (
    <p {...rest} className={cn('text-xs text-muted-foreground motion-safe:animate-[empty-in_200ms_ease-out]', className)}>
      {children}
    </p>
  );
}
