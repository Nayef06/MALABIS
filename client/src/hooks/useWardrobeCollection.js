import { useEffect, useState, useSyncExternalStore } from 'react';
import { useOutletContext } from 'react-router-dom';
import { cachedCollection, getInventory, getOutfits, subscribeToCache } from '../dataCache';

const empty = [];

// All mounted tabs read the same immutable array. A warm tab never commits a
// skeleton, including when an edit came from another tab.
export function useWardrobeCollection(key, active = true) {
  const profile = useOutletContext();
  const data = useSyncExternalStore(subscribeToCache, () => cachedCollection(profile, key));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active || data !== null) return;
    let current = true;
    setFailed(false);
    const read = key === 'inventory' ? getInventory : getOutfits;
    read(profile).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [active, data, key, profile]);

  return { data: data ?? empty, loading: data === null && !failed, failed: data === null && failed };
}
