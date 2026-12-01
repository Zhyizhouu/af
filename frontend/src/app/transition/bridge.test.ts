import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentDesk,
  hasDashboardBackListener,
  onCalendarEnterRequest,
  onDashboardBackRequest,
  requestDashboardBack,
  registerDesk,
  requestCalendarEnter,
  whenDeskReady,
  type DeskBridge,
} from './bridge';
import type { Quad } from './homography';

const snap = { url: 'x', rect: { left: 0, top: 0, width: 1, height: 1 } };

const quad: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

afterEach(() => {
  registerDesk(null);
  vi.useRealTimers();
});

describe('bridge', () => {
  it('registers and clears the desk', () => {
    const b: DeskBridge = { quadOf: () => quad, snapshot: () => snap };
    registerDesk(b);
    expect(currentDesk()).toBe(b);
    registerDesk(null);
    expect(currentDesk()).toBeNull();
  });

  it('notifies enter listeners until unsubscribed', () => {
    const fn = vi.fn();
    const off = onCalendarEnterRequest(fn);
    requestCalendarEnter();
    off();
    requestCalendarEnter();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('resolves when a desk with a calendar quad appears', async () => {
    vi.useFakeTimers();
    const p = whenDeskReady(500);
    await vi.advanceTimersByTimeAsync(100);
    registerDesk({ quadOf: () => quad, snapshot: () => null });
    await vi.advanceTimersByTimeAsync(40);
    await expect(p).resolves.not.toBeNull();
  });

  it('times out with null when the quad stays missing', async () => {
    vi.useFakeTimers();
    registerDesk({ quadOf: () => null, snapshot: () => null });
    const p = whenDeskReady(300);
    await vi.advanceTimersByTimeAsync(400);
    await expect(p).resolves.toBeNull();
  });

  it('notifies dashboard back listeners and reports whether any exist', () => {
    expect(hasDashboardBackListener()).toBe(false);
    const fn = vi.fn();
    const off = onDashboardBackRequest(fn);
    expect(hasDashboardBackListener()).toBe(true);
    requestDashboardBack();
    off();
    requestDashboardBack();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(hasDashboardBackListener()).toBe(false);
  });

  it('stops polling and resolves null when aborted', async () => {
    vi.useFakeTimers();
    const ctl = new AbortController();
    const p = whenDeskReady(5000, ctl.signal);
    await vi.advanceTimersByTimeAsync(100);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(16);
    await expect(p).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves null at once when already aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    registerDesk({ quadOf: () => quad, snapshot: () => snap });
    await expect(whenDeskReady(500, ctl.signal)).resolves.toBeNull();
  });
});
