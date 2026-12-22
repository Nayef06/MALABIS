import { Router } from "express";
import { User } from "../models/user.mjs";
import {
  asyncHandler,
  hashPassword,
  requireAuthentication,
  validateRequest,
  rateLimit,
  sensitiveActionLimit,
  verifyCurrentPassword,
} from "../utils/helpers.mjs";
import {
  createUserValidationSchema,
  loginValidationSchema,
  profileValidationSchema,
} from "../utils/validationSchemas.mjs";
import passport from "passport";
import { checkSchema } from "express-validator";
import { createDefaultClothingItems } from "../utils/defaultClothing.mjs";
import { ClothingItem } from "../models/clothingItem.mjs";
import { Outfit } from "../models/outfit.mjs";
import { getUserInventory, getUserOutfits, invalidateUserData } from "../services/userData.mjs";
import { deleteCloudinaryImages } from "../utils/cloudinary.mjs";

const router = Router();

router.post(
  "/api/auth/login",
  rateLimit("login-ip", 100, 15 * 60 * 1000),
  rateLimit("login-account", 10, 15 * 60 * 1000, (req) => [req.ip, typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase().slice(0, 64) : ""]),
  checkSchema(loginValidationSchema),
  validateRequest,
  passport.authenticate("local", { failWithError: true }),
  (_req, res) => res.sendStatus(200),
);

router.get("/api/auth/status", requireAuthentication, asyncHandler(async (req, res) => {
  const profile = {
    _id: req.user._id,
    username: req.user.username,
    displayName: req.user.displayName,
  };
  // A cold page can get its first collection under the same session check.
  const include = req.query.include;
  if (include === "inventory" || include === "outfits") {
    const read = include === "inventory" ? getUserInventory : getUserOutfits;
    const { data, cacheHit } = await read(req.user._id);
    res.set("X-Cache", cacheHit ? "HIT" : "MISS");
    profile[include] = data;
  }
  res.json(profile);
}));

router.post("/api/auth/logout", requireAuthentication, (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);

    return req.session.destroy((sessionError) => {
      if (sessionError) return next(sessionError);
      res.clearCookie("malabis.sid");
      return res.sendStatus(200);
    });
  });
});

router.post(
  "/api/auth/signup",
  rateLimit("signup", 20, 60 * 60 * 1000),
  checkSchema(createUserValidationSchema),
  validateRequest,
  asyncHandler(async (req, res) => {
    const { username, password, displayName } = req.body;
    const lowerCaseUsername = username.toLowerCase();

    try {
      const existingUser = await User.findOne({ username: lowerCaseUsername });
      if (existingUser) {
        return res.status(409).json({ error: "User already exists." });
      }

      const newUser = new User({
        username: lowerCaseUsername,
        displayName,
        password: await hashPassword(password),
      });

      await newUser.save();

      try {
        const defaultItemIds = await createDefaultClothingItems();
        newUser.inventory = defaultItemIds;
        await newUser.save();
      } catch (clothingError) {
        console.error("Error creating default clothing items:", clothingError);
      }

      return res.sendStatus(201);
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({ error: "User already exists." });
      }
      throw err;
    }
  }),
);

router.post(
  "/api/auth/update-profile",
  requireAuthentication,
  sensitiveActionLimit,
  checkSchema(profileValidationSchema),
  validateRequest,
  (req, res, next) => req.body.password === undefined ? next() : verifyCurrentPassword(req, res, next),
  asyncHandler(async (req, res) => {
    const { displayName, password } = req.body;
    if (displayName === undefined && password === undefined) {
      return res.status(400).json({ error: "No profile changes were provided." });
    }

    const update = {};
    if (displayName !== undefined) update.displayName = displayName;
    if (password !== undefined) update.password = await hashPassword(password);

    const user = await User.findOneAndUpdate({ _id: req.user._id, password: req.user.password }, {
      $set: update,
      ...(password === undefined ? {} : { $inc: { sessionVersion: 1 } }),
    }, {
      runValidators: true, new: true,
    });
    if (!user) {
      return res.status(401).json({ error: "Authentication required." });
    }

    if (password !== undefined) {
      await new Promise((resolve, reject) => req.login(user, (error) => error ? reject(error) : resolve()));
    }
    return res.sendStatus(200);
  }),
);

router.delete(
  "/api/auth/account",
  requireAuthentication,
  sensitiveActionLimit,
  verifyCurrentPassword,
  asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
    const user = await User.findOneAndUpdate(
      {
        _id: userId,
        password: req.user.password,
        $or: [
          { deletingAccount: { $ne: true } },
          { deletionStartedAt: { $lt: staleBefore } },
        ],
      },
      { $set: { deletingAccount: true, deletionStartedAt: new Date() } },
      { new: true },
    );
    if (!user) {
      return res.status(409).json({ error: "Account deletion is already in progress." });
    }

    try {
      await deleteCloudinaryImages(user.uploadedImageIds || []);

      await Promise.all([
        ClothingItem.deleteMany({ _id: { $in: user.inventory } }),
        Outfit.deleteMany({ _id: { $in: user.outfits } }),
        invalidateUserData(userId),
      ]);
      await User.findByIdAndDelete(userId);
    } catch (error) {
      await User.findByIdAndUpdate(userId, {
        deletingAccount: false,
        deletionStartedAt: null,
      }).catch((resetError) => {
        console.error("Could not reset account deletion state:", resetError);
      });
      throw error;
    }

    return req.logout((logoutError) => {
      if (logoutError) return res.status(204).end();
      return req.session.destroy((sessionError) => {
        if (sessionError) return res.status(204).end();
        res.clearCookie("malabis.sid");
        return res.sendStatus(204);
      });
    });
  }),
);

export default router;
