import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Modal, Toast } from '../components/UI';
import { AccountSkeleton } from '../components/LoadingSkeletons';
import { apiFetch, logoutSession } from '../api';
import { clearDataCache, getProfile, updateProfile } from '../dataCache';
import packageJson from '../../package.json';
import './AccountPage.css';

export default function AccountPage() {
  const [user, setUser] = useState({ username: '', displayName: '' });
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const navigate = useNavigate();

  useEffect(() => {
    getProfile().then((data) => { setUser(data); setName(data.displayName || ''); })
      .catch(() => setToast({ show: true, type: 'error', message: 'Could not load account details. Try refreshing the page.' }))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!toast.show) return undefined;
    const id = setTimeout(() => setToast((current) => ({ ...current, show: false })), 2200);
    return () => clearTimeout(id);
  }, [toast.show]);

  const save = async (kind) => {
    const body = kind === 'name' ? { displayName: name.trim() } : { password, currentPassword };
    if (kind === 'name' && body.displayName.length < 3) return setToast({ show: true, type: 'error', message: 'Your display name needs at least 3 characters.' });
    if (kind === 'password' && password.length < 8) return setToast({ show: true, type: 'error', message: 'Your password needs at least 8 characters.' });
    if (kind === 'password' && !currentPassword) return setToast({ show: true, type: 'error', message: 'Enter your current password.' });
    setSaving(true);
    try {
      const response = await apiFetch('/api/auth/update-profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Could not save changes. Try again.');
      }
      if (kind === 'name') setUser(updateProfile({ displayName: name.trim() }));
      else { setPassword(''); setCurrentPassword(''); }
      setEditing(null);
      setToast({ show: true, type: 'success', message: kind === 'name' ? 'Display name updated.' : 'Password changed.' });
    } catch (error) { setToast({ show: true, type: 'error', message: error.message || 'Could not save changes. Try again.' }); }
    finally { setSaving(false); }
  };

  const logout = async () => {
    setLoggingOut(true);
    clearDataCache();
    try {
      await logoutSession();
      clearDataCache({ broadcast: true });
      navigate('/login', { replace: true });
    } catch {
      setToast({ show: true, type: 'error', message: 'Logout did not complete. Check your connection and try again.' });
    } finally { setLoggingOut(false); }
  };

  const deleteAccount = async () => {
    if (deleteText !== 'DELETE' || !deletePassword) return;
    setDeleting(true); setDeleteError('');
    try {
      const response = await apiFetch('/api/auth/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: deletePassword }) });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Could not delete your account. Try again.');
      }
      setDeletePassword('');
      clearDataCache({ broadcast: true });
      navigate('/', { replace: true });
    } catch (error) { setDeleteError(error.message || 'Could not delete your account. Try again.'); setDeleting(false); }
  };

  return <div className="page account-page">
    <Toast {...toast} />
    <Modal open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} eyebrow="Confirm deletion" title="Delete your account?" className="confirm-sheet delete-account-sheet">
      <div className="confirm-sheet__body">
        <p>This permanently deletes your profile, clothes, saved outfits, and images tracked as uploaded by your account. This cannot be undone. <Link to="/privacy#retention">Read the deletion details</Link>.</p>
        <label className="field" htmlFor="delete-confirmation"><span className="field-label">Type DELETE to confirm</span><input id="delete-confirmation" className="input" value={deleteText} onChange={(event) => setDeleteText(event.target.value)} autoComplete="off" /></label>
        <label className="field" htmlFor="delete-password"><span className="field-label">Current password</span><input id="delete-password" className="input" type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} autoComplete="current-password" disabled={deleting} /></label>
        {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
        <div className="button-row"><button className="button button--quiet" type="button" onClick={() => { setDeleteOpen(false); setDeletePassword(''); }} disabled={deleting}>Cancel</button><button className="button button--danger" type="button" onClick={deleteAccount} disabled={deleteText !== 'DELETE' || !deletePassword || deleting}>{deleting ? 'Deleting…' : 'Delete account'}</button></div>
      </div>
    </Modal>
    <header className="page-heading account-heading"><div><p className="eyebrow">Settings</p><h1>Account</h1></div><p className="page-heading__copy">Changing your display name won't change the username you use to sign in.</p></header>
    {loading ? <AccountSkeleton/> : <div className="account-layout"><aside className="account-portrait"><div className="account-portrait__initial">{(user.displayName || user.username || 'M').slice(0, 1).toUpperCase()}</div><span className="account-portrait__tape" /><h2>{user.displayName || 'Your name'}</h2><p>@{user.username || 'username'}</p><small>Profile</small></aside>
      <section className="settings-list"><header><span>Personal details</span><p>Update your name or password.</p></header>
        <div className="setting-row"><div className="setting-row__label"><Icon name="user" /><span><b>Display name</b><small>The name shown in Malabis</small></span></div>{editing === 'name' ? <div className="setting-row__edit"><input className="input" value={name} onChange={(event) => setName(event.target.value)} aria-label="Display name" autoFocus /><button className="icon-button" onClick={() => save('name')} disabled={saving} aria-label="Save display name"><Icon name="check" /></button><button className="icon-button" onClick={() => { setEditing(null); setName(user.displayName || ''); }} aria-label="Cancel"><Icon name="close" /></button></div> : <div className="setting-row__value"><span>{user.displayName || '—'}</span><button className="text-link" onClick={() => setEditing('name')}><Icon name="edit" size={15} /> Edit</button></div>}</div>
        <div className="setting-row"><div className="setting-row__label"><Icon name="lock" /><span><b>Password</b><small>8 characters minimum</small></span></div>{editing === 'password' ? <div className="setting-row__edit setting-row__edit--password"><input className="input" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} aria-label="Current password" placeholder="Current password" autoComplete="current-password" autoFocus /><input className="input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} aria-label="New password" placeholder="New password" autoComplete="new-password" /><button className="icon-button" onClick={() => save('password')} disabled={saving} aria-label="Save password"><Icon name="check" /></button><button className="icon-button" onClick={() => { setEditing(null); setPassword(''); setCurrentPassword(''); }} aria-label="Cancel"><Icon name="close" /></button></div> : <div className="setting-row__value"><span>••••••••••••</span><button className="text-link" onClick={() => setEditing('password')}><Icon name="edit" size={15} /> Change</button></div>}</div>
        <div className="setting-row"><div className="setting-row__label"><Icon name="cookie" /><span><b>Cookie preferences</b><small>Optional choices are saved only in this browser</small></span></div><div className="setting-row__value"><span>Necessary cookies are always on</span><Link className="text-link" to="/cookie-settings">Manage</Link></div></div>
        <div className="setting-row setting-row--danger"><div className="setting-row__label"><Icon name="trash" /><span><b>Delete account</b><small>Permanently remove your clothes, outfits, uploaded images, and profile</small></span></div><div className="setting-row__value"><span>This cannot be undone</span><button className="text-link text-link--danger" onClick={() => { setDeleteText(''); setDeletePassword(''); setDeleteError(''); setDeleteOpen(true); }}>Delete</button></div></div>
        <footer className="settings-footer"><div><span>Malabis v{import.meta.env.VITE_BUILD_SHA || packageJson.version}</span><small><Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/cookies">Cookies</Link></small></div><button className="button button--quiet" onClick={logout} disabled={loggingOut}><Icon name="logout" size={17} />{loggingOut ? 'Logging out…' : 'Log out'}</button></footer>
      </section>
    </div>}
  </div>;
}
