import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [verifiedPath, setVerifiedPath] = useState(null);
  useEffect(() => {
    let active = true;
    const verify = () => {
      setVerifiedPath(null);
      getProfile().then(() => { if (active) setVerifiedPath(pathname); })
        .catch(() => { if (active) navigate('/login', { replace: true }); });
    };
    const endSession = () => {
      clearDataCache();
      setVerifiedPath(null);
      navigate('/login', { replace: true });
    };
    verify();
    window.addEventListener('malabis:unauthenticated', endSession);
    window.addEventListener('malabis:auth-changed', endSession);
    return () => {
      active = false;
      window.removeEventListener('malabis:unauthenticated', endSession);
      window.removeEventListener('malabis:auth-changed', endSession);
    };
  }, [navigate, pathname]);
  if (verifiedPath !== pathname) return <main className="app-main" aria-busy="true"><p role="status">Checking your session…</p></main>;
  return (
  <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Navbar />
    <main className="app-main" id="main-content" tabIndex={-1}><Outlet /></main>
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
