import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CharCount } from './char-count';

describe('CharCount', () => {
  it('is hidden at or under 80%', () => {
    const { container } = render(<CharCount length={80} max={100} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('shows past 80% and flags the limit', () => {
    const { rerender } = render(<CharCount length={81} max={100} />);
    expect(screen.getByText('81 / 100')).toHaveClass('text-muted-foreground');
    rerender(<CharCount length={100} max={100} />);
    expect(screen.getByText('100 / 100')).toHaveClass('text-destructive');
  });
});
