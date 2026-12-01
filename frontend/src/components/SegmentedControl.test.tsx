import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './SegmentedControl';

const options = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
];

describe('SegmentedControl', () => {
  it('labels the group and marks the current option', () => {
    render(<SegmentedControl label="Mode" options={options} value="a" onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Mode' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Beta' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('calls onChange with the option id', () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Mode" options={options} value="a" onChange={onChange} size="toolbar" />);
    fireEvent.click(screen.getByRole('button', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('adds an extra class to the group', () => {
    render(<SegmentedControl label="Mode" options={options} value="a" onChange={() => {}} className="shrink-0" />);
    expect(screen.getByRole('group', { name: 'Mode' })).toHaveClass('seg', 'shrink-0');
  });

  it('disables every option', () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Mode" options={options} value="a" onChange={onChange} disabled />);
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Beta' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Beta' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('supports the compact size', () => {
    render(<SegmentedControl label="Mode" options={options} value="a" onChange={() => {}} size="compact" />);
    expect(screen.getByRole('group', { name: 'Mode' })).toHaveClass('seg--compact');
  });
});
