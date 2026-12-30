import { previewUrl } from '../starterClothing.mjs';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useWardrobeCollection } from '../hooks/useWardrobeCollection';
import OutfitCanvas, { placeItems } from '../components/OutfitCanvas';
import OutfitCreator, { EmptyCloset } from '../components/OutfitCreator';
import CardMenu from '../components/CardMenu';
import { Icon } from '../components/Icons';
import { ConfirmDialog, EmptyState, Modal, Toast } from '../components/UI';
import { BuilderSkeleton } from '../components/LoadingSkeletons';
import { OutfitsSkeleton } from '../components/CollectionSkeletons';
import { apiFetch } from '../api';
import { exportOutfit } from '../exportOutfit';
import { addOutfit, removeOutfit, updateOutfit } from '../dataCache';
import { useAnimatedReorder } from '../hooks/useAnimatedReorder';
import './OutfitsPage.css';

const TYPES = [ ['all','All'],['shirt','Tops'],['pants','Bottoms'],['jacket','Outerwear'],['shoes','Shoes'],['hat','Hats'],['accessory','Accessories'] ];
const MAX_PIECES = 20;

function Builder({ onClose, onSaved }) {
  const { data: inventory, loading, failed } = useWardrobeCollection('inventory');
  const [filter, setFilter] = useState('all');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const builderRef = useRef(null);
  const searchButton = useRef(null);
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    // On mobile the keyboard can cover the bottom of the layout viewport.
    const viewport = window.visualViewport;
    if (!viewport || !builderRef.current) return;
    const sheet = builderRef.current.closest('.builder-sheet');
    const resize = () => {
      if (viewport.scale !== 1) return;
      sheet.style.setProperty('--visible-height', `${viewport.height}px`);
      sheet.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, []);
  const search = query.trim().toLowerCase();
  const visible = selectedOnly ? items : inventory.filter(item =>
    (filter === 'all' || item.type === filter) && `${item.name} ${item.color} ${item.type}`.toLowerCase().includes(search));
  const selectedIds = useMemo(() => new Set(items.map((item) => item._id)), [items]);
  const togglePiece = (item) => {
    setError('');
    if (selectedOnly && items.length === 1) setSelectedOnly(false);
    setItems(selectedIds.has(item._id) ? items.filter(piece => piece._id !== item._id) : [...items, item]);
  };
  const closeSearch = () => {
    setQuery('');
    setSearching(false);
    requestAnimationFrame(() => searchButton.current?.focus());
  };
  const save = async () => {
    if (!items.length || saving) return;
    setSaving(true); setError('');
    try {
      const response = await apiFetch('/api/outfits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || 'Untitled outfit', clothingItems: items.map((item) => item._id) }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      onSaved(addOutfit(data.outfit)); onClose();
    } catch {
      setError('Could not save this outfit. Try again.');
    } finally {
      setSaving(false);
    }
  };
  return <Modal open onClose={() => { if (!saving) onClose(); }} closeDisabled={saving} eyebrow="My outfits" title="Create an outfit" className="builder-sheet">
    {!loading && !inventory.length ? <EmptyCloset failed={failed}/> : <div className="builder" ref={builderRef}>
      <aside className="builder-closet" aria-busy={loading}>
        <div className="builder-closet__heading">
          {searching ? <>
            <input className="input" type="search" aria-label="Search closet" placeholder="Search by name or color" autoFocus
              value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeSearch(); } }}/>
            <button type="button" aria-label="Close search" onClick={closeSearch}><Icon name="close"/></button>
          </> : <>
            <button type="button" aria-pressed={!selectedOnly} onClick={() => setSelectedOnly(false)}>Your closet</button>
            <button type="button" aria-pressed={selectedOnly} onClick={() => setSelectedOnly(true)} disabled={!items.length}>Selected ({items.length})</button>
            <button type="button" ref={searchButton} aria-label="Search closet" onClick={() => { setSelectedOnly(false); setSearching(true); }}><Icon name="search"/></button>
          </>}
        </div>
        <p className="builder-closet__copy">Select an item to add it. Select it again to remove it.</p>
        <div className="builder-filters" role="group" aria-label="Clothing categories" hidden={selectedOnly}>
          {TYPES.map(([id,label]) => <button type="button" key={id} className={filter === id ? 'is-active' : ''} aria-pressed={filter === id}
            onClick={event => { setFilter(id); event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>{label}</button>)}
        </div>
        <div className="builder-garments" key={selectedOnly ? 'selected' : filter + search}>
          {loading && <BuilderSkeleton/>}
          {!loading && !visible.length && <p className="builder-message" role="status">{search ? 'No matching items.' : 'No items in this category.'}</p>}
          {visible.map(item => {
            const selected = selectedIds.has(item._id);
            return <button className={`builder-garment ${selected ? 'is-selected' : ''}`} type="button" key={item._id}
              onClick={() => togglePiece(item)} aria-pressed={selected} disabled={saving || (!selected && items.length >= MAX_PIECES)}
              aria-label={`${selected ? 'Remove' : 'Add'} ${item.name} ${selected ? 'from' : 'to'} outfit`}>
              <img src={previewUrl(item.imageLink)} decoding="async" loading="lazy" alt="" draggable="false"/>
              <span>{item.name}</span>
              <span className="builder-garment__check"><Icon name={selectedOnly ? 'close' : selected ? 'check' : 'plus'} size={15}/></span>
            </button>;
          })}
        </div>
      </aside>
      <section className="builder-table">
        <OutfitCreator items={items} name={name} onNameChange={setName} onSave={save} saving={saving} expandable
          error={error || (items.length >= MAX_PIECES ? '20 item limit reached. Remove an item to add another.' : '')}
          emptyCopy={loading ? 'Loading your closet…' : 'Pick a piece to start your outfit.'} placeholder="Outfit name"/>
      </section>
    </div>}
  </Modal>;
}

