import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './app/Shell';
import { SignIn } from './app/SignIn';
import { Landing } from './app/Landing';
import { SessionProvider, useSession } from './app/session';
import { programs } from './app/programs';
import { Button } from './components/ui/button';
import { ToastProvider } from './components/ui/toast';
import { Monogram } from './components/brand/Monogram';
import { watchRuntimeConfig } from './data/runtimeConfig';
import { startReminderScheduler } from './data/reminders';
import './styles/globals.css';
import './theme/tokens.css';
import { applyThemeConcept } from './concepts';

/**
 * The gate.
 *
 * Every program requires an account, and the router enforces it for typed URLs
 * as well as for clicks — otherwise a deep link would walk straight past the
 * sign-in page into an empty database.
 */
function Gate() {
  const { user, ready, startupError } = useSession();

  // Firebase resolves the current user asynchronously. Rendering the sign-in
  // page during that beat would flash it at somebody who is already signed in.
  if (!ready) {
    return (
      <div className="grid h-dvh place-items-center bg-black font-sans">
        <div className="flex flex-col items-center gap-4">
          <Monogram size={48} glow className="animate-pulse motion-reduce:animate-none" />
          <span className="text-[13px] text-muted-foreground">Checking your session…</span>
        </div>
      </div>
    );
  }

  if (startupError) {
    return (
      <div className="grid h-dvh place-items-center bg-black font-sans">
        <div className="flex flex-col items-center gap-4">
          <Monogram size={48} glow />
          <p role="alert" className="max-w-xs text-center text-[13px] text-muted-foreground">
            {startupError}
          </p>
          <Button type="button" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="*" element={<SignIn />} />
      </Routes>
    );
  }

  return (
    <Routes>
      {/* Real paths, not a hash router: `/calendar?split=ai` has to survive a
          refresh, which is the whole reason the split lives in the URL. */}
      <Route path="/signin" element={<Navigate to={`/${programs[0]!.slug}`} replace />} />
      <Route path="/:slug" element={<Shell />} />
      <Route path="*" element={<Navigate to={`/${programs[0]!.slug}`} replace />} />
    </Routes>
  );
}

applyThemeConcept('system');

const root = document.getElementById('root');
if (!root) throw new Error('no #root to mount into');

// Started here and deliberately not awaited. Rendering must not wait on
// Firestore — the sign-in gate is already an async beat and a second one would
// show a blank page to anyone whose network is slow or blocking it. Every API
// client resolves its base per call, so a value arriving a moment from now is
// picked up by the request that needs it.
//
// Watching rather than reading once: the first attempt runs before sign-in, and
// the deployed rules refuse an unauthenticated read of it.
watchRuntimeConfig();

// Foreground-only: fires while this tab is open, reading whichever account's
// database `openScope` currently points at. See data/reminders.ts.
startReminderScheduler();

// Production only: in dev a cached shell would hide every edit behind a reload.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <ToastProvider>
          <Gate />
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
