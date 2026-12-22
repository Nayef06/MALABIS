import { User } from "../models/user.mjs";
import { MAX_INVENTORY_ITEMS, MAX_OUTFITS } from "../utils/helpers.mjs";
import {
  deleteCachedKeys,
  getCachedJsonEntry,
  setCachedJson,
} from "../utils/redis.mjs";

const inventoryKey = (userId) => `malabis:v2:user:${userId}:inventory`;
const outfitsKey = (userId) => `malabis:v2:user:${userId}:outfits`;

// Share only overlapping reads of the same user's collection. A write detaches
// any previous read before DEL, so it cannot refill or replace the next read.
const pending = new Map();

function readThrough(key, loader) {
  if (pending.has(key)) return pending.get(key);
  const request = (async () => {
    const cached = await getCachedJsonEntry(key);
    if (Array.isArray(cached?.data)) return { ...cached, cacheHit: true };

    const data = await loader();
    const json = pending.get(key) === request ? await setCachedJson(key, data) : undefined;
    return { data, json, cacheHit: false };
  })().finally(() => {
    if (pending.get(key) === request) pending.delete(key);
  });
  pending.set(key, request);
  return request;
}

function invalidate(...keys) {
  for (const key of keys) pending.delete(key);
  return deleteCachedKeys(...keys);
}

// The cached array has already been JSON-encoded and validated. Only the
// response field differs between the two inventory endpoints.
export function sendCollection(res, field, { data, json, cacheHit }) {
  res.set("X-Cache", cacheHit ? "HIT" : "MISS");
  if (!json) return res.json({ [field]: data });
  return res.type("json").send(`{${JSON.stringify(field)}:${json}}`);
}

export function getUserInventory(userId) {
  return readThrough(inventoryKey(userId), async () => {
    const user = await User.findById(userId)
      .select({ _id: 1, inventory: { $slice: MAX_INVENTORY_ITEMS } }).populate("inventory").lean();
    return user?.inventory ?? [];
  });
}

export function getUserOutfits(userId) {
  return readThrough(outfitsKey(userId), async () => {
    const user = await User.findById(userId).select({ _id: 1, outfits: { $slice: MAX_OUTFITS } }).populate({
      path: "outfits",
      select: { name: 1, isFavorited: 1, clothingItems: { $slice: 20 } },
      populate: { path: "clothingItems" },
    }).lean();
    return user?.outfits ?? [];
  });
}

export function invalidateInventory(userId) {
  return invalidate(inventoryKey(userId));
}

export function invalidateOutfits(userId) {
  return invalidate(outfitsKey(userId));
}

export function invalidateUserData(userId) {
  return invalidate(inventoryKey(userId), outfitsKey(userId));
}
