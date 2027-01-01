import assert from "node:assert/strict";
import test from "node:test";
import { useTestApp } from "../test-support/app.mjs";
import { asId } from "../test-support/fixtures.mjs";
import { Outfit } from "../src/models/outfit.mjs";
import { MAX_INVENTORY_ITEMS, MAX_OUTFITS } from "../src/utils/helpers.mjs";
import { defaultClothingItems as previewClothingItems } from "../../client/src/starterClothing.mjs";

const { clothingItems, outfits, request, createAccount } = useTestApp();

test("clothing removal skips outfit updates when the user has no saved outfits", async (t) => {
  const { cookie, user } = await createAccount("no-outfits");
  const itemId = asId(user.inventory[0]);
  const updateOutfits = t.mock.method(Outfit, "updateMany");

  const response = await request(`/api/clothing/${itemId}`, { cookie, method: "DELETE" });
  assert.equal(response.status, 204);
  assert.equal(clothingItems.has(itemId), false);
  assert.equal(updateOutfits.mock.callCount(), 0);
});

test("bulk removal reports only owned pieces and preserves other users' items", async () => {
  const { cookie, user } = await createAccount("bulk");
  const other = await createAccount("different");
  const [a, b, c] = user.inventory.map(asId);
  const foreign = asId(other.user.inventory[0]);
  const saved = await request("/api/outfits", {
    cookie, method: "POST", json: { name: "Layered", clothingItems: [a, b, c] },
  });
  assert.equal(saved.status, 201);
  const remove = itemIds => request("/api/clothing", { cookie, method: "DELETE", json: { itemIds } });
  assert.equal((await remove([foreign])).status, 403);
  const response = await remove([a.toUpperCase(), foreign, b, a]);
  assert.equal(response.status, 200);
  assert.deepEqual(response.data.removedIds, [a, b]);
  assert.equal((await remove([a, b])).status, 403);
  assert.deepEqual(user.inventory.map(asId).filter(id => [a, b, c].includes(id)), [c]);
  assert.deepEqual(outfits.get(saved.data.outfit._id).clothingItems.map(asId), [c]);
  assert.equal(clothingItems.has(a) || clothingItems.has(b), false);
  assert.ok(clothingItems.has(foreign));
  assert.ok(other.user.inventory.map(asId).includes(foreign));
});

test("bulk removal validates the whole list before changing inventory", async () => {
  const { cookie, user } = await createAccount("batch-validation");
  const id = asId(user.inventory[0]);
  const remove = itemIds => request("/api/clothing", { cookie, method: "DELETE", json: { itemIds } });
  for (const ids of [undefined, [], id, [id, [id]], [id, "invalid"], Array(MAX_INVENTORY_ITEMS + 1).fill(id)]) {
    assert.equal((await remove(ids)).status, 400);
  }
  assert.equal((await request("/api/clothing", { method: "DELETE", json: { itemIds: [id] } })).status, 401);
  assert.ok(clothingItems.has(id) && user.inventory.map(asId).includes(id));
});

test("concurrent collection writes cannot exceed the final available slot", async () => {
  const { cookie, user: owner } = await createAccount("quota-account");
  const itemId = owner.inventory[0];
  owner.inventory = Array.from({ length: MAX_INVENTORY_ITEMS - 1 }, () => itemId);
  const itemCount = clothingItems.size;
  const creates = await Promise.all(Array.from({ length: 2 }, () => request("/api/clothing", {
    method: "POST", cookie,
    json: { name: "Last slot", type: "shirt", color: "black", imageLink: "https://example.com/item.png" },
  })));
  assert.deepEqual(creates.map((response) => response.status).sort(), [201, 409]);
  assert.equal(owner.inventory.length, MAX_INVENTORY_ITEMS);
  assert.equal(clothingItems.size, itemCount + 1);
  owner.outfits = Array.from({ length: MAX_OUTFITS - 1 }, () => itemId);
  const outfitCount = outfits.size;
  const saves = await Promise.all(Array.from({ length: 2 }, () => request("/api/outfits", {
    method: "POST", cookie, json: { name: "Last outfit", clothingItems: [asId(itemId)] },
  })));
  assert.deepEqual(saves.map((response) => response.status).sort(), [201, 409]);
  assert.equal(owner.outfits.length, MAX_OUTFITS);
  assert.equal(outfits.size, outfitCount + 1);
});

