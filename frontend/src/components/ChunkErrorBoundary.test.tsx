import { lazy, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChunkErrorBoundary } from './ChunkErrorBoundary';

describe('ChunkErrorBoundary', () => {
  it('shows the fallback when the chunk rejects and offers both actions', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = lazy(() => Promise.reject(new Error('chunk')));
    const onFallback = vi.fn();
    const onRetry = vi.fn();
    render(
      <ChunkErrorBoundary message="The desk could not load." fallbackLabel="Use widgets" onFallback={onFallback} onRetry={onRetry}>
        <Suspense fallback={<p>loading</p>}>
          <Broken />
        </Suspense>
      </ChunkErrorBoundary>,
    );
    expect(await screen.findByText('The desk could not load.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use widgets' }));
    expect(onFallback).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});
