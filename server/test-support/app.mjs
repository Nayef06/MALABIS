import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, beforeEach } from "node:test";
import { createModelDoubles } from "./models.mjs";

// Set these before importing the app so it uses an in-memory session store
// and never connects to MongoDB or Redis.
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "malabis-test-session-secret";
const { default: app } = await import("../src/index.mjs");

export function useTestApp() {
  const models = createModelDoubles();
  let server;
  let baseUrl;

  before(async () => {
    models.install();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => models.reset());

  after(async () => {
    try {
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
        });
      }
    } finally {
      models.restore();
    }
  });

  async function request(path, options = {}) {
    const headers = new Headers(options.headers);
    if (!headers.has("x-malabis-request")) headers.set("x-malabis-request", "1");
    let body = options.body;
    if (options.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(options.json);
    }
    if (options.cookie) headers.set("cookie", options.cookie);

    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
    });
    const contentType = response.headers.get("content-type") ?? "";
    const data = response.status === 204
      ? null
      : contentType.includes("application/json")
        ? await response.json()
        : await response.text();
    const setCookie = response.headers.get("set-cookie");

    return {
      data,
      headers: response.headers,
      status: response.status,
      cookie: setCookie?.split(";", 1)[0],
    };
  }

  async function signUp(username, displayName = "Test User") {
    return request("/api/auth/signup", {
      method: "POST",
      json: { username, displayName, password: "password123" },
    });
  }

  async function logIn(username, password = "password123") {
    return request("/api/auth/login", {
      method: "POST",
      json: { username, password },
    });
  }

  async function createAccount(username, displayName) {
    const signup = await signUp(username, displayName);
    assert.equal(signup.status, 201, `Sign up ${username}`);
    const login = await logIn(username);
    assert.equal(login.status, 200, `Log in ${username}`);
    assert.ok(login.cookie, `Session cookie for ${username}`);
    const user = [...models.users.values()].find((entry) => entry.username === username.trim().toLowerCase());
    return { cookie: login.cookie, user };
  }

  return {
    users: models.users,
    clothingItems: models.clothingItems,
    outfits: models.outfits,
    request,
    signUp,
    logIn,
    createAccount,
  };
}
