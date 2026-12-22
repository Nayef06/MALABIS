import { User, RequestBudget } from "../src/models/user.mjs";
import { ClothingItem } from "../src/models/clothingItem.mjs";
import { Outfit } from "../src/models/outfit.mjs";
import { asId } from "./fixtures.mjs";

// Only the model operations exercised by the API are implemented here.
export function createModelDoubles() {
  const users = new Map();
  const clothingItems = new Map();
  const outfits = new Map();
  const budgets = new Map();
  const restorations = [];

  function replace(target, property, replacement) {
    restorations.push([target, property, target[property]]);
    target[property] = replacement;
  }

  function includesId(values, value) {
    if (value?.$in) return value.$in.some(id => includesId(values, id));
    const targetId = asId(value);
    return values.some((entry) => asId(entry) === targetId);
  }

  function plain(document) {
    return document?.toObject ? document.toObject() : document;
  }

  function populatedUser(document, populate) {
    if (!document) return null;

    const result = plain(document);
    if (populate === "inventory") {
      result.inventory = document.inventory
        .map((id) => clothingItems.get(asId(id)))
        .filter(Boolean)
        .map(plain);
    }

    if (populate?.path === "outfits") {
      result.outfits = document.outfits
        .map((id) => outfits.get(asId(id)))
        .filter(Boolean)
        .map((outfit) => ({
          ...plain(outfit),
          clothingItems: outfit.clothingItems
            .map((id) => clothingItems.get(asId(id)))
            .filter(Boolean)
            .map(plain),
        }));
    }

    return result;
  }

  class FakeQuery {
    constructor(getValue) {
      this.getValue = getValue;
      this.populateValue = null;
    }

    populate(value) {
      this.populateValue = value;
      return this;
    }

    select() {
      return this;
    }

    lean() {
      const value = this.getValue();
      if (Array.isArray(value)) {
        return Promise.resolve(
          value.map((entry) => populatedUser(entry, this.populateValue)),
        );
      }
      return Promise.resolve(populatedUser(value, this.populateValue));
    }

    then(resolve, reject) {
      return Promise.resolve(this.getValue()).then(resolve, reject);
    }
  }

  function applyUserUpdate(user, update) {
    for (const [field, amount] of Object.entries(update.$inc ?? {})) user[field] = (user[field] ?? 0) + amount;
    if (update.$push?.uploadReservations) user.uploadReservations.push(update.$push.uploadReservations);
    if (update.$pull?.uploadReservations) {
      const condition = update.$pull.uploadReservations;
      user.uploadReservations = user.uploadReservations.filter((entry) => (
        condition._id ? entry._id !== condition._id : !(entry.expiresAt <= condition.expiresAt.$lte)
      ));
    }
    if (update.$push?.inventory) user.inventory.push(update.$push.inventory);
    if (update.$push?.outfits) user.outfits.push(update.$push.outfits);
    if (update.$addToSet?.uploadedImageIds && !user.uploadedImageIds.includes(update.$addToSet.uploadedImageIds)) {
      user.uploadedImageIds.push(update.$addToSet.uploadedImageIds);
    }
    if (update.$pull?.uploadedImageIds) {
      user.uploadedImageIds = user.uploadedImageIds.filter(
        (id) => id !== update.$pull.uploadedImageIds,
      );
    }
    if (update.$pull?.inventory) {
      const ids = new Set((update.$pull.inventory.$in ?? [update.$pull.inventory]).map(asId));
      user.inventory = user.inventory.filter(id => !ids.has(asId(id)));
    }
    if (update.$pull?.outfits) {
      user.outfits = user.outfits.filter(
        (id) => asId(id) !== asId(update.$pull.outfits),
      );
    }

    const directUpdate = Object.fromEntries(
      Object.entries(update).filter(([key]) => !key.startsWith("$")),
    );
    user.set({ ...update.$set, ...directUpdate });
  }

  function evaluateExpression(expression, user) {
    if (typeof expression === "string" && expression.startsWith("$")) return user[expression.slice(1)];
    if (Array.isArray(expression)) return expression.map((value) => evaluateExpression(value, user));
    if (expression && typeof expression === "object") {
      if (expression.$ifNull) {
        const values = evaluateExpression(expression.$ifNull, user);
        return values[0] ?? values[1];
      }
      if (expression.$size) return evaluateExpression(expression.$size, user).length;
      if (expression.$add) return evaluateExpression(expression.$add, user).reduce((a, b) => a + b, 0);
      if (expression.$lt) {
        const [a, b] = evaluateExpression(expression.$lt, user);
        return a < b;
      }
    }
    return expression;
  }

  function installModelDoubles() {
    replace(RequestBudget, "findOneAndUpdate", async (query, update, options) => {
      let budget = budgets.get(query._id);
      if (!budget && !options?.upsert) return null;
      budget ??= { count: 0, ...update.$setOnInsert };
      budget.count += update.$inc.count;
      budgets.set(query._id, budget);
      return { ...budget };
    });
    replace(User.prototype, "save", async function saveUser() {
      users.set(asId(this), this);
      return this;
    });
    replace(User, "findById", (id) => (
      new FakeQuery(() => users.get(asId(id)) ?? null)
    ));
    replace(User, "findOne", (query) => new FakeQuery(() => {
      if (query.username !== undefined) {
        return [...users.values()].find(
          (user) => user.username === query.username,
        ) ?? null;
      }
      return [...users.values()].find((user) => (
        (!query._id || asId(user) === asId(query._id))
        && (!query.inventory || includesId(user.inventory, query.inventory))
        && (!query.outfits || includesId(user.outfits, query.outfits))
      )) ?? null;
    }));
    replace(User, "exists", async (query) => {
      const user = users.get(asId(query._id));
      if (!user) return null;
      if (query.deletingAccount?.$ne === true && user.deletingAccount) return null;
      if (query.inventory && !includesId(user.inventory, query.inventory)) return null;
      if (query.outfits && !includesId(user.outfits, query.outfits)) return null;
      return { _id: user._id };
    });
    replace(User, "findByIdAndUpdate", async (id, update) => {
      const user = users.get(asId(id));
      if (!user) return null;
      applyUserUpdate(user, update);
      users.set(asId(user), user);
      return user;
    });
    replace(User, "findByIdAndDelete", async (id) => {
      const user = users.get(asId(id)) ?? null;
      users.delete(asId(id));
      return user;
    });
    replace(User, "findOneAndUpdate", async (query, update, options) => {
      const user = users.get(asId(query._id));
      if (!user) return null;
      if (query.password && user.password !== query.password) return null;
      if (query.$expr && !evaluateExpression(query.$expr, user)) return null;
      if (query["uploadReservations._id"] && !user.uploadReservations.some((entry) => entry._id === query["uploadReservations._id"])) return null;
      if (query.deletingAccount?.$ne === true && user.deletingAccount) return null;
      if (query.$or && user.deletingAccount
        && !(user.deletionStartedAt < query.$or[1].deletionStartedAt.$lt)) return null;
      if (query.inventory && !includesId(user.inventory, query.inventory)) return null;
      if (query.outfits && !includesId(user.outfits, query.outfits)) return null;
      const before = options?.returnDocument === "before" ? plain(user) : null;
      applyUserUpdate(user, update);
      users.set(asId(user), user);
      return before ?? user;
    });
    replace(ClothingItem.prototype, "save", async function saveClothingItem() {
      clothingItems.set(asId(this), this);
      return this;
    });
    replace(ClothingItem, "insertMany", async (items) => {
      const documents = items.map((item) => new ClothingItem(item));
      for (const document of documents) {
        clothingItems.set(asId(document), document);
      }
      return documents;
    });
    replace(ClothingItem, "findById", async (id) => (
      clothingItems.get(asId(id)) ?? null
    ));
    replace(ClothingItem, "findByIdAndDelete", async (id) => {
      const item = clothingItems.get(asId(id)) ?? null;
      clothingItems.delete(asId(id));
      return item;
    });
    replace(ClothingItem, "deleteMany", async (query) => {
      const matchingIds = new Set((query._id?.$in ?? []).map(asId));
      let deletedCount = 0;
      for (const id of matchingIds) {
        if (clothingItems.delete(id)) deletedCount += 1;
      }
      return { deletedCount };
    });

    replace(Outfit.prototype, "save", async function saveOutfit() {
      outfits.set(asId(this), this);
      return this;
    });
    replace(Outfit, "findById", async (id) => outfits.get(asId(id)) ?? null);
    replace(Outfit, "findByIdAndDelete", async (id) => {
      const outfit = outfits.get(asId(id)) ?? null;
      outfits.delete(asId(id));
      return outfit;
    });
    replace(Outfit, "deleteMany", async (query) => {
      const matchingIds = new Set((query._id?.$in ?? []).map(asId));
      let deletedCount = 0;
      for (const id of matchingIds) {
        if (outfits.delete(id)) deletedCount += 1;
      }
      return { deletedCount };
    });
    replace(Outfit, "updateMany", async (query, update) => {
      const matchingIds = new Set((query._id?.$in ?? []).map(asId));
      let modifiedCount = 0;
      for (const outfit of outfits.values()) {
        if (!matchingIds.has(asId(outfit))) continue;
        if (update.$pull?.clothingItems) {
          const ids = new Set(update.$pull.clothingItems.$in.map(asId));
          outfit.clothingItems = outfit.clothingItems.filter(id => !ids.has(asId(id)));
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    });
  }

  function reset() {
    users.clear();
    clothingItems.clear();
    outfits.clear();
    budgets.clear();
  }

  function restore() {
    for (const [target, property, original] of restorations.reverse()) {
      target[property] = original;
    }
    restorations.length = 0;
  }

  return { users, clothingItems, outfits, budgets, install: installModelDoubles, reset, restore };
}
