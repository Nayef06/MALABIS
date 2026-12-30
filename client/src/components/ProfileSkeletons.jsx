import { Skeleton } from './LoadingSkeletons';
import '../pages/AccountPage.css';
import './ProfileSkeletons.css';

export function DashboardSkeleton() {
  return (
    <div className="page welcome-page profile-skeleton" role="status" aria-label="Loading dashboard">
      <section className="welcome-note" aria-hidden="true">
        <p className="eyebrow"><Skeleton /></p>
        <h1><Skeleton /></h1>
        <p className="profile-skeleton__intro"><Skeleton /><Skeleton /></p>
        <div className="button-row"><Skeleton /><Skeleton /></div>
        <span className="welcome-note__tape" />
      </section>
    </div>
  );
}

export function AccountSkeleton() {
  return (
    <div className="page account-page profile-skeleton" role="status" aria-label="Loading account">
      <header className="page-heading account-heading" aria-hidden="true">
        <div>
          <p className="eyebrow"><Skeleton /></p>
          <h1><Skeleton /></h1>
        </div>
        <p className="page-heading__copy"><Skeleton /><Skeleton /></p>
      </header>
      <div className="account-layout" aria-hidden="true">
        <aside className="account-portrait">
          <div className="account-portrait__initial"><Skeleton /></div>
          <span className="account-portrait__tape" />
          <h2><Skeleton /></h2>
          <p><Skeleton /></p>
          <small><Skeleton /></small>
        </aside>
        <section className="settings-list">
          <header><span><Skeleton /></span><p><Skeleton /></p></header>
          {['name', 'password', 'cookies', 'delete'].map(setting => (
            <div key={setting} className={setting === 'delete' ? 'setting-row setting-row--danger' : 'setting-row'}>
              <div className="setting-row__label">
                <Skeleton className="profile-skeleton__icon" />
                <span>
                  <b><Skeleton /></b>
                  <small><Skeleton />{setting === 'delete' && <Skeleton />}</small>
                </span>
              </div>
              <div className="setting-row__value"><Skeleton /><Skeleton /></div>
            </div>
          ))}
          <footer className="settings-footer">
            <div><Skeleton /><small><Skeleton /></small></div>
            <Skeleton />
          </footer>
        </section>
      </div>
    </div>
  );
}
