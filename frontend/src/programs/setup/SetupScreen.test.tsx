import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { jakartaDayKey } from '../habits/time';
import { ensureSeeds } from '../../data/lists';
import { SetupScreen } from './SetupScreen';

let admin = true;
let revision = 0;
vi.mock('../../app/session', () => ({
  useSession: () => ({ admin, revision, requestSync: vi.fn() }),
}));

beforeEach(async () => {
  admin = true;
  revision = 0;
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await ensureSeeds(true);
});

const today = () => jakartaDayKey();
const rows = () => db().listVersions.where('list').equals('daily').toArray();

async function editFirstItem() {
  const input = (await screen.findAllByLabelText(/^Item 1 in /))[0]!;
  fireEvent.change(input, { target: { value: 'Changed item' } });
}

describe('SetupScreen', () => {
  it('offers four lists to the admin and two to others', async () => {
    const { unmount } = render(<SetupScreen />);
    const group = await screen.findByRole('group', { name: 'List' });
    expect(group.querySelectorAll('button')).toHaveLength(4);
    unmount();
    admin = false;
    render(<SetupScreen />);
    const other = await screen.findByRole('group', { name: 'List' });
    expect(other.querySelectorAll('button')).toHaveLength(2);
  });

  it('keeps Save disabled until something changes', async () => {
    render(<SetupScreen />);
    await screen.findAllByLabelText(/^Item 1 in /);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await editFirstItem();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('writes a day version for Today only', async () => {
    render(<SetupScreen />);
    await editFirstItem();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Today only' }));
    await waitFor(async () => {
      const day = (await rows()).find((r) => r.scope === 'day');
      expect(day?.effectiveFrom).toBe(today());
      expect(day?.sections[0]!.items[0]!.label).toBe('Changed item');
    });
  });

  it('writes an onward version for From today onward', async () => {
    render(<SetupScreen />);
    await editFirstItem();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'From today onward' }));
    await waitFor(async () => {
      const onward = (await rows()).find((r) => r.scope === 'onward' && r.effectiveFrom === today());
      expect(onward?.sections[0]!.items[0]!.label).toBe('Changed item');
    });
  });

  it('keeps an unsaved edit when the revision changes', async () => {
    const { rerender } = render(<SetupScreen />);
    await editFirstItem();
    revision = 1;
    rerender(<SetupScreen />);
    await new Promise((r) => setTimeout(r, 50));
    expect((await screen.findAllByLabelText(/^Item 1 in /))[0]).toHaveValue('Changed item');
  });

  it('adds and focuses a new item below on Enter', async () => {
    render(<SetupScreen />);
    const first = (await screen.findAllByLabelText(/^Item 1 in /))[0]!;
    const section = first.closest('section')!;
    const items = () => section.querySelectorAll('[data-item]');
    const before = items().length;
    expect(fireEvent.keyDown(first, { key: 'Enter' })).toBe(false);
    expect(items()).toHaveLength(before + 1);
    expect(items()[1]).toHaveFocus();
    expect(items()[1]).toHaveValue('');
    fireEvent.keyDown(items()[1]!, { key: 'Enter' });
    expect(items()).toHaveLength(before + 1);
  });

  it('turns a pasted line break into a space', async () => {
    render(<SetupScreen />);
    const first = (await screen.findAllByLabelText(/^Item 1 in /))[0]!;
    fireEvent.change(first, { target: { value: 'one\r\ntwo' } });
    expect(first).toHaveValue('one two');
  });

  it('focuses the first item on Enter in a section title', async () => {
    render(<SetupScreen />);
    const title = (await screen.findAllByLabelText('Section 1 title'))[0]!;
    title.focus();
    expect(fireEvent.keyDown(title, { key: 'Enter' })).toBe(false);
    expect(title.closest('section')!.querySelector('[data-item]')).toHaveFocus();
  });
});
