import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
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
import '../../components/SegmentedControl.css';
import './settings.css';

type Tab = 'credentials' | 'font' | 'apps' | 'ledger';

const tabs: { id: Tab; label: string }[] = [
  { id: 'credentials', label: 'Account' },
  { id: 'font', label: 'Appearance' },
  { id: 'apps', label: 'Apps' },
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
      <DialogContent className="set-dialog" aria-label="Settings">
        <DialogHeader className="set-head">
          <DialogTitle>Settings</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="set-tabs">
          <TabsList className="set-tablist">
            {tabs.map((option) => (
              <TabsTrigger key={option.id} value={option.id} className="set-tab">
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="credentials" className="set-panel">
            <CredentialsPanel />
          </TabsContent>
          <TabsContent value="font" className="set-panel">
            <FontSettingsPanel settings={settings} onChange={updateSettings} />
          </TabsContent>
          <TabsContent value="apps" className="set-panel">
            <DisplayedAppsPanel settings={settings} onChange={updateSettings} />
          </TabsContent>
          <TabsContent value="ledger" className="set-panel">
            <LedgerPanel />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

type Form = 'email' | 'password';

function CredentialsPanel() {
  const current: User | null = auth().currentUser;
  const canChangeCredentials = hasPasswordProvider(current);
  const email = current?.email ?? '-';

  const [open, setOpen] = useState<Form | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [nextEmail, setNextEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openers = { email: useRef<HTMLButtonElement>(null), password: useRef<HTMLButtonElement>(null) };
  const returnTo = useRef<Form | null>(null);

  useEffect(() => {
    if (open || busy || !returnTo.current) return;
    openers[returnTo.current].current?.focus();
    returnTo.current = null;
  });

  const clear = () => {
    setCurrentPassword('');
    setNextPassword('');
    setNextEmail('');
    setError(null);
  };

  const show = (form: Form) => {
    if (form === open) return;
    clear();
    setMessage(null);
    setOpen(form);
  };

  const close = () => {
    returnTo.current = open;
    clear();
    setOpen(null);
  };

  const ready =
    !busy && !!currentPassword && (open === 'password' ? nextPassword.length >= 6 : !!nextEmail.trim());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (open === 'password') {
        await changePassword(currentPassword, nextPassword);
        setMessage('Password changed.');
      } else {
        const target = nextEmail.trim();
        await changeEmail(currentPassword, target);
        setMessage(`Check ${target} to confirm the change.`);
      }
      close();
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const changeButton = (form: Form) =>
    canChangeCredentials && (
      <Button
        ref={openers[form]}
        type="button"
        variant="outline"
        aria-label={`Change ${form}`}
        aria-expanded={open === form}
        disabled={busy}
        onClick={() => show(form)}
      >
        Change
      </Button>
    );

  const field = (
    id: string,
    label: string,
    props: React.ComponentProps<typeof Input>,
    value: string,
    set: (next: string) => void,
    help?: string,
  ) => (
    <div className="set-field">
      <Label htmlFor={id} className="set-name">
        {label}
      </Label>
      <Input
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        value={value}
        onChange={(event) => set(event.target.value)}
        {...props}
      />
      {help && (
        <span id={`${id}-help`} className="set-help">
          {help}
        </span>
      )}
    </div>
  );

  const formActions = (submitLabel: string) => (
    <>
      {error && (
        <p role="alert" className="set-error">
          {error}
        </p>
      )}
      <div className="set-actions">
        <Button type="submit" disabled={!ready}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          Cancel
        </Button>
      </div>
    </>
  );

  return (
    <>
      <div className="set-list">
        <div>
          <div className="set-row">
            <span className="set-name">Email</span>
            <div className="set-control">
              <span className="set-value" title={email}>
                {email}
              </span>
              {changeButton('email')}
            </div>
          </div>
          {open === 'email' && (
            <form className="set-form" aria-label="Change email" onSubmit={(event) => void submit(event)}>
              {field(
                'prf-next-email',
                'New email',
                { type: 'email', autoComplete: 'email', autoFocus: true },
                nextEmail,
                setNextEmail,
              )}
              {field(
                'prf-email-password',
                'Current password',
                { type: 'password', autoComplete: 'current-password' },
                currentPassword,
                setCurrentPassword,
                'We send a link to the new address to confirm it.',
              )}
              {formActions('Send link')}
            </form>
          )}
        </div>
        <div className="set-row">
          <span className="set-name">Signed in with</span>
          <div className="set-control">
            <span className="set-value" title={providerLabel(current)}>
              {providerLabel(current)}
            </span>
          </div>
        </div>
        {canChangeCredentials && (
          <div>
            <div className="set-row">
              <span className="set-name">Password</span>
              <div className="set-control">{changeButton('password')}</div>
            </div>
            {open === 'password' && (
              <form className="set-form" aria-label="Change password" onSubmit={(event) => void submit(event)}>
                {field(
                  'prf-current-password',
                  'Current password',
                  { type: 'password', autoComplete: 'current-password', autoFocus: true },
                  currentPassword,
                  setCurrentPassword,
                )}
                {field(
                  'prf-next-password',
                  'New password',
                  { type: 'password', autoComplete: 'new-password' },
                  nextPassword,
                  setNextPassword,
                  'At least 6 characters.',
                )}
                {formActions('Save password')}
              </form>
            )}
          </div>
        )}
      </div>

      {!canChangeCredentials && (
        <p className="set-intro">You sign in with Google, so there is no password to manage here.</p>
      )}
      {message && (
        <p role="status" className="set-ok">
          {message}
        </p>
      )}
    </>
  );
}

function radioKeys(event: KeyboardEvent<HTMLElement>, axis: 'x' | 'y') {
  const [back, forward] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const step = event.key === forward ? 1 : event.key === back ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const next = radios[(radios.indexOf(event.target as HTMLElement) + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}

function Segmented<T extends string | boolean>({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onSelect: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="seg set-seg" onKeyDown={(event) => radioKeys(event, 'x')}>
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            data-state={active ? 'active' : 'inactive'}
            className="seg__item"
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const fontOptions: { value: SettingsRow['font']; label: string; family: string }[] = [
  { value: 'default', label: 'System default', family: 'var(--c-font)' },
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
    <>
      <div className="set-list">
        <div className="set-row">
          <span className="set-name">Theme</span>
          <Segmented
            label="Theme"
            options={themeOptions}
            value={settings.theme}
            onSelect={(theme) => void onChange({ theme })}
          />
        </div>
        <div className="set-row set-row--width">
          <div className="set-label">
            <span className="set-name">Page width</span>
            <span className="set-help">
              {settings.fullWidth ? 'Every program fills the window.' : 'Every program sits in a reading column.'}
            </span>
          </div>
          <Segmented
            label="Page width"
            options={widthOptions}
            value={settings.fullWidth}
            onSelect={(fullWidth) => void onChange({ fullWidth })}
          />
        </div>
      </div>

      <span className="set-heading">Font</span>
      <div role="radiogroup" aria-label="Font" className="set-list" onKeyDown={(event) => radioKeys(event, 'y')}>
        {fontOptions.map((option) => {
          const active = settings.font === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              className="set-row set-choice"
              onClick={() => void onChange({ font: option.value })}
            >
              <span className="set-name" style={{ fontFamily: option.family }}>
                {option.label}
              </span>
              {active && <Check size={16} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </>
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
    <>
      <p className="set-intro">Choose what shows in the menu, the dashboard and the split picker.</p>
      <ul className="set-list">
        {programs.filter((program) => !program.archived).map((program) => (
          <li key={program.slug}>
            <label className="set-row set-app">
              <span className="set-mark" aria-hidden="true">
                {program.mark}
              </span>
              <span className="set-name">{program.name}</span>
              <Checkbox checked={!hidden.has(program.slug)} onCheckedChange={() => toggle(program.slug)} />
            </label>
          </li>
        ))}
      </ul>
    </>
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

  const errorLine = (key: string) =>
    errors[key] && (
      <p role="alert" className="set-error">
        {errors[key]}
      </p>
    );

  const rateRow = (
    key: 'proctor' | 'ta',
    label: string,
    form: RateForm,
    set: (next: RateForm) => void,
  ) => (
    <div>
      <div className="set-row set-row--stack">
        <Label htmlFor={`prf-ledger-${key}`} className="set-name">
          {label}
        </Label>
        <div className="set-control">
          <Input
            id={`prf-ledger-${key}`}
            type="number"
            min={0}
            step="any"
            className="set-amount"
            disabled={form.none}
            value={form.amount}
            onChange={(event) => set({ ...form, amount: event.target.value })}
          />
          <select
            aria-label={`${label} basis`}
            className="set-select"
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
      </div>
      {errorLine(key)}
    </div>
  );

  return (
    <form
      noValidate
      aria-label="Ledger"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="set-intro">
        Hours come from proctor sessions and Teaching events. Rates turn them into a pay estimate on the Desk.
      </p>
      <div className="set-list">
        <div>
          <div className="set-row">
            <Label htmlFor="prf-ledger-minutes" className="set-name">
              Proctor session length
            </Label>
            <div className="set-control">
              <Input
                id="prf-ledger-minutes"
                type="number"
                min={PROCTOR_MINUTES_MIN}
                max={PROCTOR_MINUTES_MAX}
                className="set-short"
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
              />
              <span className="set-help">min</span>
            </div>
          </div>
          {errorLine('minutes')}
        </div>
        <div>
          <div className="set-row">
            <Label htmlFor="prf-ledger-currency" className="set-name">
              Currency
            </Label>
            <div className="set-control">
              <Input
                id="prf-ledger-currency"
                maxLength={3}
                className="set-short set-code"
                value={currency}
                onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              />
            </div>
          </div>
          {errorLine('currency')}
        </div>
        {rateRow('proctor', 'Proctor rate', proctor, setProctor)}
        {rateRow('ta', 'TA rate', ta, setTa)}
      </div>
      <div className="set-actions">
        <Button type="submit">Save</Button>
        <span role="status" className="set-ok">{saved ? 'Saved.' : ''}</span>
        {failed && <span role="alert" className="set-error">That did not save. Try again.</span>}
      </div>
    </form>
  );
}
