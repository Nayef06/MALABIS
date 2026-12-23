import { previewUrl } from '../starterClothing.mjs';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icons';
import './ExclusionPicker.css';

const categories = [
  ['shirt', 'Tops'], ['pants', 'Bottoms'], ['jacket', 'Outerwear'],
  ['shoes', 'Shoes'], ['hat', 'Hats'], ['accessory', 'Accessories'],
];

function ItemPhoto({ item }) {
  return item.imageLink
    ? <img src={previewUrl(item.imageLink)} decoding="async" alt="" loading="lazy" draggable="false"/>
    : <Icon name={item.type} size={38}/>;
}

export default function ExclusionPicker({ inventory, excluded, excludedCount, initialView, onChange, onClear, onClose, saveFailed }) {
  const dialog = useRef(null);
  const searchInput = useRef(null);
  const allFilter = useRef(null);
  const excludedFilter = useRef(null);
  const dialogId = useId();
  const [onlyExcluded, setOnlyExcluded] = useState(initialView === 'excluded');
  const [query, setQuery] = useState('');
  useEffect(() => {
    dialog.current.showModal();
  }, []);

  const search = query.trim().toLowerCase();
  const groups = categories.map(([type, label]) => ({
    type, label,
    items: inventory.filter((item) => item.type === type
      && (!onlyExcluded || excluded.has(item._id))
      && `${item.name} ${item.color} ${label} ${type}`.toLowerCase().includes(search)),
  })).filter((group) => group.items.length);
  const includeItem = (event, id) => {
    const choices = Array.from(dialog.current.querySelectorAll('.exclusion-row'));
    const index = choices.indexOf(event.currentTarget);
    (choices[index + 1] || choices[index - 1] || excludedFilter.current).focus();
    onChange(id, false);
  };
  const resetEmptyView = () => {
    if (search) {
      setQuery('');
      searchInput.current.focus();
    } else {
      setOnlyExcluded(false);
      allFilter.current.focus();
    }
  };

  return createPortal(
    <dialog ref={dialog} id={dialogId} className="exclusions-sheet" aria-labelledby={`${dialogId}-title`}
      onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="exclusions-sheet__inner">
        <header className="exclusions-sheet__header">
          <div>
            <h2 id={`${dialogId}-title`}>{onlyExcluded ? 'Excluded items' : 'Exclude items'}</h2>
            <p>{onlyExcluded ? <>Select <strong>Include</strong> to allow an item in future outfits.</> : 'Check pieces to skip when generating outfits.'}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Close exclusions" onClick={() => dialog.current.close()}><Icon name="close" size={18}/></button>
        </header>
        <div className="exclusions-toolbar">
          <div className="exclusions-filters" role="group" aria-label="Filter items">
            <button type="button" ref={allFilter} aria-pressed={!onlyExcluded} onClick={() => setOnlyExcluded(false)}>All items <span>{inventory.length}</span></button>
            <button type="button" ref={excludedFilter} aria-pressed={onlyExcluded} onClick={() => setOnlyExcluded(true)}>Excluded <span>{excludedCount}</span></button>
          </div>
          <label className="exclusions-search"><Icon name="search" size={16}/>
            <input type="search" ref={searchInput} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search closet" placeholder="Search closet"/>
          </label>
        </div>
        <div className="exclusions-results" key={onlyExcluded ? 'excluded' : 'all'}>
          {onlyExcluded && !search && excludedCount > 1 && <button type="button" className="exclusions-clear"
            onClick={() => { excludedFilter.current.focus(); onClear(); }}>Clear all exclusions</button>}
          {groups.length ? groups.map(({ type, label, items }) => <fieldset key={type}>
            <legend><Icon name={type} size={17}/>{label}</legend>
            <div className={onlyExcluded ? 'exclusions-list' : 'exclusions-grid'}>{items.map((item) => onlyExcluded ?
              <button type="button" className="exclusion-row" key={item._id} onClick={(event) => includeItem(event, item._id)}
                aria-label={`Include ${item.name} in future outfits`}>
                <ItemPhoto item={item}/>
                <span>{item.name}</span>
                <span className="exclusion-row__action"><Icon name="plus" size={15}/>Include</span>
              </button> :
              <label className="exclusion-card" key={item._id}>
                <input type="checkbox" checked={excluded.has(item._id)} onChange={(event) => onChange(item._id, event.target.checked)} aria-label={`Exclude ${item.name}`}/>
                <span className="exclusion-card__photo">
                  <ItemPhoto item={item}/>
                  <span className="exclusion-card__check"><Icon name="check" size={13}/></span>
                </span>
                <span className="exclusion-card__name">{item.name}</span>
              </label>
            )}</div>
          </fieldset>) : <div className="exclusions-empty">
            <Icon name={search ? 'search' : 'hanger'} size={28}/>
            <h3>{search ? 'No matching items' : 'No excluded items'}</h3>
            <button type="button" className="text-link" onClick={resetEmptyView}>{search ? 'Clear search' : 'Browse all items'}<Icon name="arrow" size={15}/></button>
          </div>}
        </div>
        <footer className="exclusions-sheet__footer">
          <p role="status">{saveFailed ? 'Your browser could only keep these choices for this visit.' : 'These choices apply in this browser.'}</p>
          <button type="button" className="button button--rose" onClick={() => dialog.current.close()}>Done</button>
        </footer>
      </div>
    </dialog>, document.body);
}
