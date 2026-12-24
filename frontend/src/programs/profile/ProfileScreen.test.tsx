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
const account = vi.hoisted(() => ({
  user: null as null | { email: string; providerData: { providerId: string }[] },
  changePassword: vi.fn(async () => {}),
  changeEmail: vi.fn(async () => {}),
}));
vi.mock('../../data/firebase', () => ({
  auth: () => ({ currentUser: account.user }),
  authErrorMessage: () => 'Wrong password.',
  changePassword: account.changePassword,
  changeEmail: account.changeEmail,
}));

function openTab(name: string) {
  render(<ProfileScreen onClose={() => {}} />);
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

async function openLedger() {
  openTab('Ledger');
  await screen.findByLabelText('Proctor session length');
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => {
  vi.clearAllMocks();
  account.user = null;
});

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

  it('saves when the form is submitted', async () => {
    await openLedger();
    fireEvent.submit(screen.getByRole('form', { name: 'Ledger' }));
    await screen.findByText('Saved.');
    expect(updateSettings).toHaveBeenCalledTimes(1);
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
    openTab('Appearance');
    expect(await screen.findByText('EB Garamond')).toBeInTheDocument();
    expect(screen.getByText('Marcellus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Marcellus/ }));
    expect(updateSettings).toHaveBeenCalledWith({ font: 'marcellus' });
  });
});

describe('Profile apps panel', () => {
  it('hides a program when its row is clicked', async () => {
    openTab('Apps');
    fireEvent.click(await screen.findByText('To-Do'));
    expect(updateSettings).toHaveBeenCalledWith({ hiddenPrograms: ['todo'] });
  });
});

describe('Profile font keyboard', () => {
  it('selects the next font on arrow down', async () => {
    openTab('Appearance');
    fireEvent.keyDown(await screen.findByRole('radio', { name: 'System default' }), { key: 'ArrowDown' });
    expect(updateSettings).toHaveBeenCalledWith({ font: 'times' });
    expect(screen.getByRole('radio', { name: 'Times New Roman' })).toHaveFocus();
  });
});

describe('Profile account panel', () => {
  const signIn = () => {
    account.user = { email: 'someone@example.test', providerData: [{ providerId: 'password' }] };
    render(<ProfileScreen onClose={() => {}} />);
  };
  const fill = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-secret' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-secret' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Change password' }));
  };

  it('opens the password form, submits it and closes', async () => {
    signIn();
    expect(screen.queryByLabelText('New password')).toBeNull();
    fill();
    expect(await screen.findByText('Password changed.')).toHaveAttribute('role', 'status');
    expect(account.changePassword).toHaveBeenCalledWith('old-secret', 'new-secret');
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.getByRole('button', { name: 'Change password' })).toHaveFocus();
  });

  it('keeps the form open on an error', async () => {
    account.changePassword.mockRejectedValueOnce(new Error('bad'));
    signIn();
    fill();
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password.');
    expect(screen.getByLabelText('New password')).toHaveValue('new-secret');
  });

  it('shows no Change button for a Google account', () => {
    account.user = { email: 'someone@example.test', providerData: [{ providerId: 'google.com' }] };
    render(<ProfileScreen onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: /Change/ })).toBeNull();
    expect(screen.getByText(/You sign in with Google/)).toBeInTheDocument();
  });
});
