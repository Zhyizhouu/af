import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Checkbox } from './checkbox';

describe('Checkbox', () => {
  it('marks a completion tick with data-variant', () => {
    render(<Checkbox variant="tick" aria-label="Done" />);
    expect(screen.getByRole('checkbox', { name: 'Done' }).getAttribute('data-variant')).toBe('tick');
  });

  it('leaves data-variant off a plain checkbox', () => {
    render(<Checkbox aria-label="Plain" />);
    expect(screen.getByRole('checkbox', { name: 'Plain' }).hasAttribute('data-variant')).toBe(false);
  });

  it('renders an svg check path and no AF text when a tick is checked', () => {
    const { container } = render(<Checkbox variant="tick" checked aria-label="Done" />);
    expect(container.querySelector('svg path')).not.toBeNull();
    expect(container.textContent).not.toContain('AF');
  });
});
