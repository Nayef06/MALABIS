import { Router } from "express";
import { checkSchema } from "express-validator";
import { Outfit } from "../models/outfit.mjs";
import { User } from "../models/user.mjs";
import {
  favoriteValidationSchema,
  outfitValidationSchema,
  renameValidationSchema,
  resourceIdValidationSchema,
} from "../utils/validationSchemas.mjs";
import {
  asyncHandler,
  requireAuthentication,
  validateRequest,
  belowCollectionLimit,
  MAX_OUTFITS,
  rateLimit,
} from "../utils/helpers.mjs";
import { getUserOutfits, invalidateOutfits, sendCollection } from "../services/userData.mjs";

const router = Router();

router.get(
  "/api/outfits",
  requireAuthentication,
  asyncHandler(async (req, res) => {
    sendCollection(res, "outfits", await getUserOutfits(req.user._id));
  }),
);

router.post(
  "/api/outfits",
  requireAuthentication,
  rateLimit("outfit-create", 100, 60 * 60 * 1000, (req) => String(req.user._id)),
  checkSchema(outfitValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { name, clothingItems } = req.body;
    if (req.user.outfits.length >= MAX_OUTFITS) {
      return res.status(409).json({ error: "Your saved outfits are full. Remove an outfit before adding another." });
    }
    const normalizedItemIds = clothingItems.map((itemId) => itemId.toLowerCase());
    const uniqueItemIds = new Set(normalizedItemIds);
    if (uniqueItemIds.size !== clothingItems.length) {
      return res.status(400).json({
        error: "An outfit cannot contain duplicate items.",
      });
    }

    const user = await User.findById(req.user._id).select("inventory").lean();
    if (!user) {
      return res.status(401).json({ error: "Authentication required." });
    }

    const inventoryIds = new Set((user.inventory ?? []).map(String));
    if (normalizedItemIds.some((itemId) => !inventoryIds.has(itemId))) {
      return res.status(403).json({
        error: "An outfit can only contain items from your inventory.",
      });
    }

    const newOutfit = new Outfit({
      name,
      clothingItems: normalizedItemIds,
      isFavorited: false,
    });

    let savedOutfit;
    try {
      savedOutfit = await newOutfit.save();
      const owner = await User.findOneAndUpdate(
        { _id: req.user._id, deletingAccount: { $ne: true }, $expr: belowCollectionLimit("outfits", MAX_OUTFITS) },
        { $push: { outfits: savedOutfit._id } },
        { projection: { _id: 1 }, lean: true },
      );
      if (!owner) {
        await Outfit.findByIdAndDelete(savedOutfit._id);
        const active = await User.exists({ _id: req.user._id, deletingAccount: { $ne: true } });
        return res.status(active ? 409 : 401).json({ error: active ? "Your saved outfits are full." : "Authentication required." });
      }

      await invalidateOutfits(req.user._id);
      return res.status(201).json({ outfit: savedOutfit });
    } catch (error) {
      if (savedOutfit) {
        await Outfit.findByIdAndDelete(savedOutfit._id).catch(() => {});
      }
      throw error;
    }
  }),
);

router.patch(
  "/api/outfits/:id/name",
  requireAuthentication,
  checkSchema(renameValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const ownsOutfit = await User.exists({ _id: req.user._id, outfits: id });
    if (!ownsOutfit) {
      return res.status(403).json({ error: "Not authorized to update this outfit." });
    }
    const outfit = await Outfit.findById(id);
    if (!outfit) return res.status(404).json({ error: "Outfit not found." });
    if (outfit.name === req.body.name) return res.json({ outfit });

    outfit.name = req.body.name;
    await outfit.save();
    await invalidateOutfits(req.user._id);
    return res.json({ outfit });
  }),
);

router.patch(
  "/api/outfits/:id/favorite",
  requireAuthentication,
  checkSchema(favoriteValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const ownsOutfit = await User.exists({ _id: req.user._id, outfits: id });
    if (!ownsOutfit) {
      return res.status(403).json({ error: "Not authorized to update this outfit." });
    }
    const outfit = await Outfit.findById(id);
    if (!outfit) return res.status(404).json({ error: "Outfit not found." });
    if (outfit.isFavorited === req.body.isFavorited) return res.json({ outfit });

    outfit.isFavorited = req.body.isFavorited;
    await outfit.save();
    await invalidateOutfits(req.user._id);
    return res.json({ outfit });
  }),
);

router.delete(
  "/api/outfits/:id",
  requireAuthentication,
  checkSchema(resourceIdValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const owner = await User.findOneAndUpdate(
      { _id: req.user._id, outfits: id },
      { $pull: { outfits: id } },
      { projection: { _id: 1 }, lean: true },
    );
    if (!owner) {
      return res.status(403).json({ error: "Not authorized to delete this outfit." });
    }
    await Outfit.findByIdAndDelete(id);
    await invalidateOutfits(req.user._id);
    return res.sendStatus(204);
  }),
);

export default router;
