import assert from "node:assert/strict";
import test from "node:test";
import { useTestApp } from "../test-support/app.mjs";
import { asId } from "../test-support/fixtures.mjs";
import { ClothingItem } from "../src/models/clothingItem.mjs";
import { Outfit } from "../src/models/outfit.mjs";

const { users, clothingItems, outfits, request, signUp, logIn, createAccount } = useTestApp();

test("session bootstrap includes only the requested collection for the signed-in account", async () => {
  const { cookie, user } = await createAccount("bootstrap");
  const other = await createAccount("someone-else");
  const path = "/api/auth/status?include=inventory";
  assert.equal((await request(path)).status, 401);
  const response = await request(path, { cookie });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-cache"), "MISS");
  assert.deepEqual(response.data.inventory.map(asId), user.inventory.map(asId));
  assert.ok(!response.data.inventory.some(item => other.user.inventory.map(asId).includes(item._id)));
  assert.equal(response.data.password, undefined);
  assert.equal(response.data.outfits, undefined);
  const looks = await request("/api/auth/status?include=outfits", { cookie });
  assert.deepEqual(looks.data.outfits, []);
  assert.equal(looks.data.inventory, undefined);
  const unknown = await request("/api/auth/status?include=password", { cookie });
  assert.deepEqual(unknown.data, { _id: asId(user), displayName: user.displayName, username: user.username });
});

test("password changes and deletion require current credentials and revoke older sessions", async () => {
  assert.equal((await signUp("secure-account")).status, 201);
  const first = await logIn("secure-account");
  const second = await logIn("secure-account");
  for (const [currentPassword, expected] of [[undefined, 400], [42, 400], ["incorrect", 403]]) {
    const response = await request("/api/auth/update-profile", {
      method: "POST", cookie: first.cookie,
      json: { password: "new-secure-password", currentPassword },
    });
    assert.equal(response.status, expected);
  }
  assert.equal((await request("/api/auth/update-profile", {
    method: "POST", cookie: first.cookie, json: { displayName: "Updated Name" },
  })).status, 200);
  assert.equal((await request("/api/auth/status", { cookie: second.cookie })).status, 200);
  const changed = await request("/api/auth/update-profile", {
    method: "POST", cookie: first.cookie,
    json: { password: "new-secure-password", currentPassword: "password123" },
  });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.cookie, first.cookie);
  for (const cookie of [first.cookie, second.cookie]) {
    assert.equal((await request("/api/auth/status", { cookie })).status, 401);
  }
  assert.equal((await request("/api/auth/status", { cookie: changed.cookie })).status, 200);
  assert.equal((await logIn("secure-account", "password123")).status, 401);
  assert.equal((await logIn("secure-account", "new-secure-password")).status, 200);
  for (const [currentPassword, expected] of [[undefined, 400], ["incorrect", 403]]) {
    assert.equal((await request("/api/auth/account", {
      method: "DELETE", cookie: changed.cookie, json: { currentPassword },
    })).status, expected);
  }
  assert.equal((await request("/api/auth/account", {
    method: "DELETE", cookie: changed.cookie, json: { currentPassword: "new-secure-password" },
  })).status, 204);
});

