import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { clearDataCache, getProfile } from './dataCache';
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
const wardrobeRoutes = Object.entries(wardrobePages).map(([path, load]) => {
  const Page = lazy(load);
  return <Route key={path} path={path} element={<Page />} />;
});

const WardrobeShell = () => {
  const { pathname } = useLocation();
  // A signed-in visit to / continues to /clothes with the same verified result.
  const route = pathname.toLowerCase().replace(/\/+$/, '') || '/clothes';
  const [verified, setVerified] = useState(null);
  const session = verified?.route === route ? verified.profile : null;
  useEffect(() => {
    // Fetch the route chunk in parallel with authentication on direct visits.
    wardrobePages[pathname]?.().catch(() => {});
  }, [pathname]);

  useEffect(() => {
    let active = true;
    setVerified(null);
    const collection = route === '/outfits' ? 'outfits'
      : ['/clothes', '/generator'].includes(route) ? 'inventory' : undefined;
    getProfile(collection).then((profile) => { if (active) setVerified({ route, profile }); })
      .catch(() => { if (active) setVerified({ route, profile: false }); });
    const endSession = () => {
      active = false;
      clearDataCache();
      setVerified({ route, profile: false });
    };
    window.addEventListener('malabis:unauthenticated', endSession);
    window.addEventListener('malabis:auth-changed', endSession);
    return () => {
      active = false;
      window.removeEventListener('malabis:unauthenticated', endSession);
      window.removeEventListener('malabis:auth-changed', endSession);
    };
  }, [route]);
  if (pathname === '/') return session ? <Navigate to="/clothes" replace /> : <Outlet />;
  if (session === false) return <Navigate to="/login" replace />;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar />
      <main className="app-main" id="main-content" tabIndex={-1} aria-busy={session === null}>
        {session ? <Outlet key={session._id} context={session} /> : <p role="status">Checking your session…</p>}
      </main>
    </div>
  );
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PageTitle />
      <Suspense fallback={<p role="status">Loading…</p>}>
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
