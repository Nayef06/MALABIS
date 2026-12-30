import { Skeleton, SkeletonText } from './LoadingSkeletons';
import { pageTitles } from './PageTitle';
import './CollectionSkeletons.css';

// The route fallback and the data request share one layout. Once the page
// bundle arrives, its actual heading and controls replace these placeholders.
export function CollectionSkeleton({ path }) {
  const generator = path === '/generator';
  const clothes = path === '/clothes';
  return (
    <div className={`page collection-loading collection-loading--${path.slice(1)}`}>
      <div className="page-heading collection-loading__heading" aria-hidden="true">
        <div>
          <p className="eyebrow"><SkeletonText em={generator ? 13 : 10} /></p>
          <h1><SkeletonText>{pageTitles[path]}</SkeletonText></h1>
        </div>
        <p className="page-heading__copy"><SkeletonText em={clothes ? 36 : 28} /></p>
        {!generator && <div className="collection-loading__actions">
          {clothes && <Skeleton />}
          <Skeleton />
        </div>}
      </div>
      {!generator && <div className="collection-loading__tabs" aria-hidden="true">
        <Skeleton /><Skeleton />
      </div>}
      {generator ? <GeneratorSkeleton /> : clothes ? <ClosetSkeleton /> : <OutfitsSkeleton />}
    </div>
  );
}

export function ClosetSkeleton() {
  return (
    <div className="skeleton-rails" role="status" aria-label="Loading clothes">
      {[0, 1].map(rail => (
        <div className="skeleton-rail" key={rail}>
          <div className="skeleton-rail__heading"><Skeleton /><Skeleton /></div>
          <div className="skeleton-rail__items">
            {[0, 1, 2, 3].map(item => (
              <div key={item} className="skeleton-garment">
                <Skeleton className="skeleton-garment__image" />
                <Skeleton className="skeleton-garment__name" />
                <Skeleton className="skeleton-garment__color" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function OutfitsSkeleton() {
  return (
    <div className="skeleton-lookbook" role="status" aria-label="Loading outfits">
      <div className="skeleton-lookbook__new"><Skeleton /><Skeleton /><Skeleton /></div>
      {[0, 1].map(look => (
        <div className="skeleton-look" key={look}>
          <div className="skeleton-look__header"><Skeleton /><Skeleton /></div>
          <Skeleton className="skeleton-look__canvas" />
          <div className="skeleton-look__caption"><Skeleton /><Skeleton /></div>
          <Skeleton className="skeleton-look__export" />
        </div>
      ))}
    </div>
  );
}

export function GeneratorSkeleton() {
  return (
    <div className="skeleton-generator" role="status" aria-label="Loading outfit generator">
      <div className="skeleton-generator__options">
        <div className="skeleton-generator__intro"><Skeleton /><Skeleton /><Skeleton /></div>
        {Array.from({ length: 6 }, (_, index) => (
          <div className="skeleton-generator__choice" key={index}><Skeleton /><Skeleton /></div>
        ))}
        <Skeleton className="skeleton-generator__exclusions" />
        <Skeleton className="skeleton-generator__action" />
        <Skeleton className="skeleton-generator__tip" />
      </div>
      <div className="skeleton-generator__preview">
        <div className="skeleton-look__header"><Skeleton /><Skeleton /></div>
        <Skeleton className="skeleton-look__canvas" />
        <div className="skeleton-generator__footer"><Skeleton /><Skeleton /><Skeleton /></div>
      </div>
    </div>
  );
}
