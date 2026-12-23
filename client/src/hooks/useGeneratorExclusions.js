import { useEffect, useState } from 'react';

function readExclusions(key) {
  const value = JSON.parse(localStorage.getItem(key));
  return new Set(Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
}

export function useGeneratorExclusions(accountId, inventory) {
  const key = `malabis:generator-exclusions:v1:${accountId}`;
  const [excluded, setExcluded] = useState(() => {
    try { return readExclusions(key); } catch { return new Set(); }
  });
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const sync = (event) => {
      if (event.key !== key && event.key !== null) return;
      try {
        setExcluded(readExclusions(key));
        setSaveFailed(false);
      } catch { /* Keep this tab's choices if storage is unavailable. */ }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function setItemExcluded(id, checked) {
    let current = excluded;
    if (!saveFailed) {
      try { current = readExclusions(key); } catch { /* Use the in-memory list. */ }
    }
    const next = new Set(inventory.filter((item) => current.has(item._id)).map((item) => item._id));
    if (checked) next.add(id);
    else next.delete(id);
    saveExclusions(next);
  }

  function saveExclusions(next) {
    setExcluded(next);
    try {
      if (next.size) localStorage.setItem(key, JSON.stringify([...next]));
      else localStorage.removeItem(key);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  return { excluded, setItemExcluded, clearExclusions: () => saveExclusions(new Set()), saveFailed };
}
