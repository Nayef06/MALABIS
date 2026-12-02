import assert from "node:assert/strict";
import test from "node:test";
import { readdir } from "node:fs/promises";
import { ClothingItem } from "../src/models/clothingItem.mjs";
import { Outfit } from "../src/models/outfit.mjs";
import { comparePassword, hashPassword } from "../src/utils/helpers.mjs";
import { defaultClothingItems } from "../src/utils/defaultClothing.mjs";
import { defaultClothingItems as previewClothingItems } from "../../client/src/starterClothing.mjs";
import * as redis from "../src/utils/redis.mjs";
import { setEnvironment } from "../test-support/environment.mjs";

test("password helpers hash and verify asynchronously", async () => {
  const password = "a-secure-password";
  const hashing = hashPassword(password);
  assert.equal(typeof hashing.then, "function");
  const hash = await hashing;

  assert.notEqual(hash, password);
  const comparison = comparePassword(password, hash);
  assert.equal(typeof comparison.then, "function");
  assert.equal(await comparison, true);
  assert.equal(await comparePassword("wrong-password", hash), false);
});

test("models enforce wardrobe data constraints", async () => {
  await assert.rejects(
    new ClothingItem({
      type: "cape",
      color: "black",
      name: "Invalid type",
      imageLink: "https://example.com/item.png",
    }).validate(),
    /not a valid enum value/,
  );

  await assert.rejects(
    new ClothingItem({
      type: "shirt",
      color: "pink",
      name: "Invalid color",
      imageLink: "https://example.com/item.png",
    }).validate(),
    /not a valid enum value/,
  );

  await assert.rejects(new Outfit({ clothingItems: [] }).validate(), /required/);
});

test("signup and preview catalogs include exactly the shipped default clothing", async () => {
  assert.deepEqual(defaultClothingItems, previewClothingItems);
  const assetPrefix = "/images/default-clothing/";
  const items = Object.values(defaultClothingItems).flat();
  assert.equal(items.length, 14);
  assert.equal(new Set(items.map((item) => item.name)).size, 14);
  assert.ok(items.every((item) => item.image.startsWith(assetPrefix)));

  const assetFiles = await readdir(
    new URL("../../client/public/images/default-clothing/", import.meta.url),
    { recursive: true },
  );
  assert.deepEqual(
    items.map((item) => decodeURIComponent(item.image.slice(assetPrefix.length))).sort(),
    assetFiles.filter((file) => file.endsWith(".png")).map((file) => file.replaceAll("\\", "/")).sort(),
  );
});

test("utility fallbacks work without optional external services", async (t) => {
  setEnvironment(t, { REDIS_URL: undefined });
  t.mock.method(console, "log", () => {});

  assert.equal(await redis.initializeRedis(), null);
  assert.equal(redis.redisStatus(), "disabled");
  assert.equal(await redis.getCachedJson("missing"), null);
  await redis.setCachedJson("ignored", { value: true });
  await redis.deleteCachedKeys("ignored");
});

test("Redis initialization falls back when its URL is invalid", async (t) => {
  setEnvironment(t, { REDIS_URL: "not-a-url" });
  t.mock.method(console, "error", () => {});

  assert.equal(await redis.initializeRedis(), null);
  assert.equal(redis.redisStatus(), "disconnected");
});