function Look({ outfit,index,onFavorite,onDelete,onRename }) {
  const pieces=useMemo(()=>placeItems(outfit.clothingItems||[]),[outfit.clothingItems]);
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState('');
  const [editingName,setEditingName]=useState(false);
  const [nameDraft,setNameDraft]=useState('');
  const [savingName,setSavingName]=useState(false);
  const [nameError,setNameError]=useState('');
  const editButtonRef=useRef(null);
  const nameInputRef=useRef(null);
  const nameErrorId=useId();
  useEffect(()=>{
    if(editingName){nameInputRef.current?.focus();nameInputRef.current?.select()}
  },[editingName]);
  const download=async()=>{
    if(exporting)return;
    setExporting(true);setExportError('');
    try{await exportOutfit(pieces,outfit.name||'Untitled outfit')}
    catch(error){setExportError(error.message||'Could not export this outfit. Try again.')}
    finally{setExporting(false)}
  };
  const closeNameEditor=()=>{
    setEditingName(false);setNameError('');
    requestAnimationFrame(()=>editButtonRef.current?.focus());
  };
  const saveName=async(event)=>{
    event.preventDefault();
    const name=nameDraft.trim();
    if(!name||savingName)return;
    if(name===outfit.name){closeNameEditor();return}
    setSavingName(true);setNameError('');
    try{await onRename(outfit,name);closeNameEditor()}
    catch{setNameError('Could not save the name. Try again.')}
    finally{setSavingName(false)}
  };
  return <article className="look" data-reorder-id={outfit._id}>
    <header className="look__header">
      <span className="look__badge"><Icon name="hanger" size={22}/>Outfit</span>
      <div className="look__actions">
        <button type="button" className={`look__favorite ${outfit.isFavorited?'is-loved':''}`} onClick={()=>onFavorite(outfit)} aria-label={outfit.isFavorited?'Remove from favorites':'Add to favorites'} aria-pressed={!!outfit.isFavorited}><Icon name="heart" size={24}/></button>
        <CardMenu label="Outfit actions" noun="outfit" isFavorited={outfit.isFavorited} onDelete={()=>onDelete(outfit._id)}/>
      </div>
    </header>
    <OutfitCanvas pieces={pieces}/>
    <div className="look__details">
      <div className="look__caption">
        <div className="look__title">
          <span>Outfit {String(index+1).padStart(2,'0')}</span>
          {editingName?<form className="look__name-editor" onSubmit={saveName} aria-busy={savingName} onKeyDown={(event)=>{if(event.key==='Escape'){event.preventDefault();if(!savingName)closeNameEditor()}}}>
            <input ref={nameInputRef} className="look__name-input" value={nameDraft} onChange={(event)=>{setNameDraft(event.target.value);setNameError('')}} aria-label="Outfit name" aria-invalid={!!nameError} aria-describedby={nameError?nameErrorId:undefined} maxLength={100} required disabled={savingName}/>
            <button type="submit" className="look__name-button" aria-label="Save outfit name" title="Save name" disabled={savingName||!nameDraft.trim()}><Icon name="check" size={17}/></button>
            <button type="button" className="look__name-button" onClick={closeNameEditor} aria-label="Cancel editing outfit name" title="Cancel" disabled={savingName}><Icon name="close" size={17}/></button>
          </form>:<div className="look__name-row">
            <h2>{outfit.name||'Untitled outfit'}</h2>
            <button type="button" ref={editButtonRef} className="look__name-button look__name-edit" onClick={()=>{setNameDraft(outfit.name||'');setEditingName(true)}} aria-label="Edit outfit name" title="Edit name"><Icon name="pencil" size={16}/></button>
          </div>}
          {nameError&&<p id={nameErrorId} className="look__name-error form-error" role="alert">{nameError}</p>}
        </div>
      </div>
      {/* Future outfit tags belong below the caption in this flexible details area. */}
    </div>
    <button type="button" className="look__export" onClick={download} disabled={exporting||!pieces.length} aria-busy={exporting}><Icon name="image" size={19}/>{exporting?'Exporting…':'Export as image'}</button>
    {exportError&&<p className="look__export-error form-error" role="alert">{exportError}</p>}
  </article>;
}

