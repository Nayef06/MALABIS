import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { deferred } from "../test-support/fixtures.mjs";

const apiSource = (await readFile(new URL("../../client/src/api.js", import.meta.url), "utf8"))
  .replaceAll("import.meta.env.DEV", "true")
  .replaceAll("import.meta.env.VITE_API_BASE_URL", "''")
  .replaceAll("export async function", "async function");
const cacheSource = (await readFile(new URL("../../client/src/dataCache.js", import.meta.url), "utf8"))
  .replace("import { apiFetch } from './api';", "")
  .replaceAll("export function", "function");

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function browser(fetch, { legacy = false } = {}) {
  const session = new Map(legacy ? [["malabis:data-cache:v1", JSON.stringify({ inventory: [{ _id: "private-old-record" }] })]] : []);
  const local = new Map();
  const storage = (values) => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  const window = new EventTarget();
  const context = vm.createContext({
    fetch, window, Headers, Event, console,
    sessionStorage: storage(session), localStorage: storage(local),
  });
  const api = vm.runInContext(`${apiSource}\n${cacheSource}\n({
    apiFetch, logoutSession, getProfile, getInventory, getOutfits, removeInventoryItems, clearDataCache,
    cachedCollection, cachedProfile, subscribeToCache, updateProfile,
  })`, context);
  return { ...api, session, local, window };
}

test("a cold wardrobe uses one request and later identity checks invalidate older profiles", async () => {
  const calls = [];
  const app = browser(async url => {
    calls.push(url);
    return response({ _id: "a", inventory: [{ _id: "shirt" }] });
  });
  const first = await app.getProfile("inventory");
  assert.equal(first.inventory, undefined);
  assert.equal((await app.getInventory(first))[0]._id, "shirt");
  assert.deepEqual(calls, ["/api/auth/status?include=inventory"]);
  const second = await app.getProfile("inventory");
  assert.equal((await app.getInventory(second))[0]._id, "shirt");
  assert.deepEqual(calls, ["/api/auth/status?include=inventory", "/api/auth/status"]);
  await assert.rejects(app.getInventory(first), /Session changed/);
  app.clearDataCache();
  await assert.rejects(app.getInventory(second), /Session changed/);
});

test("mounted tabs share updates, and snapshots are scoped to the verified session", async () => {
  const app = browser(async () => response({ _id: "a", inventory: [{ _id: "shirt" }] }));
  const profile = await app.getProfile("inventory");
  assert.equal(app.cachedCollection(profile, "inventory")[0]._id, "shirt");
  assert.equal(app.cachedCollection({ ...profile }, "inventory"), null);
  const counts = [];
  const unsubscribe = app.subscribeToCache(() => {
    counts.push(app.cachedCollection(app.cachedProfile(), "inventory")?.length);
  });
  app.updateProfile({ displayName: "New name" });
  assert.equal(app.cachedCollection(profile, "inventory"), null);
  app.removeInventoryItems(new Set(["shirt"]));
  app.window.dispatchEvent(new Event("malabis:unauthenticated"));
  assert.equal(app.cachedProfile(), null);
  unsubscribe();
  app.clearDataCache();
  assert.deepEqual(counts, [1, 0, undefined]);
});

test("an older API can return just a profile and the client fetches the missing collection", async () => {
  const calls = [];
  const app = browser(async url => {
    calls.push(url);
    return url.startsWith("/api/auth/status") ? response({ _id: "a" }) : response({ outfits: [{ _id: "look" }] });
  });
  const profile = await app.getProfile("outfits");
  assert.equal((await app.getOutfits(profile))[0]._id, "look");
  assert.deepEqual(calls, ["/api/auth/status?include=outfits", "/api/outfits"]);
});

test("late combined responses cannot restore a previous account", async () => {
  const first = deferred();
  const app = browser(async () => first.promise);
  const request = app.getProfile("inventory");
  app.clearDataCache();
  first.resolve(response({ _id: "previous", inventory: [{ _id: "private" }] }));
  await assert.rejects(request, /Session changed/);
  assert.equal(app.session.size, 0);
});

test("a batch updates the closet and saved outfits for just the confirmed removals", async () => {
  const items = ["first", "second", "third"].map(_id => ({ _id }));
  const app = browser(async url => {
    if (url === "/api/auth/status") return response({ _id: "owner" });
    if (url === "/api/outfits") return response({ outfits: [{ clothingItems: items }, { clothingItems: ["first", "third"] }] });
    return response({ items });
  });
  await Promise.all([app.getInventory(), app.getOutfits()]);
  app.removeInventoryItems(new Set(["first", "second"]));
  assert.deepEqual(await app.getInventory(), [items[2]]);
  const outfits = await app.getOutfits();
  assert.deepEqual(outfits[0].clothingItems, [items[2]]);
  assert.deepEqual(outfits[1].clothingItems, ["third"]);
});

