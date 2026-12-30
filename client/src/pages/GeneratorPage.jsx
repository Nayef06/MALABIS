import { previewUrl } from '../starterClothing.mjs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import OutfitCreator, { EmptyCloset } from '../components/OutfitCreator';
import ExclusionPicker from '../components/ExclusionPicker';
import { Icon } from '../components/Icons';
import { Toast } from '../components/UI';
import { GeneratorSkeleton } from '../components/CollectionSkeletons';
import { apiFetch } from '../api';
import { addOutfit } from '../dataCache';
import { useWardrobeCollection } from '../hooks/useWardrobeCollection';
import { useGeneratorExclusions } from '../hooks/useGeneratorExclusions';
import './GeneratorPage.css';

const TYPE_OPTIONS = [
  { id: 'shirt', label: 'Top', note: 'T-shirts, shirts & sweaters' },
  { id: 'pants', label: 'Bottom', note: 'pants, shorts & skirts' },
  { id: 'jacket', label: 'Outerwear', note: 'jackets, coats & hoodies' },
  { id: 'shoes', label: 'Shoes', note: 'sneakers, boots & other shoes' },
  { id: 'hat', label: 'Hat', note: 'caps, beanies & other hats' },
];

export default function GeneratorPage({ active }) {
  const profile = useOutletContext();
  const { data: inventory, loading, failed } = useWardrobeCollection('inventory', active);
  const { excluded, setItemExcluded, clearExclusions, saveFailed } = useGeneratorExclusions(profile._id, inventory);
  const [exclusionView, setExclusionView] = useState(null);
  const [selectedTypes, setSelectedTypes] = useState(['shirt', 'pants', 'shoes']);
  const [requestedAccessories, setAccessoryCount] = useState(0);
  const [generatedItems, setItems] = useState([]);
  const [locked, setLocked] = useState([]);
  const [lastExcluded, setLastExcluded] = useState(null);
  const undoButton = useRef(null);
  const [name, setName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingOptions, setEditingOptions] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  useEffect(() => {
    if (!toast.show) return;
    const id = setTimeout(() => setToast((current) => ({ ...current, show: false })), 2300);
    return () => clearTimeout(id);
  }, [toast.show]);
  useEffect(() => {
    if (lastExcluded) undoButton.current?.focus({ preventScroll: true });
  }, [lastExcluded]);
  useEffect(() => {
    if (!active) setExclusionView(null);
  }, [active]);

  const items = useMemo(() => {
    const byId = new Map(inventory.map(item => [item._id, item]));
    return generatedItems.map(item => byId.get(item._id)).filter(item => item && !excluded.has(item._id));
  }, [generatedItems, inventory, excluded]);
  const { counts, excludedItems } = useMemo(() => {
    const counts = {};
    const excludedItems = [];
    for (const item of inventory) {
      counts[item.type] ??= 0;
      if (excluded.has(item._id)) excludedItems.push(item._id);
      else counts[item.type] += 1;
    }
    return { counts, excludedItems };
  }, [inventory, excluded]);
  const excludedCount = excludedItems.length;
  const maxAccessories = Math.min(5, counts.accessory || 0);
  const accessoryCount = Math.min(requestedAccessories, maxAccessories);
  const availableTypes = selectedTypes.filter((type) => counts[type]);
  const canGenerate = !loading && !generating && !saving && (availableTypes.length > 0 || accessoryCount > 0);
  const toggleType = (id) => {
    if (!counts[id]) return;
    setSelectedTypes((current) => current.includes(id) ? current.filter((type) => type !== id) : [...current, id]);
  };
  const generate = async () => {
    if (!canGenerate) return;
    setGenerating(true);
    try {
      const response = await apiFetch('/api/generator/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedTypes: availableTypes, lockedItems: locked, excludedItems, accessoryCount }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!data.success) throw new Error();
      setLastExcluded(null);
      setEditingOptions(false);
      setItems(data.outfit);
      setLocked((current) => current.filter((id) => data.outfit.some((item) => item._id === id)));
    } catch {
      setToast({ show: true, type: 'error', message: 'Could not generate an outfit. Try again.' });
    } finally {
      setGenerating(false);
    }
  };
  const toggleLock = (id) => setLocked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const removePiece = (id) => {
    setItems((current) => current.filter((item) => item._id !== id));
    setLocked((current) => current.filter((item) => item !== id));
  };
  const excludePiece = (id, checked) => {
    setItemExcluded(id, checked);
    if (checked) removePiece(id);
    if (lastExcluded?.item._id === id) setLastExcluded(null);
  };
  const excludeFromPreview = (item) => {
    excludePiece(item._id, true);
    setLastExcluded({ item, outfit: generatedItems, wasLocked: locked.includes(item._id) });
  };
  const undoExclusion = () => {
    const { item, outfit, wasLocked } = lastExcluded;
    setItemExcluded(item._id, false);
    setItems((current) => outfit.filter((piece) => piece._id === item._id || current.includes(piece)));
    if (wasLocked) setLocked((current) => [...current, item._id]);
    setLastExcluded(null);
    requestAnimationFrame(() => document.getElementById(`exclude-${item._id}`)?.focus());
  };
  const save = async () => {
    if (!items.length || saving || generating) return;
    setSaving(true);
    try {
      const response = await apiFetch('/api/outfits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || 'Untitled outfit', clothingItems: items.map((item) => item._id) }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      addOutfit(data.outfit);
      setToast({ show: true, type: 'success', message: 'Outfit saved.' });
    } catch {
      setToast({ show: true, type: 'error', message: 'Could not save this outfit. Try again.' });
    } finally {
      setSaving(false);
    }
  };

  const heading = <header className="page-heading create-heading">
    <div><p className="eyebrow">Automatic selection</p><h1>Create an outfit</h1></div>
    <p className="page-heading__copy">Save a look to My outfits to wear it again or export it as an image.</p>
    {items.length > 0 && !editingOptions && <button type="button" className="button button--quiet create-excluded"
      aria-haspopup="dialog" disabled={generating || saving} onClick={() => setExclusionView('excluded')}>
      <Icon name="exclude" size={17}/>Excluded <span>{excludedCount}</span>
    </button>}
  </header>;
  if (loading || !inventory.length) return <div className="page create-page">
    {heading}
    {loading ? <GeneratorSkeleton/> : <EmptyCloset failed={failed}/>}
  </div>;

  return <div className="page create-page">
    <Toast {...toast}/>
    {heading}
    {active && exclusionView && <ExclusionPicker inventory={inventory} excluded={excluded} excludedCount={excludedCount}
      initialView={exclusionView} onChange={excludePiece} saveFailed={saveFailed} onClose={() => setExclusionView(null)}
      onClear={() => { clearExclusions(); setLastExcluded(null); }}/>}
    <div className={`create-layout ${items.length ? 'has-outfit' : ''} ${editingOptions ? 'is-editing' : ''}`}>
      <aside className="recipe-panel">
        <div className="recipe-options" id="recipe-options">
          <header><p className="eyebrow">Options</p><h2><span>Choose </span>clothing types</h2><p>One piece is picked from each selected type. Add accessories below.</p></header>
          <div className="type-list">{TYPE_OPTIONS.map((type) => {
            const count = counts[type.id] || 0;
            const checked = count > 0 && selectedTypes.includes(type.id);
            return <label key={type.id} className={`${checked ? 'is-checked' : ''} ${!count ? 'is-disabled' : ''}`}>
              <input type="checkbox" checked={checked} disabled={!count || generating || saving} onChange={() => toggleType(type.id)}/>
              <span className="type-list__check"><Icon name={checked ? 'check' : 'plus'} size={15}/></span>
              <span className="type-list__copy"><b>{type.label}</b><small>{count ? <><span>{type.note} · </span>{count} available</> : counts[type.id] === 0 ? 'All items excluded' : 'No items yet'}</small></span>
              <Icon name={type.id} size={20}/>
            </label>;
          })}</div>
          <div className={`accessory-step ${!maxAccessories ? 'is-disabled' : ''}`}>
            <div><Icon name="accessory" size={19}/><span><b>Accessories</b><small>{maxAccessories ? `${accessoryCount} in this outfit` : counts.accessory === 0 ? 'All accessories excluded' : 'No accessories yet'}</small></span></div>
            <div>
              <button type="button" onClick={() => setAccessoryCount(accessoryCount - 1)} disabled={!accessoryCount || generating || saving} aria-label="Fewer accessories"><Icon name="minus" size={15}/></button>
              <b aria-live="polite">{accessoryCount}</b>
              <button type="button" onClick={() => setAccessoryCount(accessoryCount + 1)} disabled={accessoryCount >= maxAccessories || generating || saving} aria-label="More accessories"><Icon name="plus" size={15}/></button>
            </div>
          </div>
          <button type="button" className="exclusions-trigger" aria-haspopup="dialog" disabled={generating || saving}
            onClick={() => setExclusionView(excludedCount ? 'excluded' : 'all')}>
            <span className="exclusions-trigger__icon"><Icon name="exclude" size={20}/></span>
            <span className="exclusions-trigger__copy">
              <b>{excludedCount ? 'Excluded items' : 'Exclude items'}</b>
              <small>{excludedCount ? `${excludedCount} of ${inventory.length} excluded` : 'Choose pieces to skip'}</small>
            </span>
            <Icon name="chevronRight" size={17}/>
          </button>
          {saveFailed && <p role="status" className="form-error">Your exclusions apply to this visit. Your browser could not save the change.</p>}
        </div>
        <div className="recipe-actions">
          {items.length > 0 && <button type="button" className="button button--quiet recipe-edit" aria-expanded={editingOptions} aria-controls="recipe-options"
            disabled={generating || saving} onClick={() => setEditingOptions(!editingOptions)}>
            <Icon name={editingOptions ? 'layers' : 'sliders'} size={18}/>{editingOptions ? 'Items' : 'Options'}
          </button>}
          <button type="button" className="button button--rose button--wide shuffle-button" onClick={generate} disabled={!canGenerate}><Icon name="sparkle" size={18}/>{generating ? 'Generating…' : items.length ? 'Try another outfit' : 'Generate outfit'}</button>
        </div>
        <p className="recipe-tip"><Icon name="lock" size={15}/>Lock an item to keep it in the next generated outfit.</p>
      </aside>
      <OutfitCreator items={items} name={name} onNameChange={setName} onSave={save} saving={saving} busy={generating}
        emptyCopy="We’ll pick one piece from each selected type." placeholder="Outfit name">
        {items.length > 0 && <ul className="piece-ribbon" aria-label="Items in this outfit">{items.map((item) => {
          const isLocked = locked.includes(item._id);
          return <li className={isLocked ? 'is-locked' : ''} key={item._id}>
            <img src={previewUrl(item.imageLink)} decoding="async" loading="lazy" alt="" draggable="false"/>
            <span className="piece-ribbon__name">{item.name}</span>
            <button type="button" onClick={() => toggleLock(item._id)} title={isLocked ? 'Unlock item' : 'Keep in the next outfit'} aria-label={`${isLocked ? 'Unlock' : 'Lock'} ${item.name}`} aria-pressed={isLocked} disabled={generating || saving}><Icon name={isLocked ? 'lock' : 'unlock'} size={16}/></button>
            <button type="button" className="piece-ribbon__exclude" id={`exclude-${item._id}`} onClick={() => excludeFromPreview(item)} title="Exclude from generated outfits" aria-label={`Exclude ${item.name} from generated outfits`} disabled={generating || saving}><Icon name="exclude" size={15}/>Exclude</button>
            <button type="button" onClick={() => removePiece(item._id)} title="Remove from this outfit" aria-label={`Remove ${item.name}`} disabled={generating || saving}><Icon name="close" size={16}/></button>
          </li>;
        })}</ul>}
        {lastExcluded && excluded.has(lastExcluded.item._id) && <div className="exclusion-notice">
          <span role="status">{lastExcluded.item.name} excluded.</span>
          <button type="button" ref={undoButton} onClick={undoExclusion} disabled={generating || saving} aria-label={`Undo exclusion of ${lastExcluded.item.name}`}>Undo</button>
        </div>}
      </OutfitCreator>
    </div>
  </div>;
}
