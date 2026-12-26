import { Router } from "express";
import { checkSchema } from "express-validator";
import { getUserInventory } from "../services/userData.mjs";
import { generatorValidationSchema, validateInventoryIds } from "../utils/validationSchemas.mjs";
import {
  asyncHandler,
  requireAuthentication,
  validateRequest,
} from "../utils/helpers.mjs";

const router = Router();

const ITEM_ORDER = ["hat", "jacket", "shirt", "pants", "shoes"];

export function generateOutfit(
  inventory,
  { selectedTypes, lockedItems = [], excludedItems = [], accessoryCount = 0 },
  random = Math.random,
) {
  const selectedTypeSet = new Set(selectedTypes);
  if (accessoryCount > 0) selectedTypeSet.add("accessory");
  const lockedItemIds = new Set(lockedItems.map((itemId) => itemId.toLowerCase()));
  const excludedItemIds = new Set(excludedItems.map((itemId) => itemId.toLowerCase()));
  const availableByType = {};
  const lockedItemsData = [];
  for (const item of inventory) {
    if (!selectedTypeSet.has(item.type)) continue;
    if (lockedItemIds.size || excludedItemIds.size) {
      const itemId = String(item._id);
      if (excludedItemIds.has(itemId)) continue;
      if (lockedItemIds.has(itemId)) {
        lockedItemsData.push(item);
        continue;
      }
    }
    (availableByType[item.type] ??= []).push(item);
  }
  const outfit = [];
  const missingTypes = [];

  for (const type of ITEM_ORDER) {
    if (!selectedTypeSet.has(type)) continue;

    const lockedItem = lockedItemsData.find((item) => item.type === type);
    if (lockedItem) {
      outfit.push(lockedItem);
      continue;
    }

    const availableItems = availableByType[type] ?? [];
    if (availableItems.length === 0) {
      missingTypes.push(type);
      continue;
    }

    outfit.push(availableItems[Math.floor(random() * availableItems.length)]);
  }

  if (accessoryCount > 0) {
    const lockedAccessories = lockedItemsData.filter(
      (item) => item.type === "accessory",
    ).slice(0, accessoryCount);
    outfit.push(...lockedAccessories);

    const availableAccessories = availableByType.accessory ?? [];
    const remaining = Math.min(
      accessoryCount - lockedAccessories.length,
      availableAccessories.length,
    );
    if (lockedAccessories.length + remaining < accessoryCount) {
      missingTypes.push("accessory");
    }

    for (let i = 0; i < remaining; i += 1) {
      const randomIndex = Math.floor(random() * availableAccessories.length);
      outfit.push(...availableAccessories.splice(randomIndex, 1));
    }
  }

  return {
    outfit,
    missingTypes,
    success: outfit.length > 0,
  };
}

router.post(
  "/api/generator/generate",
  requireAuthentication,
  validateInventoryIds("excludedItems", { optional: true }),
  checkSchema(generatorValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { data: inventory } = await getUserInventory(req.user._id);
    res.json(generateOutfit(inventory, req.body));
  }),
);

export default router;