test("all browser writes include the CSRF request header without breaking multipart bodies", async () => {
  const calls = [];
  const app = browser(async (url, init) => { calls.push({ url, init }); return response({}); });
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const body = new FormData();
    body.append("name", "Test item");
    await app.apiFetch("/api/clothing", { method, body });
    const { init } = calls.at(-1);
    assert.equal(init.headers.get("x-malabis-request"), "1", method);
    assert.equal(init.headers.get("content-type"), null, method);
    assert.equal(init.body, body, method);
    assert.equal(init.credentials, "include", method);
  }
});

test("private persisted cache is removed and never returned before session verification", async () => {
  const calls = [];
  const app = browser(async (url) => { calls.push(url); return response({}, 401); }, { legacy: true });
  await assert.rejects(app.getInventory());
  assert.deepEqual(calls, ["/api/auth/status"]);
  assert.equal(app.session.size, 0);
});

test("late account responses cannot refill a cleared cache or delete a newer pending request", async () => {
  let account = "account-a";
  const startedA = deferred();
  const startedB = deferred();
  const oldResponse = deferred();
  const newResponse = deferred();
  let reads = 0;
  const app = browser(async (url) => {
    if (url === "/api/auth/status") return response({ _id: account, username: account });
    reads += 1;
    if (reads === 1) { startedA.resolve(); return oldResponse.promise; }
    startedB.resolve();
    return newResponse.promise;
  });
  const first = app.getInventory();
  const rejected = assert.rejects(first, /Session changed/);
  await startedA.promise;
  app.clearDataCache();
  account = "account-b";
  const second = app.getInventory();
  await startedB.promise;
  oldResponse.resolve(response({ items: [{ _id: "private-a" }] }));
  await rejected;
  const third = app.getInventory();
  newResponse.resolve(response({ items: [{ _id: "private-b" }] }));
  assert.equal((await second)[0]._id, "private-b");
  assert.equal((await third)[0]._id, "private-b");
  assert.equal(reads, 2);
  assert.equal((await app.getInventory())[0]._id, "private-b");
  assert.equal(app.session.size, 0);
});

test("a changed server identity and later session expiry invalidate private memory records", async () => {
  let account = "account-a";
  let expired = false;
  let reads = 0;
  const app = browser(async (url) => {
    if (url === "/api/auth/status") return response({ _id: account }, expired ? 401 : 200);
    reads += 1;
    return response({ items: [{ _id: account }] });
  });
  assert.equal((await app.getInventory())[0]._id, "account-a");
  account = "account-b";
  assert.equal((await app.getInventory())[0]._id, "account-b");
  assert.equal(reads, 2);
  expired = true;
  await assert.rejects(app.getInventory());
  expired = false;
  assert.equal((await app.getInventory())[0]._id, "account-b");
  assert.equal(reads, 3);
});

test("authentication changes notify other tabs without persisting private records", async () => {
  let reads = 0;
  const app = browser(async (url) => {
    if (url === "/api/auth/status") return response({ _id: "account-a" });
    reads += 1;
    return response({ items: [{ _id: "private-a" }] });
  });
  await app.getInventory();
  app.clearDataCache({ broadcast: true });
  assert.equal(app.local.size, 1);
  assert.ok(![...app.local.values()].some((value) => value.includes("private-a")));
  await app.getInventory();
  let notified = false;
  app.window.addEventListener("malabis:auth-changed", () => { notified = true; });
  const event = new Event("storage");
  Object.defineProperty(event, "key", { value: "malabis:auth-change" });
  app.window.dispatchEvent(event);
  assert.equal(notified, true);
  await app.getInventory();
  assert.equal(reads, 3);
});

test("logout only completes after success or confirmed session expiry", async () => {
  for (const status of [200, 401]) {
    const app = browser(async () => response({}, status));
    await app.logoutSession();
  }
  for (const status of [403, 500, 503]) {
    const app = browser(async () => response({}, status));
    await assert.rejects(app.logoutSession(), /Logout did not complete/);
  }
  const offline = browser(async () => { throw new Error("offline"); });
  await assert.rejects(offline.logoutSession(), /offline/);
});
