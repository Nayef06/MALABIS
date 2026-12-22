// Run against local, disposable services only. Never inherit connection URLs from .env.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import mongoose from "mongoose";
import { User } from "../src/models/user.mjs";
import { ClothingItem, CLOTHING_TYPES } from "../src/models/clothingItem.mjs";
import { Outfit } from "../src/models/outfit.mjs";
import { hashPassword, MAX_INVENTORY_ITEMS, MAX_OUTFITS } from "../src/utils/helpers.mjs";
import { initializeRedis } from "../src/utils/redis.mjs";
import { getUserInventory, getUserOutfits, invalidateUserData } from "../src/services/userData.mjs";

const db = `malabis_bench_${randomUUID()}`;
const mongoPort = Number(process.env.BENCH_MONGO_PORT || 27017);
const redisPort = Number(process.env.BENCH_REDIS_PORT || 6379);
Object.assign(process.env, {
  NODE_ENV: "development",
  MONGODB_URI: `mongodb://127.0.0.1:${mongoPort}/${db}`,
  REDIS_URL: redisPort ? `redis://127.0.0.1:${redisPort}` : "",
  SESSION_SECRET: randomUUID(),
  CACHE_TTL_SECONDS: "300",
});
const { default: app } = await import("../src/index.mjs");
const redis = redisPort ? await initializeRedis() : null;
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}`;
let cookie;
let user;

async function request(path, method = "GET", body, status = 200) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Malabis-Request": "1", cookie: cookie ?? "" },
    body: JSON.stringify(body),
  });
  const bytes = await response.arrayBuffer();
  assert.equal(response.status, status, `${method} ${path} returned ${response.status}`);
  return { bytes, headers: response.headers };
}

async function measure(label, run, { samples = 40, before = () => {} } = {}) {
  const times = [];
  for (let i = -Math.min(5, samples); i < samples; i++) {
    await before();
    const start = performance.now();
    await run();
    if (i >= 0) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(p * samples) - 1].toFixed(3);
  console.log(`${label.padEnd(42)} ${percentile(.5).padStart(9)} ${percentile(.95).padStart(9)} ${samples}`);
}

try {
  if (redisPort) assert.ok(redis?.isReady, "Local Redis required, or set BENCH_REDIS_PORT=0");
  const password = randomUUID();
  const items = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(),
    name: `Sample garment ${index}`, type: CLOTHING_TYPES[index % CLOTHING_TYPES.length],
    color: "blue", isFavorited: false,
    imageLink: `https://example.com/image/upload/v123456789/malabis-clothing/garment-${index}.png`,
  }));
  const ids = items.map(item => item._id);
  const outfits = Array.from({ length: MAX_OUTFITS }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(), name: `Sample outfit ${i}`, isFavorited: false,
    clothingItems: Array.from({ length: 20 }, (_, j) => ids[(i * 7 + j) % ids.length]),
  }));
  await ClothingItem.collection.insertMany(items);
  await Outfit.collection.insertMany(outfits);
  user = await User.create({
    username: "benchmark", displayName: "Sample User", password: await hashPassword(password),
    inventory: ids, outfits: outfits.map(outfit => outfit._id),
  });
  const login = await request("/api/auth/login", "POST", { username: user.username, password });
  cookie = login.headers.get("set-cookie").split(";")[0];

  console.log("Wall time (milliseconds)                        p50       p95 n");
  await measure("GET status", () => request("/api/auth/status"));
  for (const [path, field, expected] of [
    ["/api/clothing/inventory", "items", ids.length],
    ["/api/outfits", "outfits", outfits.length],
  ]) {
    const first = await request(path);
    const second = await request(path);
    assert.equal(first.headers.get("x-cache"), "MISS");
    assert.equal(second.headers.get("x-cache"), redis ? "HIT" : "MISS");
    assert.equal(JSON.parse(Buffer.from(first.bytes))[field].length, expected);
    assert.deepEqual(first.bytes, second.bytes);
    await measure(`GET ${field} (${second.bytes.byteLength} bytes)`, () => request(path));
  }
  if (!process.argv.includes("--sequential")) {
    const initial = await request("/api/auth/status?include=inventory");
    assert.equal(JSON.parse(Buffer.from(initial.bytes)).inventory.length, ids.length);
    await measure("GET status with inventory", () => request("/api/auth/status?include=inventory"));
  }
  for (const count of [0, 100, 495]) {
    const body = {
      selectedTypes: ["shirt", "pants", "shoes"], accessoryCount: 1,
      excludedItems: ids.slice(0, count).map(String),
    };
    await measure(`POST generate (${count} exclusions)`, () => request("/api/generator/generate", "POST", body));
  }
  for (const [name, read] of [["inventory", getUserInventory], ["outfits", getUserOutfits]]) {
    await measure(`Service ${name} (one reader)`, () => read(user._id));
    await measure(`Service ${name} (12 concurrent readers)`, () =>
      Promise.all(Array.from({ length: 12 }, () => read(user._id))), { samples: 12 });
  }
  const remove = ids.slice(0, 30);
  const sequential = process.argv.includes("--sequential");
  await measure(`Delete 30 (${sequential ? "sequential" : "batch"})`, async () => {
    if (sequential) {
      for (const id of remove) await request(`/api/clothing/${id}`, "DELETE", undefined, 204);
    } else {
      const result = await request("/api/clothing", "DELETE", { itemIds: remove });
      assert.deepEqual(JSON.parse(Buffer.from(result.bytes)).removedIds, remove.map(String));
    }
  }, {
    samples: 10,
    before: async () => {
      await User.updateOne({ _id: user._id }, { $set: { inventory: ids } });
      await ClothingItem.collection.bulkWrite(items.slice(0, remove.length).map(item => ({
        replaceOne: { filter: { _id: item._id }, replacement: item, upsert: true },
      })));
      await Outfit.collection.bulkWrite(outfits.map(outfit => ({
        replaceOne: { filter: { _id: outfit._id }, replacement: outfit },
      })));
    },
  });
  assert.equal(await ClothingItem.countDocuments(), items.length - remove.length);
  assert.equal(await Outfit.countDocuments({ clothingItems: { $in: remove } }), 0);
  assert.equal(await User.countDocuments({ inventory: { $in: remove } }), 0);
} finally {
  server.close();
  server.closeAllConnections();
  if (user) await invalidateUserData(user._id);
  if (redis?.isOpen) redis.destroy();
  assert.equal(mongoose.connection.name, db);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