test("new passwords respect bcrypt's byte limit and validation omits submitted values", async () => {
  for (const password of [undefined, null, 42, "short", "x".repeat(73), "\u00e9".repeat(37)]) {
    const response = await request("/api/auth/signup", {
      method: "POST",
      json: { username: "password-limits", displayName: "Test User", password },
    });
    assert.equal(response.status, 400);
    assert.ok(response.data.errors.some((error) => error.path === "password"));
    assert.ok(response.data.errors.every((error) => !Object.hasOwn(error, "value")));
    assert.equal(users.size, 0);
  }

  const password = "\u00e9".repeat(36);
  const signup = await request("/api/auth/signup", {
    method: "POST",
    json: { username: "password-limits", displayName: "Test User", password },
  });
  assert.equal(signup.status, 201);
  const login = await logIn("password-limits", password);
  assert.equal(login.status, 200);

  for (const invalidPassword of [`${password}x`, "x".repeat(73), null, 42]) {
    const rejectedLogin = await logIn("password-limits", invalidPassword);
    assert.equal(rejectedLogin.status, 400);
    assert.ok(rejectedLogin.data.errors.some((error) => error.path === "password"));
    assert.ok(rejectedLogin.data.errors.every((error) => !Object.hasOwn(error, "value")));
    assert.equal(rejectedLogin.cookie, undefined);
  }

  const response = await request("/api/auth/update-profile", {
    method: "POST", cookie: login.cookie, json: { password: `${password}x` },
  });
  assert.equal(response.status, 400);
  assert.ok(response.data.errors.every((error) => !Object.hasOwn(error, "value")));
  assert.equal((await logIn("password-limits", password)).status, 200);

  const update = await request("/api/auth/update-profile", {
    method: "POST", cookie: login.cookie, json: { password: "updated-password", currentPassword: password },
  });
  assert.equal(update.status, 200);
  assert.equal((await logIn("password-limits", password)).status, 401);
  assert.equal((await logIn("password-limits", "updated-password")).status, 200);
});

for (const [name, Model, path, store] of [
  ["clothing", ClothingItem, "/api/clothing", clothingItems],
  ["outfits", Outfit, "/api/outfits", outfits],
]) {
  test(`saving ${name} during account deletion leaves no new records`, async (t) => {
    const { cookie, user: owner } = await createAccount("deleting-owner");
    const inventoryIds = owner.inventory.map(asId);
    const json = Model === ClothingItem
      ? { name: "Late shirt", type: "shirt", color: "black", imageLink: "https://example.com/shirt.png" }
      : { name: "Late outfit", clothingItems: [inventoryIds[0]] };
    const save = Model.prototype.save;
    const sizeBefore = store.size;
    let saveAttempted = false;
    t.mock.method(Model.prototype, "save", async function saveDuringDeletion() {
      const document = await save.call(this);
      // Deletion acquires its lock after authentication but before ownership is saved.
      owner.deletingAccount = true;
      owner.deletionStartedAt = new Date();
      saveAttempted = true;
      return document;
    });

    const response = await request(path, { method: "POST", cookie, json });
    assert.equal(saveAttempted, true);
    assert.equal(response.status, 401);
    assert.equal(store.size, sizeBefore);
    assert.deepEqual(owner.inventory.map(asId), inventoryIds);
    assert.equal(owner.outfits.length, 0);
  });
}

test("sessions expire 30 days after sign-in even with activity", async (t) => {
  const day = 24 * 60 * 60 * 1000;
  let now = Math.floor(Date.now() / 1000) * 1000;
  const signedInAt = now;
  t.mock.method(Date, "now", () => now);

  function assertSessionExpiry(response) {
    const cookie = response.headers.get("set-cookie");
    assert.ok(cookie);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Lax/);
    const expires = cookie.match(/; Expires=([^;]+)/);
    assert.ok(expires);
    assert.equal(new Date(expires[1]).getTime(), signedInAt + 30 * day);
  }

  const anonymous = await request("/api/auth/status");
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("set-cookie"), null);

  assert.equal((await signUp("session-lifetime")).status, 201);
  const login = await logIn("session-lifetime");
  assert.equal(login.status, 200);
  assertSessionExpiry(login);

  // Activity cannot extend the cookie beyond its original absolute expiry.
  for (let visit = 0; visit < 2; visit += 1) {
    now += 14 * day;
    const response = await request("/api/auth/status", { cookie: login.cookie });
    assert.equal(response.status, 200);
    assert.equal(response.data.username, "session-lifetime");
    assert.equal(response.cookie, login.cookie);
    assertSessionExpiry(response);
  }

  // Replaying the cookie after its absolute lifetime cannot restore the session.
  now += 3 * day;
  const expired = await request("/api/auth/status", { cookie: login.cookie });
  assert.equal(expired.status, 401);
  assert.ok(!expired.headers.get("set-cookie") || /Expires=Thu, 01 Jan 1970/.test(expired.headers.get("set-cookie")));
});