test("outfit and generator requests reject nested item ID arrays", async () => {
  const { cookie } = await createAccount("nested-item-ids");
  const inventory = await request("/api/clothing/inventory", { cookie });
  const itemId = inventory.data.items[0]._id;

  for (const nestedIds of [[], [itemId], [itemId, itemId]]) {
    for (const [path, json, field] of [
      ["/api/outfits", { name: "Nested IDs", clothingItems: [nestedIds] }, "clothingItems"],
      ["/api/generator/generate", { selectedTypes: ["shirt"], lockedItems: [nestedIds] }, "lockedItems"],
      ["/api/generator/generate", { selectedTypes: ["shirt"], excludedItems: [nestedIds] }, "excludedItems"],
    ]) {
      const response = await request(path, { method: "POST", cookie, json });
      assert.equal(response.status, 400, `${path} must reject ${JSON.stringify(json)}`);
      assert.ok(response.data.errors.some((error) => error.path === `${field}[0]`));
    }
  }
});

test("generator requests reject non-string clothing types", async () => {
  const { cookie } = await createAccount("invalid-selected-types");

  for (const type of [["shirt"], ["shirt", "pants"], [], null, 42, true, {}]) {
    const response = await request("/api/generator/generate", {
      method: "POST",
      cookie,
      json: { selectedTypes: [type] },
    });
    assert.equal(response.status, 400, `Must reject clothing type ${JSON.stringify(type)}`);
    assert.ok(response.data.errors.some((error) => (
      error.path === "selectedTypes[0]"
      && error.msg === "Each selected type must be a string"
    )));
  }

  const response = await request("/api/generator/generate", {
    method: "POST",
    cookie,
    json: { selectedTypes: ["shirt", "pants"] },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.deepEqual(response.data.outfit.map((item) => item.type), ["shirt", "pants"]);
});

test("generator requests reject non-scalar accessory counts", async () => {
  const { cookie } = await createAccount("invalid-accessory-counts");

  for (const accessoryCount of [[], [1], [1, 2], [[1]], null, true, {}]) {
    const response = await request("/api/generator/generate", {
      method: "POST", cookie, json: { selectedTypes: [], accessoryCount },
    });
    assert.equal(response.status, 400, `Must reject accessory count ${JSON.stringify(accessoryCount)}`);
    assert.ok(response.data.errors.some((error) => error.path === "accessoryCount"));
  }

  for (const [accessoryCount, expectedCount] of [[0, 0], [1, 1], [5, 2], ["2", 2]]) {
    const response = await request("/api/generator/generate", {
      method: "POST", cookie, json: { selectedTypes: [], accessoryCount },
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.outfit.length, expectedCount);
    assert.ok(response.data.outfit.every((item) => item.type === "accessory"));
  }
});

test("new wardrobes contain the shipped starter catalog with uncached private responses", async () => {
  const { cookie: aliceCookie } = await createAccount("alice");
  const response = await request("/api/clothing/inventory", { cookie: aliceCookie });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-cache"), "MISS");
  assert.equal(response.data.items.length, 14);
  assert.deepEqual(
    response.data.items.map(({ name, color, imageLink }) => ({ name, color, image: imageLink })).sort((a, b) => a.name.localeCompare(b.name)),
    Object.values(previewClothingItems).flat().sort((a, b) => a.name.localeCompare(b.name)),
  );
  assert.deepEqual(
    Object.fromEntries(["shirt", "jacket", "pants", "shoes", "accessory", "hat"].map((type) => [type, response.data.items.filter((item) => item.type === type).length])),
    { shirt: 3, jacket: 3, pants: 3, shoes: 3, accessory: 2, hat: 0 },
  );
  assert.ok(response.data.items.every((item) => item.isFavorited === false));
});

test("clothing creation and favorites validate input and deletion updates saved outfits", async () => {
  const { cookie: aliceCookie, user: alice } = await createAccount("alice");
  let response = await request("/api/clothing", {
    method: "POST",
    cookie: aliceCookie,
    json: {
      type: "shirt",
      color: "black",
      name: "Bad URL",
      imageLink: "not-a-url",
    },
  });
  assert.equal(response.status, 400);

  response = await request("/api/clothing", {
    method: "POST",
    cookie: aliceCookie,
    json: {
      type: "shirt",
      color: "black",
      name: "  Clean tee  ",
      imageLink: "https://example.com/tee.png",
    },
  });
  assert.equal(response.status, 201);
  assert.equal(response.data.item.name, "Clean tee");
  const newItemId = response.data.item._id;

  response = await request("/api/clothing/not-an-id/favorite", {
    method: "PATCH",
    cookie: aliceCookie,
    json: { isFavorited: true },
  });
  assert.equal(response.status, 400);

  response = await request(`/api/clothing/${newItemId}/favorite`, {
    method: "PATCH",
    cookie: aliceCookie,
    json: { isFavorited: "true" },
  });
  assert.equal(response.status, 400);

  response = await request(`/api/clothing/${newItemId}/favorite`, {
    method: "PATCH",
    cookie: aliceCookie,
    json: { isFavorited: true },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.item.isFavorited, true);
  const { cookie: bobCookie } = await createAccount("bob");
  response = await request(`/api/clothing/${newItemId}/favorite`, {
    method: "PATCH", cookie: bobCookie, json: { isFavorited: true },
  });
  assert.equal(response.status, 403);

  const outfit = await request("/api/outfits", {
    method: "POST", cookie: aliceCookie,
    json: { name: "Everyday", clothingItems: [newItemId, asId(alice.inventory[0])] },
  });
  assert.equal(outfit.status, 201);

  response = await request(`/api/clothing/${newItemId}`, { method: "DELETE", cookie: bobCookie });
  assert.equal(response.status, 403);
  response = await request(`/api/clothing/${newItemId}`, { method: "DELETE", cookie: aliceCookie });
  assert.equal(response.status, 204);
  assert.equal(clothingItems.has(newItemId), false);
  response = await request("/api/outfits", { cookie: aliceCookie });
  assert.equal(response.data.outfits[0].clothingItems.length, 1);
});

test("favorite requests only save clothing and outfits when the value changes", async (t) => {
  const { cookie, user } = await createAccount("repeat-favorites");
  const itemId = asId(user.inventory[0]);
  const saved = await request("/api/outfits", {
    method: "POST", cookie, json: { name: "Everyday", clothingItems: [itemId] },
  });
  assert.equal(saved.status, 201);
  const outfitId = saved.data.outfit._id;

  for (const [path, field, record] of [
    [`/api/clothing/${itemId}/favorite`, "item", clothingItems.get(itemId)],
    [`/api/outfits/${outfitId}/favorite`, "outfit", outfits.get(outfitId)],
  ]) {
    const save = t.mock.method(record, "save");
    for (const [isFavorited, expectedSaves] of [[false, 0], [true, 1], [true, 1], [false, 2]]) {
      const response = await request(path, { method: "PATCH", cookie, json: { isFavorited } });
      assert.equal(response.status, 200);
      assert.equal(response.data[field].isFavorited, isFavorited);
      assert.equal(save.mock.callCount(), expectedSaves, path);
    }
  }
});

test("renaming clothing and outfits only saves when the trimmed name changes", async (t) => {
  const { cookie, user } = await createAccount("repeat-renames");
  const itemId = asId(user.inventory[0]);
  const saved = await request("/api/outfits", {
    method: "POST", cookie, json: { name: "Everyday", clothingItems: [itemId] },
  });
  assert.equal(saved.status, 201);
  const outfitId = saved.data.outfit._id;

  for (const [path, field, record] of [
    [`/api/clothing/${itemId}/name`, "item", clothingItems.get(itemId)],
    [`/api/outfits/${outfitId}/name`, "outfit", outfits.get(outfitId)],
  ]) {
    const save = t.mock.method(record, "save");
    for (const [name, expectedSaves] of [[record.name, 0], ["Weekend", 1], ["  Weekend  ", 1]]) {
      const response = await request(path, { method: "PATCH", cookie, json: { name } });
      assert.equal(response.status, 200);
      assert.equal(response.data[field].name, name.trim());
      assert.equal(save.mock.callCount(), expectedSaves, path);
    }
  }
});

test("updates return JSON errors for missing clothing and outfit records", async () => {
  const { cookie, user } = await createAccount("missing-records");
  const itemId = asId(user.inventory[0]);
  const saved = await request("/api/outfits", {
    method: "POST", cookie, json: { name: "Everyday", clothingItems: [itemId] },
  });
  assert.equal(saved.status, 201);
  const outfitId = saved.data.outfit._id;

  // The user's wardrobe still references both missing records.
  clothingItems.delete(itemId);
  outfits.delete(outfitId);
  for (const [resource, message] of [
    [`/api/clothing/${itemId}`, "Clothing item not found."],
    [`/api/outfits/${outfitId}`, "Outfit not found."],
  ]) {
    for (const [field, json] of [["name", { name: "Weekend" }], ["favorite", { isFavorited: true }]]) {
      const response = await request(`${resource}/${field}`, { method: "PATCH", cookie, json });
      assert.equal(response.status, 404);
      assert.deepEqual(response.data, { error: message });
    }
  }
});

test("owners can rename clothing in their inventory and saved outfits", async () => {
  const { cookie, user } = await createAccount("owner");
  const { cookie: otherCookie } = await createAccount("other");
  const itemId = asId(user.inventory[0]);
  const path = `/api/clothing/${itemId}/name`;
  const outfit = await request("/api/outfits", {
    method: "POST", cookie, json: { name: "Everyday", clothingItems: [itemId] },
  });
  assert.equal(outfit.status, 201);

  const rename = (session, json) => request(path, { method: "PATCH", cookie: session, json });
  assert.equal((await rename(undefined, { name: "Another name" })).status, 401);
  assert.equal((await rename(otherCookie, { name: "Another name" })).status, 403);
  for (const name of [undefined, "   ", "x".repeat(101), 123, ["Tee"]]) {
    assert.equal((await rename(cookie, { name })).status, 400);
  }

  const renamed = await rename(cookie, { name: "  Weekend tee  ", isFavorited: true });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.item.name, "Weekend tee");
  assert.equal(renamed.data.item.isFavorited, false);

  const inventory = await request("/api/clothing/inventory", { cookie });
  assert.equal(inventory.data.items.find((item) => item._id === itemId).name, "Weekend tee");
  const saved = await request("/api/outfits", { cookie });
  assert.equal(saved.data.outfits[0].clothingItems[0].name, "Weekend tee");
});

test("outfit creation treats a missing inventory as empty", async () => {
  const { cookie, user } = await createAccount("missing-inventory");
  const itemId = asId(user.inventory[0]);
  user.inventory = undefined;

  const response = await request("/api/outfits", {
    method: "POST", cookie, json: { name: "Everyday", clothingItems: [itemId] },
  });
  assert.equal(response.status, 403);
  assert.equal(outfits.size, 0);
});

test("outfits validate item ownership and allow only their owner to favorite, rename, or delete them", async () => {
  const { cookie: aliceCookie, user: alice } = await createAccount("alice");
  const { cookie: bobCookie, user: bob } = await createAccount("bob");
  const newItemId = asId(alice.inventory[0]);
  const firstDefaultItemId = asId(alice.inventory[1]);
  const bobItemId = asId(bob.inventory[0]);
  let response = await request("/api/outfits", {
    method: "POST",
    cookie: aliceCookie,
    json: { name: "Duplicate", clothingItems: [newItemId, newItemId] },
  });
  assert.equal(response.status, 400);

  response = await request("/api/outfits", {
    method: "POST",
    cookie: aliceCookie,
    json: { name: "Mixed-case duplicate", clothingItems: [newItemId, newItemId.toUpperCase()] },
  });
  assert.equal(response.status, 400);

  response = await request("/api/outfits", {
    method: "POST",
    cookie: aliceCookie,
    json: { name: "Uppercase ID", clothingItems: [newItemId.toUpperCase()] },
  });
  assert.equal(response.status, 201);
  assert.equal(response.data.outfit.clothingItems[0], newItemId);
  response = await request(`/api/outfits/${response.data.outfit._id}`, {
    method: "DELETE",
    cookie: aliceCookie,
  });
  assert.equal(response.status, 204);

  for (const clothingItems of [[bobItemId], [newItemId, bobItemId]]) {
    response = await request("/api/outfits", {
      method: "POST",
      cookie: aliceCookie,
      json: { name: "Not mine", clothingItems },
    });
    assert.equal(response.status, 403);
    assert.equal(outfits.size, 0);
  }

  response = await request("/api/outfits", {
    method: "POST",
    cookie: aliceCookie,
    json: { name: "  Everyday  ", clothingItems: [newItemId, firstDefaultItemId] },
  });
  assert.equal(response.status, 201);
  assert.equal(response.data.outfit.name, "Everyday");
  const outfitId = response.data.outfit._id;

  response = await request("/api/outfits", { cookie: aliceCookie });
  assert.equal(response.status, 200);
  assert.equal(response.data.outfits.length, 1);
  assert.equal(response.data.outfits[0].clothingItems.length, 2);

  response = await request(`/api/outfits/${outfitId}/favorite`, {
    method: "PATCH",
    cookie: bobCookie,
    json: { isFavorited: true },
  });
  assert.equal(response.status, 403);

  response = await request(`/api/outfits/${outfitId}/favorite`, {
    method: "PATCH",
    cookie: aliceCookie,
    json: { isFavorited: true },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.outfit.isFavorited, true);

  response = await request(`/api/outfits/${outfitId}/name`, {
    method: "PATCH",
    json: { name: "Unauthorized" },
  });
  assert.equal(response.status, 401);

  response = await request(`/api/outfits/${outfitId}/name`, {
    method: "PATCH",
    cookie: bobCookie,
    json: { name: "Not my outfit" },
  });
  assert.equal(response.status, 403);

  response = await request("/api/outfits/invalid-id/name", {
    method: "PATCH",
    cookie: aliceCookie,
    json: { name: "Invalid ID" },
  });
  assert.equal(response.status, 400);

  for (const json of [{}, { name: "   " }, { name: "x".repeat(101) }, { name: 123 }, { name: ["Invalid"] }]) {
    response = await request(`/api/outfits/${outfitId}/name`, {
      method: "PATCH",
      cookie: aliceCookie,
      json,
    });
    assert.equal(response.status, 400);
  }

  response = await request(`/api/outfits/${outfitId}/name`, {
    method: "PATCH",
    cookie: aliceCookie,
    json: { name: "  Weekend fit  ", clothingItems: [], isFavorited: false },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.outfit.name, "Weekend fit");
  assert.equal(response.data.outfit.isFavorited, true);
  assert.equal(response.data.outfit.clothingItems.length, 2);

  response = await request("/api/outfits", { cookie: aliceCookie });
  assert.equal(response.data.outfits[0].name, "Weekend fit");
  response = await request(`/api/outfits/${outfitId}`, { method: "DELETE", cookie: bobCookie });
  assert.equal(response.status, 403);
  response = await request(`/api/outfits/${outfitId}`, { method: "DELETE", cookie: aliceCookie });
  assert.equal(response.status, 204);
  assert.equal(outfits.has(outfitId), false);
});

test("generator requests validate type selections and accessory counts and honor item locks", async () => {
  const { cookie: aliceCookie, user: alice } = await createAccount("alice");
  const newItemId = asId(alice.inventory[0]);
  let response = await request("/api/generator/generate", {
    method: "POST",
    cookie: aliceCookie,
    json: { selectedTypes: "shirt" },
  });
  assert.equal(response.status, 400);

  response = await request("/api/generator/generate", {
    method: "POST",
    cookie: aliceCookie,
    json: { selectedTypes: ["shirt"], accessoryCount: 6 },
  });
  assert.equal(response.status, 400);

  response = await request("/api/generator/generate", {
    method: "POST",
    cookie: aliceCookie,
    json: { selectedTypes: ["shirt"], lockedItems: [newItemId], accessoryCount: 0 },
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.equal(response.data.outfit[0]._id, newItemId);
});
