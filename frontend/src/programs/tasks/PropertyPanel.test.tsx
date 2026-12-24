import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { PropertyPanel } from './PropertyPanel';
import { addOption, listProperties, saveProperty } from './store';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const noop = () => {};
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
const mount = async () =>
  render(<PropertyPanel properties={await listProperties()} onClose={noop} onChange={noop} />);

describe('PropertyPanel Enter', () => {
  it('saves one property when submitted twice quickly', async () => {
    await mount();
    const name = screen.getByPlaceholderText('Property name');
    fireEvent.change(name, { target: { value: 'Owner' } });
    const form = name.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await settle();

    expect((await listProperties()).map((p) => p.name)).toEqual(['Owner']);
  });

  it('saves nothing for an empty name', async () => {
    await mount();
    fireEvent.submit(screen.getByPlaceholderText('Property name').closest('form')!);
    await settle();

    expect(await db().taskProperties.count()).toBe(0);
  });

  it('renames an option on Enter', async () => {
    const property = await saveProperty({ name: 'Kind', type: 'select' });
    await addOption(property.id, 'Old');
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /option/i }));
    const field = screen.getByDisplayValue('Old');
    field.focus();
    fireEvent.change(field, { target: { value: 'New' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(field).not.toHaveFocus();
    await expect.poll(async () => (await listProperties())[0]?.options[0]?.label).toBe('New');
  });
});
