import { useState } from 'react';
import { NavLink, useLocation, useSearchParams } from 'react-router-dom';
import {
  Activity,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  Ellipsis,
  House,
  ListChecks,
  ListTodo,
  Music,
  QrCode,
  Settings,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import { cn } from 'cn';
import { AIMark } from '../components/brand/AIMark';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../components/ui/sheet';
import { visiblePrograms, type Program } from './programs';
import { useSession } from './session';
import { hasDashboardBackListener, requestDashboardBack } from './transition/bridge';

export const programIcons: Record<string, typeof House> = {
  dashboard: House,
  checklists: ClipboardCheck,
  calendar: CalendarDays,
  habits: Activity,
  tasks: Table2,
  audio: Music,
  qr: QrCode,
  todo: ListTodo,
  setup: SlidersHorizontal,
  daily: ListChecks,
  evaluations: ChartColumn,
};

export function ProgramIcon({ slug, size = 18 }: { slug: string; size?: number }) {
  if (slug === 'ai') return <AIMark size={size} />;
  const Icon = programIcons[slug] ?? House;
  return <Icon size={size} aria-hidden />;
}

const PREFERRED_TABS = ['dashboard', 'todo', 'calendar', 'habits'];

function tabPrograms(available: readonly Program[]): Program[] {
  const preferred = PREFERRED_TABS.flatMap((slug) => available.find((p) => p.slug === slug) ?? []);
  const fillers = available.filter((p) => !preferred.includes(p));
  return [...preferred, ...fillers].slice(0, PREFERRED_TABS.length);
}

const tabClass =
  'flex min-h-11 flex-col items-center justify-center gap-[3px] rounded-[4px] text-[10.5px] text-[var(--c-ink-3)] outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--c-accent)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--c-accent)]';

const rowClass =
  'flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-[15px] text-foreground outline-hidden hover:bg-[var(--c-panel-2)] focus-visible:ring-2 focus-visible:ring-[var(--c-accent)]';

export function MobileTabBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { admin, settings, user, syncNow, signOut } = useSession();
  const location = useLocation();
  const [params] = useSearchParams();
  const [moreOpen, setMoreOpen] = useState(false);

  const available = visiblePrograms(admin, settings.hiddenPrograms);
  const tabs = tabPrograms(available);
  const rest = available.filter((p) => !tabs.includes(p));
  const search = params.toString();

  const name = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Account';
  const email = user?.email ?? '';

  return (
    <>
      <nav
        aria-label="Programs"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--c-line)] bg-[var(--c-panel)] px-1.5 pt-1.5"
        style={{
          height: 'calc(56px + env(safe-area-inset-bottom))',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {tabs.map((program) => (
          <NavLink
            key={program.slug}
            to={{ pathname: `/${program.slug}`, search }}
            className={tabClass}
            onClick={(e) => {
              if (
                program.slug === 'dashboard' &&
                location.pathname === '/calendar' &&
                hasDashboardBackListener()
              ) {
                e.preventDefault();
                requestDashboardBack();
              }
            }}
          >
            <ProgramIcon slug={program.slug} size={22} />
            <span>{program.name}</span>
          </NavLink>
        ))}
        <button type="button" className={tabClass} onClick={() => setMoreOpen(true)}>
          <Ellipsis size={22} aria-hidden />
          <span>More</span>
        </button>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="gap-1 rounded-t-xl border-[var(--c-line)] bg-[var(--c-panel)] px-3 pt-2 text-foreground"
          style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}
        >
          <SheetTitle className="sr-only">More</SheetTitle>
          <SheetDescription className="sr-only">
            Other programs, settings and your account.
          </SheetDescription>
          <span
            aria-hidden
            className="mx-auto mb-1 h-1 w-9 rounded-[2px] bg-[var(--c-line-strong)]"
          />
          {rest.map((program) => (
            <NavLink
              key={program.slug}
              to={{ pathname: `/${program.slug}`, search }}
              className={cn(rowClass, 'aria-[current=page]:text-[var(--c-accent)]')}
              onClick={() => setMoreOpen(false)}
            >
              <ProgramIcon slug={program.slug} size={20} />
              <span>{program.name}</span>
            </NavLink>
          ))}
          <button
            type="button"
            className={rowClass}
            onClick={() => {
              setMoreOpen(false);
              onOpenSettings();
            }}
          >
            <Settings size={20} aria-hidden />
            <span>Settings</span>
          </button>
          <div className="mt-1 border-t border-[var(--c-line)] pt-2">
            <div className="flex min-h-12 flex-col justify-center px-3">
              <span className="truncate text-[14px] font-medium">{name}</span>
              {email && <span className="truncate text-[12px] text-muted-foreground">{email}</span>}
            </div>
            <button
              type="button"
              className={rowClass}
              onClick={() => {
                setMoreOpen(false);
                void syncNow();
              }}
            >
              <span>Sync now</span>
            </button>
            <button
              type="button"
              className={rowClass}
              onClick={() => {
                setMoreOpen(false);
                void signOut();
              }}
            >
              <span>Sign out</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
