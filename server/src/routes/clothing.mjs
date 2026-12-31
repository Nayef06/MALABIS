import { Router } from "express";
import { ClothingItem } from "../models/clothingItem.mjs";
import { Outfit } from "../models/outfit.mjs";
import {
  clothingItemValidationSchema,
  favoriteValidationSchema,
  renameValidationSchema,
  resourceIdValidationSchema,
  validateInventoryIds,
} from "../utils/validationSchemas.mjs";
import { checkSchema } from "express-validator";
import { User } from "../models/user.mjs";
import multer from "multer";
import { deleteCloudinaryImages, uploadToCloudinary } from "../utils/cloudinary.mjs";
import {
  asyncHandler,
  requireAuthentication,
  validateRequest,
  rateLimit,
  reserveUpload,
  belowCollectionLimit,
  MAX_INVENTORY_ITEMS,
} from "../utils/helpers.mjs";
import {
  getUserInventory,
  sendCollection,
  invalidateInventory,
  invalidateUserData,
} from "../services/userData.mjs";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 6,
    fieldSize: 2048,
    fieldNameSize: 64,
    parts: 7,
  },
  fileFilter: (_req, file, callback) => {
    const isImage = file.mimetype?.startsWith("image/");
    callback(isImage ? null : new Error("Only image files are allowed"), isImage);
  },
});

const validateItem = checkSchema(clothingItemValidationSchema);
const validateUploadedItem = checkSchema(Object.fromEntries(
  Object.entries(clothingItemValidationSchema).filter(([field]) => field !== "imageLink"),
));

async function uploadTrackedImage(req, res) {
  try {
    const result = await uploadToCloudinary(req.file, req.body.removeBackground === "true");
    if (!result.success) {
      res.status(502).json({ error: "Could not upload this image. Please try another photo or try again later." });
      return null;
    }

    try {
      const owner = await User.findOneAndUpdate({
        _id: req.user._id,
        deletingAccount: { $ne: true },
        "uploadReservations._id": req.uploadReservation,
      }, {
        $addToSet: { uploadedImageIds: result.publicId },
        $pull: { uploadReservations: { _id: req.uploadReservation } },
      }, { projection: { _id: 1 }, lean: true });
      if (!owner) {
        const error = new Error("Authentication required.");
        error.status = 401;
        throw error;
      }
      // Tracking the image also released its reservation.
      req.uploadReservation = null;
    } catch (error) {
      await deleteCloudinaryImages([result.publicId]).catch((cleanupError) => {
        console.error("Could not clean up untracked image:", cleanupError);
      });
      throw error;
    }

    return result;
  } finally {
    await req.releaseUpload?.();
  }
}

const limitUploads = [
  rateLimit("uploads-ip", 200, 60 * 60 * 1000),
  rateLimit("uploads-user", 60, 60 * 60 * 1000, (req) => String(req.user._id)),
  reserveUpload,
];

async function discardUploadedImage(userId, publicId) {
  try {
    await deleteCloudinaryImages([publicId]);
    await User.findByIdAndUpdate(userId, { $pull: { uploadedImageIds: publicId } });
  } catch (error) {
    // Keep the tracked ID when the provider is unavailable so account cleanup can retry.
    console.error("Could not clean up failed item upload:", error);
  }
}

router.get(
  "/api/clothing",
  requireAuthentication,
  asyncHandler(async (req, res) => {
    sendCollection(res, "inventory", await getUserInventory(req.user._id));
  }),
);

router.post(
  "/api/clothing",
  requireAuthentication,
  asyncHandler(async (req, res, next) => {
    if (req.user.inventory.length >= MAX_INVENTORY_ITEMS) {
      return res.status(409).json({ error: "Your closet is full. Remove an item before adding another." });
    }
    return next();
  }),
  ...limitUploads,
  upload.single("image"),
  asyncHandler(async (req, _res, next) => {
    await (req.file ? validateUploadedItem : validateItem).run(req);
    next();
  }),
  validateRequest,
  asyncHandler(async (req, res) => {
    const uploaded = req.file ? await uploadTrackedImage(req, res) : null;
    if (req.file && !uploaded) return;

    const newItem = new ClothingItem({
      type: req.body.type,
      color: req.body.color,
      name: req.body.name,
      imageLink: uploaded ? uploaded.url : req.body.imageLink,
    });

    let savedItem;
    try {
      savedItem = await newItem.save();

      const owner = await User.findOneAndUpdate(
        { _id: req.user._id, deletingAccount: { $ne: true }, $expr: belowCollectionLimit("inventory", MAX_INVENTORY_ITEMS) },
        { $push: { inventory: savedItem._id } },
        { projection: { _id: 1 }, lean: true },
      );
      if (!owner) {
        const active = await User.exists({ _id: req.user._id, deletingAccount: { $ne: true } });
        const error = new Error(active ? "Your closet is full." : "Authentication required.");
        error.status = active ? 409 : 401;
        throw error;
      }
    } catch (err) {
      await ClothingItem.findByIdAndDelete(newItem._id).catch((cleanupError) => {
        console.error("Could not clean up failed clothing item:", cleanupError);
      });
      await User.findByIdAndUpdate(req.user._id, {
        $pull: { inventory: newItem._id },
      }).catch((cleanupError) => {
        console.error("Could not clean up failed inventory entry:", cleanupError);
      });
      if (uploaded) await discardUploadedImage(req.user._id, uploaded.publicId);
      throw err;
    }

    await invalidateInventory(req.user._id);
    return res.status(201).json({ item: savedItem });
  }),
);