test("account deletion requires a session and only deletes the signed-in account", async () => {
  assert.equal((await signUp("account-owner")).status, 201);
  assert.equal((await signUp("other-account")).status, 201);
  const owner = [...users.values()].find((user) => user.username === "account-owner");
  const other = [...users.values()].find((user) => user.username === "other-account");
  const ownerCookie = (await logIn("account-owner")).cookie;

  let response = await request("/api/auth/account", {
    method: "DELETE",
    json: { userId: asId(other), currentPassword: "password123" },
  });
  assert.equal(response.status, 401);
  assert.equal(users.has(asId(owner)), true);
  assert.equal(users.has(asId(other)), true);

  response = await request(`/api/auth/account?userId=${asId(other)}`, {
    method: "DELETE",
    cookie: ownerCookie,
    json: { userId: asId(other), currentPassword: "password123" },
  });
  assert.equal(response.status, 204);
  assert.equal(users.has(asId(owner)), false);
  assert.equal(users.has(asId(other)), true);
  assert.equal(clothingItems.has(asId(other.inventory[0])), true);
  assert.equal(clothingItems.size, other.inventory.length);
  assert.equal((await request("/api/auth/status", { cookie: ownerCookie })).status, 401);

  response = await request("/api/auth/account", {
    method: "DELETE",
    cookie: ownerCookie,
  });
  assert.equal(response.status, 401);
  assert.equal(users.has(asId(other)), true);
});

test("signup and login normalize account names and reject invalid credentials or duplicates", async () => {
  let response = await request("/api/auth/signup", {
    method: "POST",
    json: { username: "short-password", displayName: "Valid Name", password: "short" },
  });
  assert.equal(response.status, 400);
  assert.ok(Array.isArray(response.data.errors));

  response = await signUp(" Alice ", " Alice Doe ");
  assert.equal(response.status, 201);
  assert.equal(users.size, 1);
  assert.equal(clothingItems.size, 14);

  response = await signUp("ALICE");
  assert.equal(response.status, 409);
  assert.deepEqual(response.data, { error: "User already exists." });

  for (const username of ["alice", "unknown-account"]) {
    response = await logIn(username, "wrong-password");
    assert.equal(response.status, 401);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.deepEqual(response.data, { error: "Unauthorized" });
    assert.equal(response.cookie, undefined);
  }

  const login = await logIn(" ALICE ");
  assert.equal(login.status, 200);
  assert.match(login.cookie, /^malabis\.sid=/);
  const aliceCookie = login.cookie;

  response = await request("/api/auth/status", { cookie: aliceCookie });
  assert.equal(response.status, 200);
  assert.equal(response.data.username, "alice");
  assert.equal(response.data.displayName, "Alice Doe");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("profile changes validate input and logout revokes the session", async () => {
  const { cookie: aliceCookie } = await createAccount("alice", "Alice Doe");
  let response = await request("/api/auth/update-profile", {
    method: "POST",
    cookie: aliceCookie,
    json: {},
  });
  assert.equal(response.status, 400);

  response = await request("/api/auth/update-profile", {
    method: "POST",
    cookie: aliceCookie,
    json: { displayName: 42 },
  });
  assert.equal(response.status, 400);

  response = await request("/api/auth/update-profile", {
    method: "POST",
    cookie: aliceCookie,
    json: { displayName: " Alice Updated " },
  });
  assert.equal(response.status, 200);

  response = await request("/api/auth/status", { cookie: aliceCookie });
  assert.equal(response.data.displayName, "Alice Updated");
  response = await request("/api/auth/logout", { method: "POST", cookie: aliceCookie });
  assert.equal(response.status, 200);
  assert.equal((await request("/api/auth/status", { cookie: aliceCookie })).status, 401);
});
