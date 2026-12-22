import { apiFetch } from './api';

const AUTH_CHANGE_KEY = 'malabis:auth-change';
// Discard private records persisted by older versions. Private data now stays
// in memory and is only reused after the server confirms the account identity.
try { sessionStorage.removeItem('malabis:data-cache:v1'); } catch {}

const cache = {
  ownerId: null,
  inventory: null,
  outfits: null,
  profile: null,
};

const pending = {};
let generation = 0;
const listeners = new Set();

export function subscribeToCache(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) listener();
}

export function cachedProfile() {
  return cache.profile;
}

export function cachedCollection(profile, key) {
  if (!profile || profile !== cache.profile) return null;
  return cache[key];
}

async function loadOnce(key, endpoint, responseKey, verifiedProfile) {
  // Standalone reads verify independently of the signed-in wardrobe shell.
  if (verifiedProfile && verifiedProfile !== cache.profile) throw new Error('Session changed. Please try again.');
  if (!verifiedProfile) await getProfile();
  if (Array.isArray(cache[key])) return cache[key];
  if (pending[key]) return pending[key];

  const startedAt = generation;
  const request = apiFetch(endpoint)
    .then(async response => {
      if (!response.ok) throw new Error(`Failed to load ${key}`);
      const data = await response.json();
      if (startedAt !== generation) throw new Error('Session changed. Please try again.');
      cache[key] = data[responseKey] || [];
      notify();
      return cache[key];
    })
    .finally(() => {
      if (pending[key] === request) delete pending[key];
    });
  pending[key] = request;
  return request;
}

function update(key, updater) {
  if (!Array.isArray(cache[key])) return null;
  cache[key] = updater(cache[key]);
  notify();
  return cache[key];
}

export function getInventory(verifiedProfile) {
  return loadOnce('inventory', '/api/clothing/inventory', 'items', verifiedProfile);
}

export function setInventory(items) {
  cache.inventory = items;
  notify();
  return cache.inventory;
}

export function addInventoryItem(item) {
  return update('inventory', items => [...items, item]);
}

export function updateInventoryItem(itemId, changes) {
  const syncOutfits = () => update('outfits', outfits => outfits.map(outfit => ({
    ...outfit,
    clothingItems: (outfit.clothingItems || []).map(item => (
      item?._id === itemId ? { ...item, ...changes } : item
    )),
  })));
  // A read started before the edit can still return the previous item name.
  if (pending.outfits) {
    const startedAt = generation;
    pending.outfits.then(() => {
      if (startedAt === generation) syncOutfits();
    }, () => {});
  } else {
    syncOutfits();
  }
  return update('inventory', items => items.map(item => (
    item._id === itemId ? { ...item, ...changes } : item
  )));
}

export function removeInventoryItems(removedIds) {
  update('outfits', outfits => outfits.map(outfit => {
    const pieces = outfit.clothingItems || [];
    const clothingItems = pieces.filter(item => !removedIds.has(item?._id ?? item));
    return clothingItems.length === pieces.length ? outfit : { ...outfit, clothingItems };
  }));
  return update('inventory', items => items.filter(item => !removedIds.has(item._id)));
}

export function getOutfits(verifiedProfile) {
  return loadOnce('outfits', '/api/outfits', 'outfits', verifiedProfile);
}

function safeProfile(profile = {}) {
  return {
    _id: profile._id || '',
    username: profile.username || '',
    displayName: profile.displayName || '',
  };
}

export function getProfile(collection) {
  if (pending.profile) return pending.profile;

  const startedAt = generation;
  const include = (collection === 'inventory' || collection === 'outfits') && !cache[collection];
  const request = apiFetch(include ? `/api/auth/status?include=${collection}` : '/api/auth/status')
    .then(async response => {
      // A collection failure must not look like an expired login. The page
      // can retry the regular data endpoint after verifying the session.
      if (include && response.status >= 500 && startedAt === generation) {
        response = await apiFetch('/api/auth/status');
      }
      if (!response.ok) throw new Error('Failed to load profile');
      const data = await response.json();
      const profile = safeProfile(data);
      if (!profile._id || startedAt !== generation) throw new Error('Session changed. Please sign in again.');
      if (cache.ownerId && cache.ownerId !== profile._id) clearDataCache();
      if (include && Array.isArray(data[collection])) cache[collection] = data[collection];
      cache.ownerId = profile._id;
      cache.profile = profile;
      notify();
      return cache.profile;
    })
    .catch(error => {
      if (startedAt === generation) clearDataCache();
      throw error;
    })
    .finally(() => {
      if (pending.profile === request) delete pending.profile;
    });
  pending.profile = request;
  return request;
}

export function updateProfile(changes) {
  cache.profile = safeProfile({ ...(cache.profile || {}), ...changes });
  notify();
  return cache.profile;
}

export function addOutfit(outfit) {
  const inventoryById = new Map((cache.inventory || []).map(item => [item._id, item]));
  const hydrated = {
    ...outfit,
    clothingItems: (outfit.clothingItems || []).map(item => (
      typeof item === 'string' ? (inventoryById.get(item) || item) : item
    )),
  };
  update('outfits', outfits => [...outfits, hydrated]);
  return hydrated;
}

export function updateOutfit(outfitId, changes) {
  return update('outfits', outfits => outfits.map(outfit => (
    outfit._id === outfitId ? { ...outfit, ...changes } : outfit
  )));
}

export function removeOutfit(outfitId) {
  return update('outfits', outfits => outfits.filter(outfit => outfit._id !== outfitId));
}

export function clearDataCache({ broadcast = false } = {}) {
  generation += 1;
  cache.ownerId = null;
  cache.inventory = null;
  cache.outfits = null;
  cache.profile = null;
  delete pending.inventory;
  delete pending.outfits;
  delete pending.profile;
  notify();
  try {
    sessionStorage.removeItem('malabis:data-cache:v1');
    if (broadcast) localStorage.setItem(AUTH_CHANGE_KEY, `${Date.now()}:${Math.random()}`);
  } catch {
    // Nothing else is needed when storage is unavailable.
  }
}

window.addEventListener('malabis:unauthenticated', () => clearDataCache());
window.addEventListener('storage', event => {
  if (event.key === AUTH_CHANGE_KEY) {
    clearDataCache();
    window.dispatchEvent(new Event('malabis:auth-changed'));
  }
});
