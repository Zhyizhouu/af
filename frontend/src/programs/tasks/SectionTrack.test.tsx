import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SectionTrack } from './SectionTrack';

const progress = [
  { section: { id: 'a', title: 'Ideation' }, done: 2, total: 3, state: 'inProgress' as const },
  { section: { id: 'b', title: 'Build' }, done: 0, total: 5, state: 'notStarted' as const },
  { section: { id: 'c', title: 'Ship' }, done: 2, total: 2, state: 'done' as const },
];

describe('SectionTrack', () => {
  it('lists every section and count in its label', () => {
    render(<SectionTrack progress={progress} />);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'Ideation 2/3, Build 0/5, Ship 2/2');
  });

  it('maps states to the three colours', () => {
    const { container } = render(<SectionTrack progress={progress} />);
    const seg = (state: string) => container.querySelector(`[data-state="${state}"]`) as HTMLElement;
    expect(seg('notStarted').className).toContain('bg-muted');
    expect(seg('done').className).toContain('bg-primary');
    expect(seg('inProgress').className).toContain('var(--destructive)');
  });

  it('compact drops the labels and sets a tooltip', () => {
    render(<SectionTrack progress={progress} compact />);
    expect(screen.getByRole('img')).toHaveAttribute('title', 'Ideation 2/3, Build 0/5, Ship 2/2');
    expect(screen.queryByText('Ideation')).toBeNull();
  });
});
