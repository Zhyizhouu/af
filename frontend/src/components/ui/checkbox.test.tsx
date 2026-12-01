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
});
