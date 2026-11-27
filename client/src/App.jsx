import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { clearDataCache, getProfile } from './dataCache';
import LandingPage from './LandingPage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import DashboardPage from './pages/DashboardPage';
import AccountPage from './pages/AccountPage';
import ClothesPage from './pages/ClothesPage';
import OutfitsPage from './pages/OutfitsPage';
import GeneratorPage from './pages/GeneratorPage';
import LegalPage from './pages/LegalPage';
import CookieSettingsPage from './pages/CookieSettingsPage';

import Navbar from './components/Navbar';
import PageTitle from './components/PageTitle';
import './App.css';

const WardrobeShell = () => {
  const [sessionVerified, setSessionVerified] = useState(null);
  useEffect(() => {
    let active = true;
    getProfile().then(() => { if (active) setSessionVerified(true); })
      .catch(() => { if (active) setSessionVerified(false); });
    const endSession = () => {
      clearDataCache();
      setSessionVerified(false);
    };
    window.addEventListener('malabis:unauthenticated', endSession);
    window.addEventListener('malabis:auth-changed', endSession);
    return () => {
      active = false;
      window.removeEventListener('malabis:unauthenticated', endSession);
      window.removeEventListener('malabis:auth-changed', endSession);
    };
  }, []);
  if (sessionVerified === false) return <Navigate to="/login" replace />;
  return (
  <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navbar />
    <main className="app-main" id="main-content" tabIndex={-1} aria-busy={sessionVerified === null}>
      {sessionVerified ? <Outlet /> : <p role="status">Checking your session…</p>}
    </main>
  </div>
  );
};

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PageTitle />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/terms" element={<LegalPage type="terms" />} />
        <Route path="/privacy" element={<LegalPage type="privacy" />} />
        <Route path="/cookies" element={<LegalPage type="cookies" />} />
        <Route path="/cookie-policy" element={<Navigate to="/cookies" replace />} />
        <Route path="/cookie-settings" element={<CookieSettingsPage />} />
        <Route element={<WardrobeShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/clothes" element={<ClothesPage />} />
          <Route path="/outfits" element={<OutfitsPage />} />
          <Route path="/generator" element={<GeneratorPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App; 
