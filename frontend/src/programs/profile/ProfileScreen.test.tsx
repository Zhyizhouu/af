import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProfileScreen } from './ProfileScreen';

const updateSettings = vi.fn(async () => {});
const ledger = { proctorMinutes: 120, currency: 'IDR', rates: { proctor: null, ta: null } };

vi.mock('../../app/session', () => ({
  useSession: () => ({
    settings: { font: 'default', theme: 'system', fullWidth: false, hiddenPrograms: [], ledger },
    updateSettings,
  }),
}));
vi.mock('../../data/firebase', () => ({
  auth: () => ({ currentUser: null }),
  authErrorMessage: () => '',
}));

async function openLedger() {
  render(<ProfileScreen onClose={() => {}} />);
  const tab = screen.getByRole('tab', { name: 'Ledger' });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await screen.findByLabelText('Proctor session length');
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => updateSettings.mockClear());

describe('Profile Ledger panel', () => {
  it('saves valid values as a fresh ledger object', async () => {
    await openLedger();
    fireEvent.change(screen.getByLabelText('Proctor session length'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Proctor rate basis'), { target: { value: 'session' } });
    fireEvent.change(screen.getByLabelText('Proctor rate'), { target: { value: '50000' } });
    save();
    await screen.findByText('Saved.');
    const arg = (updateSettings.mock.calls[0] as unknown[])[0] as { ledger: typeof ledger };
    expect(arg.ledger).toEqual({
      proctorMinutes: 90,
      currency: 'IDR',
      rates: { proctor: { amount: 50000, per: 'session' }, ta: null },
    });
    expect(arg.ledger).not.toBe(ledger);
    expect(ledger.proctorMinutes).toBe(120);
  });

  it('rejects a short session and a negative rate', async () => {
    await openLedger();
    fireEvent.change(screen.getByLabelText('Proctor session length'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Proctor rate basis'), { target: { value: 'session' } });
    fireEvent.change(screen.getByLabelText('Proctor rate'), { target: { value: '-3' } });
    save();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('saves null for No rate', async () => {
    await openLedger();
    fireEvent.change(screen.getByLabelText('Proctor rate basis'), { target: { value: 'session' } });
    fireEvent.change(screen.getByLabelText('Proctor rate'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Proctor rate basis'), { target: { value: 'none' } });
    save();
    await screen.findByText('Saved.');
    const arg = (updateSettings.mock.calls[0] as unknown[])[0] as { ledger: typeof ledger };
    expect(arg.ledger.rates.proctor).toBeNull();
  });

  it('shows an alert when the save fails and no Saved message', async () => {
    updateSettings.mockRejectedValueOnce(new Error('offline'));
    await openLedger();
    save();
    expect(await screen.findByText('That did not save. Try again.')).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('clears Saved after an edit', async () => {
    await openLedger();
    save();
    await screen.findByText('Saved.');
    fireEvent.change(screen.getByLabelText('Proctor session length'), { target: { value: '100' } });
    expect(screen.queryByText('Saved.')).toBeNull();
  });
});

describe('Profile font panel', () => {
  it('lists the serif options and saves the chosen one', async () => {
    render(<ProfileScreen onClose={() => {}} />);
    const tab = screen.getByRole('tab', { name: 'Font Settings' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(await screen.findByText('EB Garamond')).toBeInTheDocument();
    expect(screen.getByText('Marcellus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Marcellus/ }));
    expect(updateSettings).toHaveBeenCalledWith({ font: 'marcellus' });
  });
});
