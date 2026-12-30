import { lazy, memo, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { BrowserRouter as Router, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { cachedProfile, getInventory, getOutfits, getProfile, subscribeToCache } from './dataCache';
import LandingPage from './LandingPage';
import Navbar from './components/Navbar';
import PageTitle from './components/PageTitle';
import './App.css';
import { PublicSkeleton } from './components/PublicSkeletons';
import { AccountSkeleton, DashboardSkeleton } from './components/ProfileSkeletons';
import { CollectionSkeleton } from './components/CollectionSkeletons';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const SignupPage = lazy(() => import('./pages/SignupPage'));
const LegalPage = lazy(() => import('./pages/LegalPage'));
const CookieSettingsPage = lazy(() => import('./pages/CookieSettingsPage'));

// Each destination gets its own boundary so a transition can show its
// placeholder immediately, even when the previous page has already rendered.
const publicRoutes = Object.entries({
  '/login': <LoginPage />,
  '/signup': <SignupPage />,
  '/terms': <LegalPage type="terms" />,
  '/privacy': <LegalPage type="privacy" />,
  '/cookies': <LegalPage type="cookies" />,
  '/cookie-settings': <CookieSettingsPage />,
}).map(([path, page]) => (
  <Route key={path} path={path} element={
    <Suspense key={path} fallback={<PublicSkeleton path={path} />}>{page}</Suspense>
  } />
));

const wardrobePages = {
  '/dashboard': () => import('./pages/DashboardPage'),
  '/account': () => import('./pages/AccountPage'),
  '/clothes': () => import('./pages/ClothesPage'),
  '/outfits': () => import('./pages/OutfitsPage'),
  '/generator': () => import('./pages/GeneratorPage'),
};
const pages = Object.entries(wardrobePages).map(([path, load]) => ({ path, Page: memo(lazy(load)) }));
const tabs = ['/clothes', '/generator', '/outfits'];

function WardrobeSkeleton({ path }) {
  if (path === '/account') return <AccountSkeleton />;
  if (path === '/dashboard') return <DashboardSkeleton />;
  return <CollectionSkeleton path={path} />;
}

function prepareTab(path) {
  const profile = cachedProfile();
  if (!profile) return;
  // Start a first visit on hover or focus. The page shares any pending read.
  wardrobePages[path]().catch(() => {});
  const read = path === '/outfits' ? getOutfits : getInventory;
  read(profile).catch(() => {});
}

function WardrobePages({ route }) {
  const [visited, setVisited] = useState([]);
  useEffect(() => {
    if (tabs.includes(route)) {
      setVisited(current => current.includes(route) ? current : [...current, route]);
    }
  }, [route]);

  // Keep drafts, filters and horizontal scroll positions. Account forms
  // unmount on exit so passwords never linger in an inactive panel.
  return pages.map(({ path, Page }) => {
    const active = route === path;
    if (!active && !visited.includes(path)) return null;
    return (
      <div key={path} hidden={!active} className="wardrobe-tab">
        <Suspense fallback={<WardrobeSkeleton path={path} />}>
          <Page active={active} />
        </Suspense>
      </div>
    );
  });
}

const wardrobeRoutes = pages.map(({ path }) => (
  <Route key={path} path={path} element={<WardrobePages route={path} />} />
));

const WardrobeShell = () => {
  const { pathname } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const [entry] = useState(path);
  const [verified, setVerified] = useState(null);
  // The prerendered homepage never contains an authenticated profile.
  const profile = useSyncExternalStore(subscribeToCache, cachedProfile, () => null);

  useEffect(() => {
    let active = true;
    wardrobePages[entry]?.().catch(() => {});
    const collection = entry === '/outfits' ? 'outfits'
      : ['/', '/clothes', '/generator'].includes(entry) ? 'inventory' : undefined;
    const endSession = () => {
      active = false;
      setVerified(false);
    };
    getProfile(collection).then(() => { if (active) setVerified(true); })
      .catch(() => { if (active) endSession(); });
    window.addEventListener('malabis:unauthenticated', endSession);
    window.addEventListener('malabis:auth-changed', endSession);
    return () => {
      active = false;
      window.removeEventListener('malabis:unauthenticated', endSession);
      window.removeEventListener('malabis:auth-changed', endSession);
    };
  }, [entry]);

  useEffect(() => {
    if (!verified) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') getProfile().catch(() => setVerified(false));
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [verified]);

  const session = verified && profile;
  if (pathname === '/') return session ? <Navigate to="/clothes" replace /> : <Outlet />;
  if (verified === false || (verified && !profile)) return <Navigate to="/login" replace />;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar onPrepare={prepareTab} />
      <main className="app-main" id="main-content" tabIndex={-1} aria-busy={!session}>
        {session ? <Outlet key={session._id} context={session} /> : <WardrobeSkeleton path={path} />}
      </main>
    </div>
  );
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PageTitle />
      <Routes>
        {publicRoutes}
        <Route path="/cookie-policy" element={<Navigate to="/cookies" replace />} />
        <Route element={<WardrobeShell />}>
          {/* Match the boundary around the prerendered home page. */}
          <Route path="/" element={<Suspense><LandingPage /></Suspense>} />
          {wardrobeRoutes}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
