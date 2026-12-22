import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoldButton } from './hold-button';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('HoldButton', () => {
  it('confirms after 900 ms of holding', () => {
    const onConfirm = vi.fn();
    render(<HoldButton action="lock" onConfirm={onConfirm} />);
    const b = screen.getByRole('button');
    fireEvent.pointerDown(b);
    act(() => void vi.advanceTimersByTime(899));
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(2));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancels on early release', () => {
    const onConfirm = vi.fn();
    render(<HoldButton action="lock" onConfirm={onConfirm} />);
    const b = screen.getByRole('button');
    fireEvent.pointerDown(b);
    act(() => void vi.advanceTimersByTime(400));
    fireEvent.pointerUp(b);
    act(() => void vi.advanceTimersByTime(2000));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('reads Hold to <action>', () => {
    render(<HoldButton action="lock" onConfirm={() => {}} />);
    expect(screen.getByText('Hold to lock')).toBeInTheDocument();
  });
});
