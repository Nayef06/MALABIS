import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const apiSource = (await readFile(new URL("../../client/src/api.js", import.meta.url), "utf8"))
  .replaceAll("import.meta.env.DEV", "true")
  .replaceAll("import.meta.env.VITE_API_BASE_URL", "''")
  .replaceAll("export async function", "async function");
const cacheSource = (await readFile(new URL("../../client/src/dataCache.js", import.meta.url), "utf8"))
  .replace("import { apiFetch } from './api';", "")
  .replaceAll("export function", "function");

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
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
  vm.runInContext(`${apiSource}\n${cacheSource}`, context);
  return { context, session, local, window, run: (source) => vm.runInContext(source, context) };
}

test("all browser writes include the CSRF request header without breaking multipart bodies", async () => {
  const calls = [];
  const app = browser(async (url, init) => { calls.push({ url, init }); return response({}); });
  await app.run("apiFetch('/api/clothing', { method: 'POST', body: 'multipart-placeholder' })");
  assert.equal(calls[0].init.headers.get("x-malabis-request"), "1");
  assert.equal(calls[0].init.headers.get("content-type"), null);
  assert.equal(calls[0].init.body, "multipart-placeholder");
  assert.equal(calls[0].init.credentials, "include");
});

test("private persisted cache is removed and never returned before session verification", async () => {
  const calls = [];
  const app = browser(async (url) => { calls.push(url); return response({}, 401); }, { legacy: true });
  await assert.rejects(app.run("getInventory()"));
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
  const first = app.run("getInventory()");
  const rejected = assert.rejects(first, /Session changed/);
  await startedA.promise;
  app.run("clearDataCache()");
  account = "account-b";
  const second = app.run("getInventory()");
  await startedB.promise;
  oldResponse.resolve(response({ items: [{ _id: "private-a" }] }));
  await rejected;
  const third = app.run("getInventory()");
  newResponse.resolve(response({ items: [{ _id: "private-b" }] }));
  assert.equal((await second)[0]._id, "private-b");
  assert.equal((await third)[0]._id, "private-b");
  assert.equal(reads, 2);
  assert.equal((await app.run("getInventory()"))[0]._id, "private-b");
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
  assert.equal((await app.run("getInventory()"))[0]._id, "account-a");
  account = "account-b";
  assert.equal((await app.run("getInventory()"))[0]._id, "account-b");
  assert.equal(reads, 2);
  expired = true;
  await assert.rejects(app.run("getInventory()"));
  expired = false;
  assert.equal((await app.run("getInventory()"))[0]._id, "account-b");
  assert.equal(reads, 3);
});

test("authentication changes notify other tabs without persisting private records", async () => {
  let reads = 0;
  const app = browser(async (url) => {
    if (url === "/api/auth/status") return response({ _id: "account-a" });
    reads += 1;
    return response({ items: [{ _id: "private-a" }] });
  });
  await app.run("getInventory()");
  app.run("clearDataCache({ broadcast: true })");
  assert.equal(app.local.size, 1);
  assert.ok(![...app.local.values()].some((value) => value.includes("private-a")));
  await app.run("getInventory()");
  let notified = false;
  app.window.addEventListener("malabis:auth-changed", () => { notified = true; });
  const event = new Event("storage");
  Object.defineProperty(event, "key", { value: "malabis:auth-change" });
  app.window.dispatchEvent(event);
  assert.equal(notified, true);
  await app.run("getInventory()");
  assert.equal(reads, 3);
});

test("logout only completes after success or confirmed session expiry", async () => {
  for (const status of [200, 401]) {
    const app = browser(async () => response({}, status));
    await app.run("logoutSession()");
  }
  for (const status of [403, 500, 503]) {
    const app = browser(async () => response({}, status));
    await assert.rejects(app.run("logoutSession()"), /Logout did not complete/);
  }
  const offline = browser(async () => { throw new Error("offline"); });
  await assert.rejects(offline.run("logoutSession()"), /offline/);
});
