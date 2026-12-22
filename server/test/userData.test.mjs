import assert from "node:assert/strict";
import test from "node:test";
import { User } from "../src/models/user.mjs";
import { getUserInventory, getUserOutfits, invalidateInventory } from "../src/services/userData.mjs";
import { deferred } from "../test-support/fixtures.mjs";

function mockLoads(t) {
  const loads = [];
  t.mock.method(User, "findById", id => ({
    select() { return this; },
    populate() { return this; },
    lean() {
      const load = deferred();
      loads.push({ id, ...load });
      return load.promise;
    },
  }));
  return loads;
}

test("only simultaneous reads of the same account and collection share a load", async t => {
  const loads = mockLoads(t);
  const first = getUserInventory("one");
  const same = getUserInventory("one");
  const other = getUserInventory("two");
  const outfits = getUserOutfits("one");
  await new Promise(setImmediate);
  assert.deepEqual(loads.map(load => load.id), ["one", "two", "one"]);
  loads[0].resolve({ inventory: ["first"] });
  loads[1].resolve({ inventory: ["second"] });
  loads[2].resolve({ outfits: ["look"] });
  assert.deepEqual((await first).data, ["first"]);
  assert.deepEqual((await same).data, ["first"]);
  assert.deepEqual((await other).data, ["second"]);
  assert.deepEqual((await outfits).data, ["look"]);
});

test("invalidation detaches an old read and its completion cannot clear a newer read", async t => {
  const loads = mockLoads(t);
  const first = getUserInventory("one");
  await new Promise(setImmediate);
  await invalidateInventory("one");
  const next = getUserInventory("one");
  await new Promise(setImmediate);
  loads[0].resolve({ inventory: ["old"] });
  await first;
  assert.equal(getUserInventory("one"), next);
  loads[1].resolve({ inventory: ["new"] });
  assert.deepEqual((await next).data, ["new"]);
});

test("a failed load does not poison later reads", async t => {
  const find = t.mock.method(User, "findById", () => { throw new Error("unavailable"); });
  await assert.rejects(getUserInventory("one"), /unavailable/);
  await assert.rejects(getUserInventory("one"), /unavailable/);
  assert.equal(find.mock.callCount(), 2);
});
