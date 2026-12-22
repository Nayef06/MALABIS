import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './Icons';
import './CardMenu.css';

export default function CardMenu({ label, noun, disabled, isFavorited, onRename, onDelete }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const dismiss = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const choose = (action) => {
    setOpen(false);
    buttonRef.current.focus();
    action();
  };

  return (
    <div className="card-menu" ref={menuRef}>
      <button type="button" className="card-menu__button" ref={buttonRef} disabled={disabled}
        onClick={() => setOpen(!open)} aria-label={label} aria-expanded={open} aria-controls={open ? menuId : undefined}>
        <Icon name="more" size={23}/>
      </button>
      {open && <div className="card-menu__panel" ref={panelRef} id={menuId}>
        {onRename && <button type="button" onClick={() => choose(onRename)}><Icon name="pencil" size={16}/>Rename</button>}
        <button type="button" className="card-menu__delete" disabled={isFavorited} onClick={() => choose(onDelete)}>
          <Icon name="trash" size={18}/>Delete {noun}
        </button>
        {isFavorited && <small>Unfavorite this {noun} to delete it.</small>}
      </div>}
    </div>
  );
}
