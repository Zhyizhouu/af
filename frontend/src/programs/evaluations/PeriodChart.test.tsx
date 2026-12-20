import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { PeriodChart } from './PeriodChart';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await db().listVersions.put({
    id: 'v1',
    list: 'daily',
    effectiveFrom: '2000-01-01',
    scope: 'onward',
    sections: [{ id: 's1', title: 'Work', items: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })), notes: [] }],
    createdAt: 1,
    updatedAt: 1,
    deleted: false,
  });
  await db().dailyChecks.put({ id: '2026-12-15', day: '2026-12-15', ticked: ['a', 'b'], note: '', updatedAt: 1, deleted: false });
});

describe('PeriodChart', () => {
  it('shows a percent for a ticked day and a dash with a dashed box for a past unfilled one', async () => {
    const { container } = render(
      <PeriodChart kind="week" start="2026-12-14" end="2026-12-20" today="2026-12-17" firstDay="2026-12-15" />,
    );
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tue: 2 of 4 ticked' })).toBeInTheDocument();
    expect(screen.getAllByText('-')).toHaveLength(1);
    expect(container.querySelectorAll('.eval-chart__miss')).toHaveLength(1);
  });

  it('shows nothing for days before the first day, today and the future', async () => {
    const { container } = render(
      <PeriodChart kind="week" start="2026-12-14" end="2026-12-20" today="2026-12-17" firstDay="2026-12-17" />,
    );
    await screen.findByRole('img', { name: 'Tue: 0 of 0 ticked' });
    expect(screen.queryByText('50%')).toBeNull();
    expect(screen.queryByText('-')).toBeNull();
    expect(container.querySelectorAll('.eval-chart__miss')).toHaveLength(0);
  });
});