router.get(
  "/api/clothing/inventory",
  requireAuthentication,
  asyncHandler(async (req, res) => {
    sendCollection(res, "items", await getUserInventory(req.user._id));
  }),
);

async function removeClothing(userId, ids) {
  const requested = [...new Set(ids.map(id => id.toLowerCase()))];
  const owner = await User.findOneAndUpdate(
    { _id: userId, inventory: { $in: requested } },
    { $pull: { inventory: { $in: requested } } },
    { returnDocument: "before", projection: { inventory: 1, outfits: 1 }, lean: true },
  );
  if (!owner) return [];

  // Only delete IDs that were actually in this closet at the atomic pull.
  const owned = new Set(owner.inventory.map(String));
  const removedIds = requested.filter(id => owned.has(id));
  try {
    await Promise.all([
      ClothingItem.deleteMany({ _id: { $in: removedIds } }),
      owner.outfits?.length > 0 && Outfit.updateMany(
        { _id: { $in: owner.outfits } },
        { $pull: { clothingItems: { $in: removedIds } } },
      ),
    ]);
  } finally {
    await invalidateUserData(userId);
  }
  return removedIds;
}

router.delete(
  "/api/clothing",
  requireAuthentication,
  validateInventoryIds("itemIds"),
  asyncHandler(async (req, res) => {
    const removedIds = await removeClothing(req.user._id, req.body.itemIds);
    if (!removedIds.length) {
      return res.status(403).json({ error: "Not authorized to delete these items." });
    }
    return res.json({ removedIds });
  }),
);

router.delete(
  "/api/clothing/:id",
  requireAuthentication,
  checkSchema(resourceIdValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const removedIds = await removeClothing(req.user._id, [req.params.id]);
    if (!removedIds.length) {
      return res.status(403).json({ error: "Not authorized to delete this item." });
    }
    return res.sendStatus(204);
  }),
);

router.patch(
  "/api/clothing/:id/name",
  requireAuthentication,
  checkSchema(renameValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const ownsItem = await User.exists({ _id: req.user._id, inventory: id });
    if (!ownsItem) {
      return res.status(403).json({ error: "Not authorized to rename this item." });
    }

    const item = await ClothingItem.findById(id);
    if (!item) return res.status(404).json({ error: "Clothing item not found." });
    if (item.name === req.body.name) return res.json({ item });

    item.name = req.body.name;
    await item.save();
    await invalidateUserData(req.user._id);
    return res.json({ item });
  }),
);

router.patch(
  "/api/clothing/:id/favorite",
  requireAuthentication,
  checkSchema(favoriteValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const itemId = req.params.id;
    const ownsItem = await User.exists({ _id: req.user._id, inventory: itemId });
    if (!ownsItem) {
      return res.status(403).json({ error: "Not authorized to favorite this item." });
    }

    const item = await ClothingItem.findById(itemId);
    if (!item) return res.status(404).json({ error: "Clothing item not found." });
    if (item.isFavorited === req.body.isFavorited) return res.json({ item });

    item.isFavorited = req.body.isFavorited;
    await item.save();
    await invalidateUserData(req.user._id);
    return res.json({ item });
  }),
);

router.post(
  "/api/clothing/upload",
  requireAuthentication,
  ...limitUploads,
  upload.single("image"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    const uploadResult = await uploadTrackedImage(req, res);
    if (!uploadResult) return;

    return res.json({
      success: true,
      imageUrl: uploadResult.url,
      publicId: uploadResult.publicId,
    });
  }),
);

export default router;
