import { useState } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useSession } from '../../app/session';
import { programs } from '../../app/programs';
import { auth, authErrorMessage, type User } from '../../data/firebase';
import type { SettingsRow } from '../../data/db';
import {
  PROCTOR_MINUTES_MAX,
  PROCTOR_MINUTES_MIN,
  isCurrencyCode,
  readLedgerSettings,
  type LedgerRate,
} from '../../data/ledger';
import { changeEmail, changePassword, hasPasswordProvider, providerLabel } from './store';

type Tab = 'credentials' | 'font' | 'apps' | 'ledger';

const tabs: { id: Tab; label: string }[] = [
  { id: 'credentials', label: 'Credentials' },
  { id: 'font', label: 'Font Settings' },
  { id: 'apps', label: 'Displayed Applications' },
  { id: 'ledger', label: 'Ledger' },
];

/**
 * reAFresh · Profile — reached from the settings icon in the nav bar rather
 * than a routed program (see `Shell.tsx`); this is account preferences, not
 * a place to work, so it never earned a slot in `app/programs.ts`'s list.
 */
export function ProfileScreen({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings } = useSession();
  const [tab, setTab] = useState<Tab>('credentials');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="surface-3d rounded-2xl border-0 bg-transparent sm:max-w-[640px]" aria-label="Settings">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList className="seg h-auto w-full justify-start rounded-[var(--c-radius-sm)] border p-0">
            {tabs.map((option) => (
              <TabsTrigger
                key={option.id}
                value={option.id}
                className="seg__item h-auto min-h-8 flex-1 whitespace-normal rounded-none border-0 px-1.5 py-1.5 text-center text-[11px] leading-tight shadow-none after:hidden focus-visible:ring-0 sm:px-3 sm:text-sm"
              >
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="credentials" className="mt-4">
            <CredentialsPanel />
          </TabsContent>
          <TabsContent value="font" className="mt-4">
            <FontSettingsPanel settings={settings} onChange={updateSettings} />
          </TabsContent>
          <TabsContent value="apps" className="mt-4">
            <DisplayedAppsPanel settings={settings} onChange={updateSettings} />
          </TabsContent>
          <TabsContent value="ledger" className="mt-4">
            <LedgerPanel />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function CredentialsPanel() {
  const current: User | null = auth().currentUser;
  const canChangeCredentials = hasPasswordProvider(current);

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [nextEmail, setNextEmail] = useState('');
  const [busy, setBusy] = useState<'password' | 'email' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runPasswordChange = async () => {
    setBusy('password');
    setError(null);
    setMessage(null);
    try {
      await changePassword(currentPassword, nextPassword);
      setCurrentPassword('');
      setNextPassword('');
      setMessage('Password changed.');
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const runEmailChange = async () => {
    setBusy('email');
    setError(null);
    setMessage(null);
    try {
      const target = nextEmail.trim();
      await changeEmail(currentPassword, target);
      setNextEmail('');
      setMessage(`Check ${target} to confirm the change.`);
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] uppercase tracking-[0.08em] text-subtle-foreground">Email</span>
          <span className="text-[14px] text-foreground">{current?.email ?? '—'}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] uppercase tracking-[0.08em] text-subtle-foreground">Signed in with</span>
          <span className="text-[14px] text-foreground">{providerLabel(current)}</span>
        </div>
      </div>

      {canChangeCredentials ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="prf-current-password">Current password</Label>
            <Input
              id="prf-current-password"
              type="password"
              className="inset-field rounded-[10px]"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-3">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="prf-next-password">New password</Label>
              <Input
                id="prf-next-password"
                type="password"
                className="inset-field rounded-[10px]"
                autoComplete="new-password"
                value={nextPassword}
                onChange={(event) => setNextPassword(event.target.value)}
              />
            </div>
            <Button
              variant="gradient"
              disabled={!currentPassword || nextPassword.length < 6 || busy !== null}
              onClick={() => void runPasswordChange()}
            >
              <KeyRound />
              Change password
            </Button>
          </div>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-3">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="prf-next-email">New email</Label>
              <Input
                id="prf-next-email"
                type="email"
                className="inset-field rounded-[10px]"
                value={nextEmail}
                onChange={(event) => setNextEmail(event.target.value)}
              />
            </div>
            <Button
              variant="ghost"
              disabled={!currentPassword || !nextEmail.trim() || busy !== null}
              onClick={() => void runEmailChange()}
            >
              <Mail />
              Change email
            </Button>
          </div>
        </>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Signed in with Google — no password to manage here.
        </p>
      )}

      {message && (
        <div
          role="status"
          className="rounded-[10px] border px-3 py-2 text-[13px]"
          style={{ color: '#86efac', background: 'rgba(52,211,153,0.08)', borderColor: 'rgba(52,211,153,0.35)' }}
        >
          {message}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-[10px] border px-3 py-2 text-[13px]"
          style={{ color: '#fda4af', background: 'rgba(251,113,133,0.08)', borderColor: 'rgba(251,113,133,0.35)' }}
        >
          {error}
        </div>
      )}
    </div>
  );
}

const fontOptions: { value: SettingsRow['font']; label: string; family: string }[] = [
  { value: 'default', label: 'Our current', family: 'var(--af-sans)' },
  { value: 'times', label: 'Times New Roman', family: "'Times New Roman', Times, Georgia, serif" },
  { value: 'garamond', label: 'EB Garamond', family: "'EB Garamond', Garamond, Georgia, serif" },
  { value: 'marcellus', label: 'Marcellus', family: "Marcellus, 'Trajan Pro', Georgia, serif" },
  { value: 'consolas', label: 'Consolas', family: "Consolas, 'Cascadia Mono', Menlo, monospace" },
];

const themeOptions: { value: SettingsRow['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const widthOptions: { value: boolean; label: string }[] = [
  { value: false, label: 'Reading' },
  { value: true, label: 'Full page' },
];

function FontSettingsPanel({
  settings,
  onChange,
}: {
  settings: SettingsRow;
  onChange: (patch: Partial<Omit<SettingsRow, 'id'>>) => Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <span className="mb-2 block text-[12px] uppercase tracking-[0.08em] text-subtle-foreground">Font</span>
        <div role="radiogroup" aria-label="Font" className="seg h-auto w-full">
          {fontOptions.map((option) => {
            const active = settings.font === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                data-state={active ? 'active' : 'inactive'}
                className="seg__item flex flex-1 flex-col items-center gap-2 py-4"
                onClick={() => void onChange({ font: option.value })}
              >
                <span className="text-2xl" style={{ fontFamily: option.family }}>
                  Aa
                </span>
                <span className="text-[12px] text-muted-foreground">{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-[12px] uppercase tracking-[0.08em] text-subtle-foreground">Theme</span>
        <div role="radiogroup" aria-label="Theme" className="seg h-auto w-full">
          {themeOptions.map((option) => {
            const active = settings.theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                data-state={active ? 'active' : 'inactive'}
                className="seg__item flex-1 py-2.5"
                onClick={() => void onChange({ theme: option.value })}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-[12px] uppercase tracking-[0.08em] text-subtle-foreground">Page width</span>
        <div role="radiogroup" aria-label="Page width" className="seg h-auto w-full">
          {widthOptions.map((option) => {
            const active = settings.fullWidth === option.value;
            return (
              <button
                key={String(option.value)}
                type="button"
                role="radio"
                aria-checked={active}
                data-state={active ? 'active' : 'inactive'}
                className="seg__item flex-1 py-2.5"
                onClick={() => void onChange({ fullWidth: option.value })}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {settings.fullWidth
            ? 'Every program fills the window.'
            : 'Every program sits in a reading column.'}
        </p>
      </div>
    </div>
  );
}

function DisplayedAppsPanel({
  settings,
  onChange,
}: {
  settings: SettingsRow;
  onChange: (patch: Partial<Omit<SettingsRow, 'id'>>) => Promise<void>;
}) {
  const hidden = new Set(settings.hiddenPrograms);

  const toggle = (slug: string) => {
    const next = new Set(hidden);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    void onChange({ hiddenPrograms: [...next] });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-foreground">
        Choose which applications show in the nav bar, the dashboard, and the split picker.
      </p>
      <ul className="flex flex-col gap-1">
        {programs.filter((program) => !program.archived).map((program) => {
          const checked = !hidden.has(program.slug);
          const id = `prf-app-${program.slug}`;
          return (
            <li
              key={program.slug}
              className="flex items-center gap-3 border-b border-white/[0.06] px-2 py-2 last:border-b-0"
            >
              <span className="shrink-0 font-mono text-[14px] text-muted-foreground">{program.mark}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-foreground">{program.name}</span>
              <Label htmlFor={id} className="shrink-0 gap-2 text-[12px] text-muted-foreground">
                {checked ? 'Shown' : 'Hidden'}
                <Checkbox id={id} checked={checked} onCheckedChange={() => toggle(program.slug)} />
              </Label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface RateForm {
  none: boolean;
  amount: string;
  per: LedgerRate['per'];
}

const rateForm = (rate: LedgerRate | null): RateForm =>
  rate ? { none: false, amount: String(rate.amount), per: rate.per } : { none: true, amount: '', per: 'session' };

function LedgerPanel() {
  const { settings, updateSettings } = useSession();
  const [minutes, setMinutesRaw] = useState(String(settings.ledger.proctorMinutes));
  const [currency, setCurrencyRaw] = useState(settings.ledger.currency);
  const [proctor, setProctorRaw] = useState(() => rateForm(settings.ledger.rates.proctor));
  const [ta, setTaRaw] = useState(() => rateForm(settings.ledger.rates.ta));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  const edited = <T,>(set: (next: T) => void) => (next: T) => {
    setSaved(false);
    setFailed(false);
    set(next);
  };
  const setMinutes = edited(setMinutesRaw);
  const setCurrency = edited(setCurrencyRaw);
  const setProctor = edited(setProctorRaw);
  const setTa = edited(setTaRaw);

  const save = async () => {
    const found: Record<string, string> = {};
    const length = Number(minutes);
    if (minutes.trim() === '' || !Number.isInteger(length) || length < PROCTOR_MINUTES_MIN || length > PROCTOR_MINUTES_MAX) {
      found.minutes = `Enter whole minutes from ${PROCTOR_MINUTES_MIN} to ${PROCTOR_MINUTES_MAX}.`;
    }
    const code = currency.trim().toUpperCase();
    if (!isCurrencyCode(code)) found.currency = 'Enter a 3-letter currency code.';
    const rateOf = (key: 'proctor' | 'ta', form: RateForm): LedgerRate | null => {
      if (form.none) return null;
      const amount = Number(form.amount);
      if (form.amount.trim() === '' || !Number.isFinite(amount) || amount < 0) {
        found[key] = 'Enter an amount of 0 or more.';
        return null;
      }
      return { amount, per: form.per };
    };
    const proctorRate = rateOf('proctor', proctor);
    const taRate = rateOf('ta', ta);
    setErrors(found);
    setSaved(false);
    setFailed(false);
    if (Object.keys(found).length > 0) return;
    try {
      await updateSettings({
        ledger: readLedgerSettings({
          proctorMinutes: length,
          currency: code,
          rates: { proctor: proctorRate, ta: taRate },
        }),
      });
      setSaved(true);
    } catch {
      setFailed(true);
    }
  };

  const rateRow = (
    key: 'proctor' | 'ta',
    label: string,
    form: RateForm,
    set: (next: RateForm) => void,
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`prf-ledger-${key}`}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={`prf-ledger-${key}`}
          type="number"
          min={0}
          step="any"
          className="rounded-[10px]"
          disabled={form.none}
          value={form.amount}
          onChange={(event) => set({ ...form, amount: event.target.value })}
        />
        <select
          aria-label={`${label} basis`}
          className="h-9 rounded-[10px] border border-[var(--c-line-strong)] bg-transparent px-2 text-[14px] text-foreground"
          value={form.none ? 'none' : form.per}
          onChange={(event) =>
            event.target.value === 'none'
              ? set({ ...form, none: true })
              : set({ none: false, amount: form.amount, per: event.target.value as LedgerRate['per'] })
          }
        >
          <option value="session">per session</option>
          <option value="hour">per hour</option>
          <option value="none">No rate</option>
        </select>
      </div>
      {errors[key] && (
        <p role="alert" className="text-[12px] text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[13px] text-muted-foreground">
        Hours come from proctor sessions and Teaching events. Rates turn them into a pay estimate on the Desk.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="prf-ledger-minutes">Proctor session length</Label>
          <Input
            id="prf-ledger-minutes"
            type="number"
            min={PROCTOR_MINUTES_MIN}
            max={PROCTOR_MINUTES_MAX}
            className="rounded-[10px]"
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
          {errors.minutes && (
            <p role="alert" className="text-[12px] text-destructive">
              {errors.minutes}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="prf-ledger-currency">Currency</Label>
          <Input
            id="prf-ledger-currency"
            maxLength={3}
            className="rounded-[10px] uppercase"
            value={currency}
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          />
          {errors.currency && (
            <p role="alert" className="text-[12px] text-destructive">
              {errors.currency}
            </p>
          )}
        </div>
      </div>
      {rateRow('proctor', 'Proctor rate', proctor, setProctor)}
      {rateRow('ta', 'TA rate', ta, setTa)}
      <div className="flex items-center gap-3">
        <Button onClick={() => void save()}>Save</Button>
        <span role="status" className="text-[13px] text-muted-foreground">{saved ? 'Saved.' : ''}</span>
        {failed && <span role="alert" className="text-[13px] text-destructive">That did not save. Try again.</span>}
      </div>
    </div>
  );
}
