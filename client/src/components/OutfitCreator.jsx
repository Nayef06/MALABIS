import React, { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import OutfitCanvas, { placeItems } from './OutfitCanvas';
import { Icon } from './Icons';
import { OutfitCanvasSkeleton } from './LoadingSkeletons';
import './OutfitCreator.css';

export function EmptyCloset({ failed }) {
  return <div className="empty-state creator-empty">
    <h2>{failed ? 'Could not load your closet' : 'Your closet is empty'}</h2>
    <p>{failed ? 'Open your closet to try again.' : 'Add clothes to start creating outfits.'}</p>
    <Link to="/clothes" className="text-link">Go to closet <Icon name="arrow" size={16}/></Link>
  </div>;
}

export default function OutfitCreator({
  items,
  name,
  onNameChange,
  onSave,
  saving = false,
  busy = false,
  error = '',
  expandable = false,
  emptyCopy = 'Select items from your closet to create an outfit.',
  placeholder = 'Outfit name',
  children,
}) {
  const nameId = useId();
  const [expanded, setExpanded] = useState(false);
  const pieces = useMemo(() => placeItems(items), [items]);

  return <section className={`outfit-creator ${busy ? 'is-busy' : ''}`} aria-label="Outfit preview" aria-busy={busy}>
    <div className={`creator-preview ${expanded ? 'is-expanded' : ''}`}>
      <header className="outfit-creator__header">
        <span className="outfit-creator__badge"><Icon name="hanger" size={22}/>Outfit</span>
        <span className="outfit-creator__count" aria-live="polite">{busy ? 'Generating…' : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}</span>
      </header>
      {busy ? <OutfitCanvasSkeleton/> : <OutfitCanvas pieces={pieces} emptyCopy={emptyCopy}/>}
      {expandable && items.length > 0 && <button className="creator-preview__zoom" type="button"
        aria-label={expanded ? 'Show closet' : 'Expand outfit preview'} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Icon name={expanded ? 'minus' : 'expand'} size={18}/>
        {expanded && 'Show closet'}
      </button>}
    </div>
    {children}
    <footer className="outfit-creator__footer">
      <div className="field">
        <label htmlFor={nameId}>Outfit name</label>
        <input id={nameId} className="input" maxLength={24} value={name} onChange={(event) => onNameChange(event.target.value)} placeholder={placeholder} disabled={saving} enterKeyHint="done"
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}/>
      </div>
      <button type="button" className="button button--rose" onClick={onSave} disabled={!items.length || saving || busy}><Icon name="save" size={17}/>{saving ? 'Saving…' : 'Save outfit'}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </footer>
  </section>;
}
