import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DateToolbar } from './DateToolbar';

const views = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
];

function setup() {
  const handlers = { onPrev: vi.fn(), onNext: vi.fn(), onToday: vi.fn(), onView: vi.fn() };
  const utils = render(
    <DateToolbar
      label="Mon 1 Jan"
      views={views}
      view="day"
      extra={<span>extra-bit</span>}
      trailing={<button type="button">New thing</button>}
      {...handlers}
    />,
  );
  return { ...handlers, ...utils };
}

describe('DateToolbar', () => {
  it('renders the label, extra and trailing content', () => {
    setup();
    expect(screen.getByText('Mon 1 Jan')).toBeInTheDocument();
    expect(screen.getByText('extra-bit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New thing' })).toBeInTheDocument();
  });

  it('calls the prev, next and today handlers', () => {
    const { onPrev, onNext, onToday } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onToday).toHaveBeenCalledTimes(1);
  });

  it('exposes the view switch with aria-pressed and calls onView', () => {
    const { onView } = setup();
    expect(screen.getByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(onView).toHaveBeenCalledWith('week');
  });

  it('spaces the row from the content below', () => {
    const { container } = setup();
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveClass('mb-4', 'gap-x-3', 'gap-y-2.5', 'flex-wrap');
  });

  it('sizes only buttons at 13px so fields keep their 16px phone size', () => {
    const css = readFileSync(resolve(__dirname, 'DateToolbar.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /font-size/.test(m[2] ?? ''));
    expect(rules.length).toBeGreaterThan(0);
    for (const m of rules) {
      const selector = (m[1] ?? '').trim();
      if (/\.dt-select$/.test(selector)) expect(m[2]).toMatch(/font-size:\s*16px/);
      else expect(selector).toMatch(/button\.dt-ctl$/);
    }
  });
});
