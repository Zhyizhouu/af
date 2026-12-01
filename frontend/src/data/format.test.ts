import { describe, expect, it } from 'vitest';
import { formatDuration } from './format';

describe('formatDuration', () => {
  it('writes hours and minutes', () => {
    expect(formatDuration(65)).toBe('1h 5m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(45)).toBe('45m');
  });

  it('rounds and clamps', () => {
    expect(formatDuration(-5)).toBe('0m');
    expect(formatDuration(59.6)).toBe('1h');
  });
});
