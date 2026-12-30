import React from 'react';
import './LoadingSkeletons.css';

export function Skeleton({ className = '' }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />;
}

export function SkeletonText({ em, children }) {
  // Known titles wrap at the actual word boundaries. For body copy, use
  // breakable em spaces so the bars reflow with the font and column width.
  return <span className="skeleton skeleton-text" aria-hidden="true">{children ?? '\u2003'.repeat(em)}</span>;
}

export function LandingSkeleton() {
  return <div className="landing landing-skeleton" role="status" aria-label="Loading home page">
    <div className="landing__nav"><Skeleton className="skeleton-brand"/><div className="skeleton-inline"><Skeleton className="skeleton-nav-link"/><Skeleton className="skeleton-nav-link"/></div><div className="skeleton-inline"><Skeleton className="skeleton-nav-link"/><Skeleton className="skeleton-button"/></div></div>
    <div className="landing__hero"><div className="skeleton-stack"><Skeleton className="skeleton-eyebrow"/><Skeleton className="skeleton-hero-line"/><Skeleton className="skeleton-hero-line"/><Skeleton className="skeleton-hero-line skeleton-hero-line--short"/><Skeleton className="skeleton-copy"/><Skeleton className="skeleton-copy skeleton-copy--short"/><div className="skeleton-inline"><Skeleton className="skeleton-button"/><Skeleton className="skeleton-nav-link"/></div></div><div className="skeleton-landing-preview"><Skeleton className="skeleton-preview-header"/><div className="skeleton-preview-body"><div className="skeleton-preview-rail">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="skeleton-preview-item"/>)}</div><Skeleton className="skeleton-preview-canvas"/></div><Skeleton className="skeleton-preview-footer"/></div></div>
  </div>;
}

export function OutfitCanvasSkeleton() {
  return <div className="skeleton-canvas-wrap" role="status" aria-label="Generating outfit"><Skeleton className="skeleton-canvas-piece skeleton-canvas-piece--top"/><Skeleton className="skeleton-canvas-piece skeleton-canvas-piece--bottom"/><Skeleton className="skeleton-canvas-piece skeleton-canvas-piece--shoes"/></div>;
}

export function BuilderSkeleton() {
  return <div className="builder-skeleton" role="status" aria-label="Loading clothes for outfit builder">{Array.from({ length: 9 }, (_, index) => <div className="builder-garment skeleton-builder-garment" key={index}><Skeleton className="skeleton-builder-image"/><Skeleton className="skeleton-builder-label"/></div>)}</div>;
}
