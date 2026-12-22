import assert from "node:assert/strict";
import test from "node:test";
import { useTestApp } from "../test-support/app.mjs";
import { RequestBudget } from "../src/models/user.mjs";
import { rateLimit } from "../src/utils/helpers.mjs";

const { clothingItems, request, signUp, logIn, createAccount } = useTestApp();

test("health responses are never cached", async () => {
  const response = await request("/api/health");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.data.database, "disconnected");
});

test("unsafe requests require the write header and an approved browser origin", async () => {
  const { cookie } = await createAccount("csrf-account");
  const beforeCount = clothingItems.size;
  for (const headers of [
    { "x-malabis-request": "", origin: "https://www.malabis.io" },
    { origin: "https://untrusted.malabis.io" },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const form = new FormData();
    form.append("name", "Forged item");
    const response = await request("/api/clothing", { method: "POST", cookie, headers, body: form });
    assert.equal(response.status, 403);
  }
  assert.equal(clothingItems.size, beforeCount);
  const allowed = await request("/api/clothing", {
    method: "POST", cookie, headers: { origin: "https://www.malabis.io" },
    json: { name: "Allowed", type: "shirt", color: "black", imageLink: "https://example.com/image.png" },
  });
  assert.equal(allowed.status, 201);
  const health = await request("/api/health");
  assert.match(health.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
});

test("shared authentication budgets throttle attempts and recover after expiry", async (t) => {
  await signUp("limited-account");
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal((await logIn("limited-account", "wrong-password")).status, 401);
  }
  const blocked = await logIn("limited-account");
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 16 * 60 * 1000);
  assert.equal((await logIn("limited-account")).status, 200);
});

test("independent rate limit middleware share atomic budgets and fail closed", async (t) => {
  let retryAfter;
  function run(middleware) {
    return new Promise((resolve, reject) => {
      const response = {
        set(name, value) {
          if (name === "Retry-After") retryAfter = value;
          return this;
        },
        status(value) { this.statusCode = value; return this; },
        json() { resolve(this.statusCode); },
      };
      middleware({ ip: "192.0.2.1" }, response, (error) => error ? reject(error) : resolve(200));
    });
  }
  const firstInstance = rateLimit("shared-test", 2, 60_000);
  const secondInstance = rateLimit("shared-test", 2, 60_000);
  const statuses = await Promise.all(Array.from({ length: 10 }, (_, i) => run(i % 2 ? firstInstance : secondInstance)));
  assert.equal(statuses.filter((status) => status === 200).length, 2);
  assert.equal(statuses.filter((status) => status === 429).length, 8);
  retryAfter = undefined;
  t.mock.method(RequestBudget, "findOneAndUpdate", async () => { throw new Error("unavailable"); });
  t.mock.method(console, "error", () => {});
  assert.equal(await run(firstInstance), 503);
  assert.equal(retryAfter, "5");
});

test("multipart and generator workloads reject excessive fields and array sizes", async () => {
  const { cookie } = await createAccount("bounded-account");
  for (const oversizedField of [false, true]) {
    const body = new FormData();
    if (oversizedField) body.append("padding", "x".repeat(80_000));
    else for (let i = 0; i < 8; i += 1) body.append(`field${i}`, "x");
    assert.equal((await request("/api/clothing/upload", { method: "POST", cookie, body })).status, 413);
  }
  for (const json of [
    { selectedTypes: Array(1000).fill("shirt") },
    { selectedTypes: ["shirt"], lockedItems: Array(1000).fill("000000000000000000000000") },
    { selectedTypes: ["shirt"], excludedItems: Array(501).fill("000000000000000000000000") },
  ]) {
    assert.equal((await request("/api/generator/generate", { method: "POST", cookie, json })).status, 400);
  }
});

test("API errors and CORS responses use the expected public headers and messages", async () => {
  const unauthenticated = await request("/api/auth/status");
  assert.equal(unauthenticated.status, 401);
  assert.deepEqual(unauthenticated.data, { error: "Authentication required." });
  assert.equal(unauthenticated.headers.get("cache-control"), "private, no-store");

  const allowed = await request("/api/not-a-route", { headers: { origin: "https://www.malabis.io" } });
  assert.equal(allowed.status, 404);
  assert.deepEqual(allowed.data, { error: "Route not found." });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://www.malabis.io");
  assert.equal(allowed.headers.get("access-control-expose-headers"), "Retry-After,X-Cache");
  assert.equal(allowed.headers.get("x-powered-by"), null);

  const denied = await request("/api/not-a-route", { headers: { origin: "https://malicious.example" } });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);

  const malformed = await request("/api/auth/status", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{",
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(malformed.data, { error: "Request body must be valid JSON." });
});
