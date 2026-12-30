import { Skeleton, SkeletonText } from './LoadingSkeletons';
import { pageTitles } from './PageTitle';
import '../pages/Auth.css';
import '../pages/LegalPage.css';
import './PublicSkeletons.css';

function Line({ width = '100%' }) {
  return <span className="skeleton public-line" style={{ width }} />;
}

function AuthSkeleton({ signup, title }) {
  return (
    <div className="auth-page" aria-hidden="true">
      <div className="auth-page__brand"><Skeleton className="public-brand" /></div>
      <div className="auth-room">
        <div className="auth-mirror" />
        <div className="auth-chair"><i /><b /></div>
        <div className="auth-dress"><span /><i /></div>
        <div className="auth-rug" />
      </div>
      <div className="auth-paper">
        <div className="auth-paper__pin" />
        <p className="eyebrow"><Line width="6em" /></p>
        <h1><SkeletonText>{title}</SkeletonText></h1>
        <p className="auth-paper__note"><SkeletonText em={signup ? 23 : 22} /></p>
        <div className="auth-fields">
          {Array.from({ length: signup ? 3 : 2 }, (_, index) => (
            <div className="field" key={index}>
              <span className="field-label"><Line width="6em" /></span>
              <Skeleton className="public-input" />
              {signup && index === 2 && <small><Line width="10em" /></small>}
            </div>
          ))}
          <Skeleton className="public-submit" />
          {signup && <p className="auth-consent"><SkeletonText em={51} /></p>}
          <p className="auth-switch"><Line width="15em" /></p>
        </div>
      </div>
    </div>
  );
}

function CookieChoices() {
  return (
    <div className="cookie-paper">
      {[[8, 35], [4, 47], [6, 55]].map(([heading, copy], index) => (
        <div className="cookie-choice" key={heading}>
          <div>
            <h2><SkeletonText em={heading} /></h2>
            <p><SkeletonText em={copy} /></p>
          </div>
          <Skeleton className={index === 0 ? 'public-required' : 'public-toggle'} />
        </div>
      ))}
      <div className="cookie-actions">
        <Skeleton className="public-submit" />
        <Skeleton className="public-submit" />
      </div>
      <div className="cookie-saved" />
    </div>
  );
}

function PolicySkeleton({ summary }) {
  return (
    <>
      <div className="legal-overview">
        <div className="legal-overview__heading"><h2><Line width="8em" /></h2><Line width="15em" /></div>
        <div className="legal-overview__grid">
          {summary.map(([heading, copy], index) => (
            <div key={index}>
              <h3><SkeletonText em={heading} /></h3>
              <p><SkeletonText em={copy} /></p>
            </div>
          ))}
        </div>
      </div>
      <div className="legal-layout">
        <div className="legal-sidebar">
          <div className="legal-toc">
            <div className="legal-toc__heading"><h2><Line width="7em" /></h2></div>
            <div className="legal-toc__toggle"><Line width="7em" /></div>
            <nav>{Array.from({ length: 8 }, (_, index) => <Line key={index} width={index % 2 ? '70%' : '90%'} />)}</nav>
          </div>
        </div>
        <div className="legal-paper">
          <div className="legal-section">
            <div className="legal-section__number"><Line width="1.5em" /></div>
            <div>
              <h2><Line width="13em" /></h2>
              <div className="legal-section__body">
                <p><Line /><Line /><Line /><Line width="70%" /></p>
                <p><Line /><Line /><Line width="45%" /></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// Approximate heading and paragraph widths without loading the policy documents.
const legalLayouts = {
  '/terms': { intro: 24, summary: [[9, 32], [8, 35], [8, 35]] },
  '/privacy': { intro: 43, summary: [[7, 39], [11, 40], [8, 35]] },
  '/cookies': { intro: 50, summary: [[10, 35], [8, 46], [13, 40]] },
  '/cookie-settings': { intro: 40 },
};

function LegalSkeleton({ title, intro, summary }) {
  const settings = !summary;
  return (
    <div className="legal-shell" aria-hidden="true">
      <div className="legal-nav">
        <Skeleton className="public-brand" />
        <nav><Line width="3em" /><Line width="3.5em" /><Line width="4em" /><Line width="7em" /></nav>
      </div>
      <div className={settings ? 'legal-page cookie-page' : 'legal-page'}>
        <div className="legal-hero">
          <p className="eyebrow"><Line width="10em" /></p>
          <h1><SkeletonText>{title}</SkeletonText></h1>
          <p><SkeletonText em={intro} /></p>
          {settings
            ? <p className="cookie-policy-link"><SkeletonText em={31} /></p>
            : <div className="legal-meta"><Line width="13em" /><Line width="16em" /><Line width="9em" /></div>}
        </div>
        {settings ? <CookieChoices /> : <PolicySkeleton summary={summary} />}
      </div>
    </div>
  );
}

export function PublicSkeleton({ path }) {
  const title = pageTitles[path];
  const auth = path === '/login' || path === '/signup';
  if (!auth && !legalLayouts[path]) return null;
  return (
    <div className="public-skeleton" role="status" aria-label={`Loading ${title}`}>
      {auth
        ? <AuthSkeleton signup={path === '/signup'} title={title} />
        : <LegalSkeleton title={title} {...legalLayouts[path]} />}
    </div>
  );
}
