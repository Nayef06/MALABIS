import assert from "node:assert/strict";
import test from "node:test";
import { asId } from "../test-support/fixtures.mjs";
import { generateOutfit } from "../src/routes/generator.mjs";

test("outfit generation is deterministic, honors locks, and reports gaps", () => {
  const inventory = [
    { _id: "shirt-1", type: "shirt" },
    { _id: "shirt-2", type: "shirt" },
    { _id: "pants-1", type: "pants" },
    { _id: "accessory-1", type: "accessory" },
    { _id: "accessory-2", type: "accessory" },
  ];
  const result = generateOutfit(inventory, {
    selectedTypes: ["shirt", "pants", "shoes"],
    lockedItems: ["shirt-2", "accessory-2"],
    accessoryCount: 2,
  }, () => 0);

  assert.deepEqual(result.outfit.map((item) => item._id), [
    "shirt-2",
    "pants-1",
    "accessory-2",
    "accessory-1",
  ]);
  assert.deepEqual(result.missingTypes, ["shoes"]);
  assert.equal(result.success, true);

  assert.deepEqual(generateOutfit([], {
    selectedTypes: ["shirt"],
  }), {
    outfit: [],
    missingTypes: ["shirt"],
    success: false,
  });
});

test("generation honors clothing and accessory locks regardless of ID casing", () => {
  const inventory = [
    { _id: "abcdef0123456789abcdef01", type: "shirt" },
    { _id: "abcdef0123456789abcdef02", type: "shirt" },
    { _id: "abcdef0123456789abcdef03", type: "accessory" },
    { _id: "abcdef0123456789abcdef04", type: "accessory" },
  ];
  const lockedIds = [inventory[1]._id, inventory[3]._id];

  for (const lockedItems of [
    lockedIds,
    lockedIds.map((id) => id.toUpperCase()),
    lockedIds.map((id) => id.replaceAll("a", "A")),
  ]) {
    const result = generateOutfit(inventory, {
      selectedTypes: ["shirt"], lockedItems, accessoryCount: 1,
    }, () => 0);

    assert.deepEqual(result.outfit.map(asId), lockedIds);
  }
});

test("exclusions override locks, report unavailable pieces, and apply to one request", () => {
  const inventory = [
    { _id: "abcdef0123456789abcdef01", type: "shirt" },
    { _id: "abcdef0123456789abcdef02", type: "pants" },
    { _id: "abcdef0123456789abcdef03", type: "accessory" },
    { _id: "abcdef0123456789abcdef04", type: "accessory" },
  ];
  const recipe = { selectedTypes: ["shirt", "pants"], lockedItems: inventory.map(asId), accessoryCount: 2 };
  const excludedItems = [inventory[0], inventory[2]].map((item) => item._id.toUpperCase());
  for (const lockedItems of [[], recipe.lockedItems]) {
    assert.deepEqual(generateOutfit(inventory, { ...recipe, excludedItems, lockedItems }, () => 0), {
      outfit: [inventory[1], inventory[3]], missingTypes: ["shirt", "accessory"], success: true,
    });
  }
  assert.deepEqual(generateOutfit(inventory, { ...recipe, excludedItems: inventory.map(asId) }), {
    outfit: [], missingTypes: ["shirt", "pants", "accessory"], success: false,
  });
  assert.deepEqual(generateOutfit(inventory, recipe).outfit, inventory);
});

test("generation fills the requested accessory count without duplicates", () => {
  const inventory = Array.from({ length: 6 }, (_, index) => ({
    _id: `accessory-${index}`,
    type: "accessory",
  }));
  const originalInventory = structuredClone(inventory);

  for (let count = 0; count <= 5; count += 1) {
    for (const lockedItems of [[], ["accessory-5"], inventory.map(asId)]) {
      const { outfit, missingTypes } = generateOutfit(inventory, {
        selectedTypes: [], lockedItems, accessoryCount: count,
      }, () => 0);
      assert.equal(outfit.length, count);
      assert.deepEqual(missingTypes, []);
      assert.equal(new Set(outfit.map(asId)).size, count);
      if (count > 0 && lockedItems.length === 1) {
        assert.ok(outfit.some((item) => item._id === "accessory-5"));
      }
    }
  }

  const { outfit, missingTypes, success } = generateOutfit(inventory.slice(0, 2), {
    selectedTypes: [], lockedItems: ["accessory-0"], accessoryCount: 5,
  });
  assert.equal(outfit.length, 2);
  assert.deepEqual(missingTypes, ["accessory"]);
  assert.equal(success, true);
  assert.deepEqual(generateOutfit([], { selectedTypes: ["hat"], accessoryCount: 1 }), {
    outfit: [],
    missingTypes: ["hat", "accessory"],
    success: false,
  });
  assert.deepEqual(inventory, originalInventory);
});
