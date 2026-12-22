import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './toast';

function Fire({ text, tone }: { text: string; tone?: 'info' | 'error' }) {
  const { toast } = useToast();
  return <button onClick={() => toast({ text, tone })}>fire</button>;
}

const setup = (tone?: 'info' | 'error') =>
  render(
    <ToastProvider>
      <Fire text="Saved." tone={tone} />
    </ToastProvider>,
  );

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('toast', () => {
  it('counts an identical text instead of adding another', () => {
    setup();
    fireEvent.click(screen.getByText('fire'));
    fireEvent.click(screen.getByText('fire'));
    expect(screen.getAllByText('Saved.')).toHaveLength(1);
    expect(screen.getByText('x2')).toBeInTheDocument();
  });

  it('disappears after the duration', () => {
    setup();
    fireEvent.click(screen.getByText('fire'));
    act(() => void vi.advanceTimersByTime(2600));
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('keeps an error until closed', () => {
    setup('error');
    fireEvent.click(screen.getByText('fire'));
    act(() => void vi.advanceTimersByTime(60000));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Close notification'));
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('pauses while hovered', () => {
    setup();
    fireEvent.click(screen.getByText('fire'));
    const card = screen.getByRole('status');
    fireEvent.mouseEnter(card);
    act(() => void vi.advanceTimersByTime(10000));
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    fireEvent.mouseLeave(card);
    act(() => void vi.advanceTimersByTime(2600));
    expect(screen.queryByText('Saved.')).toBeNull();
  });
});
