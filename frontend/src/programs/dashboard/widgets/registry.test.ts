import { describe, expect, it } from 'vitest';
import { widgetCatalogFor } from './registry';

describe('widgetCatalogFor', () => {
  it('hides the daily widget from non-admins', () => {
    expect(widgetCatalogFor(false).some((w) => w.id === 'daily')).toBe(false);
    expect(widgetCatalogFor(true).some((w) => w.id === 'daily')).toBe(true);
  });
});
