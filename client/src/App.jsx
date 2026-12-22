import { lazy, memo, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { BrowserRouter as Router, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { cachedProfile, getInventory, getOutfits, getProfile, subscribeToCache } from './dataCache';
import LandingPage from './LandingPage';
import Navbar from './components/Navbar';
import PageTitle from './components/PageTitle';
import './App.css';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const SignupPage = lazy(() => import('./pages/SignupPage'));
const LegalPage = lazy(() => import('./pages/LegalPage'));
const CookieSettingsPage = lazy(() => import('./pages/CookieSettingsPage'));
const wardrobePages = {
  '/dashboard': () => import('./pages/DashboardPage'),
  '/account': () => import('./pages/AccountPage'),
  '/clothes': () => import('./pages/ClothesPage'),
  '/outfits': () => import('./pages/OutfitsPage'),
  '/generator': () => import('./pages/GeneratorPage'),
};
const pages = Object.entries(wardrobePages).map(([path, load]) => ({ path, Page: memo(lazy(load)) }));
const tabs = ['/clothes', '/generator', '/outfits'];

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
        <Page active={active} />
      </div>
    );
  });
}

const wardrobeRoutes = pages.map(({ path }) => (
  <Route key={path} path={path} element={<WardrobePages route={path} />} />
));

const WardrobeShell = () => {
  const { pathname } = useLocation();
  const [entry] = useState(() => pathname.toLowerCase().replace(/\/+$/, '') || '/');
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
        {session && <Outlet key={session._id} context={session} />}
      </main>
    </div>
  );
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PageTitle />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/terms" element={<LegalPage type="terms" />} />
          <Route path="/privacy" element={<LegalPage type="privacy" />} />
          <Route path="/cookies" element={<LegalPage type="cookies" />} />
          <Route path="/cookie-policy" element={<Navigate to="/cookies" replace />} />
          <Route path="/cookie-settings" element={<CookieSettingsPage />} />
          <Route element={<WardrobeShell />}>
            <Route path="/" element={<LandingPage />} />
            {wardrobeRoutes}
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