export default function OutfitsPage({ active }){
  const { data: outfits, loading, failed } = useWardrobeCollection('outfits', active);
  const { containerRef: gridRef, capture: captureReorder } = useAnimatedReorder();
  const [builder,setBuilder]=useState(false);const [confirmId,setConfirmId]=useState(null);const [filter,setFilter]=useState('all');const [toast,setToast]=useState({show:false,message:'',type:'success'});
  useEffect(() => {
    if (!active) { setBuilder(false); setConfirmId(null); }
    else if (failed) setToast({ show: true, type: 'error', message: 'Could not load your outfits. Try again.' });
  }, [active, failed]);
  useEffect(()=>{if(!toast.show)return;const id=setTimeout(()=>setToast((t)=>({...t,show:false})),2200);return()=>clearTimeout(id)},[toast.show]);
  const visible=useMemo(()=>outfits.filter((outfit)=>filter==='all'||outfit.isFavorited).sort((a,b)=>Number(!!b.isFavorited)-Number(!!a.isFavorited)),[outfits,filter]);
  const favorite = async outfit => {
    captureReorder(outfit._id);
    const isFavorited = !outfit.isFavorited;
    updateOutfit(outfit._id, { isFavorited });
    try {
      const response = await apiFetch(`/api/outfits/${outfit._id}/favorite`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isFavorited }),
      });
      if (!response.ok) throw new Error();
    } catch {
      captureReorder(outfit._id);
      updateOutfit(outfit._id, { isFavorited: !isFavorited });
      setToast({ show: true, type: 'error', message: 'Could not update favorites. Try again.' });
    }
  };
  const remove = async () => {
    const id = confirmId;
    setConfirmId(null);
    try {
      const response = await apiFetch(`/api/outfits/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error();
      removeOutfit(id);
      setToast({ show: true, type: 'success', message: 'Outfit removed.' });
    } catch {
      setToast({ show: true, type: 'error', message: 'Could not remove this outfit. Try again.' });
    }
  };
  const saved=()=>setToast({show:true,type:'success',message:'Outfit saved.'});
  const rename=async(outfit,name)=>{
    const response=await apiFetch(`/api/outfits/${outfit._id}/name`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
    if(!response.ok)throw new Error();
    const data=await response.json();
    updateOutfit(outfit._id,{name:data.outfit.name});
  };
  return <div className="page lookbook-page"><Toast {...toast}/><header className="page-heading lookbook-heading"><div><p className="eyebrow">Saved for later</p><h1>My outfits</h1></div><p className="page-heading__copy">Export a look as an image to keep it on your phone or share it.</p><button className="button button--rose" onClick={()=>setBuilder(true)}><Icon name="plus" size={18}/> Create an outfit</button></header>
    <div className="lookbook-tabs"><button className={filter==='all'?'is-active':''} onClick={()=>setFilter('all')}>All outfits</button><button className={filter==='favorites'?'is-active':''} onClick={()=>setFilter('favorites')}><Icon name="heart" size={15}/> Favorites</button><span>{visible.length} {visible.length===1?'outfit':'outfits'}</span></div>
    {loading?<OutfitsSkeleton/>:visible.length?<div className="lookbook-grid" ref={gridRef}><button className="new-page" onClick={()=>setBuilder(true)}><span><Icon name="plus" size={27}/></span><strong>Create an outfit</strong><small>Select items from your closet</small></button>{visible.map((outfit,index)=><Look key={outfit._id||index} outfit={outfit} index={index} onFavorite={favorite} onDelete={setConfirmId} onRename={rename}/>)}</div>:<EmptyState title={filter==='favorites'?'No favorite outfits yet':'No saved outfits yet'} copy={filter==='favorites'?'Select the heart on an outfit to add it to favorites.':'Select items from your closet to create your first outfit.'} action={filter==='favorites'?()=>setFilter('all'):()=>setBuilder(true)} actionLabel={filter==='favorites'?'View all outfits':'Create an outfit'}/>}
    {builder && <Builder onClose={() => setBuilder(false)} onSaved={saved}/>}
    <ConfirmDialog open={!!confirmId} onClose={()=>setConfirmId(null)} onConfirm={remove} noun="outfit"/></div>
}
