import bcrypt from "bcrypt";
import { validationResult } from "express-validator";
import { createHash, randomUUID } from "node:crypto";
import { RequestBudget, User } from "../models/user.mjs";

export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_INVENTORY_ITEMS = 500;
export const MAX_OUTFITS = 250;
export const MAX_UPLOADED_IMAGES = 1000;

const saltRounds = 10;

export const hashPassword = (password) => bcrypt.hash(password, saltRounds);

export const comparePassword = (plain, hashed) => bcrypt.compare(plain, hashed);

export function requireAuthentication(req, res, next) {
  res.set("Cache-Control", "private, no-store");
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required." });
  }

  return next();
}

export function validateRequest(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      errors: errors.array().map(({ type, msg, path, location }) => ({
        type, msg, path, location,
      })),
    });
  }

  return next();
}

export const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function belowCollectionLimit(field, limit) {
  return { $lt: [{ $size: { $ifNull: [`$${field}`, []] } }, limit] };
}

export function rateLimit(name, limit, windowMs, identify = (req) => req.ip) {
  return asyncHandler(async (req, res, next) => {
    const now = Date.now();
    const window = Math.floor(now / windowMs);
    const id = createHash("sha256")
      .update(JSON.stringify([name, identify(req), window])).digest("hex");
    const update = {
      $inc: { count: 1 },
      $setOnInsert: { expiresAt: new Date((window + 2) * windowMs) },
    };
    let budget;
    try {
      try {
        budget = await RequestBudget.findOneAndUpdate({ _id: id }, update, {
          upsert: true, new: true, setDefaultsOnInsert: false,
        });
      } catch (error) {
        if (error.code !== 11000) throw error;
        // Concurrent first requests can race on the unique bucket ID.
        budget = await RequestBudget.findOneAndUpdate({ _id: id }, update, { new: true });
      }
      if (!budget) throw new Error("Missing security budget");
    } catch (error) {
      console.error("Security limit storage unavailable:", error.name);
      res.set("Retry-After", "5");
      return res.status(503).json({ error: "Please try again shortly." });
    }
    res.set("Cache-Control", "private, no-store");
    if (budget.count > limit) {
      res.set("Retry-After", String(Math.max(1, Math.ceil(((window + 1) * windowMs - now) / 1000))));
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }
    return next();
  });
}

export const sensitiveActionLimit = rateLimit("sensitive", 10, 15 * 60 * 1000, (req) => String(req.user._id));

export const verifyCurrentPassword = asyncHandler(async (req, res, next) => {
  const password = req.body?.currentPassword;
  if (typeof password !== "string" || !password || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ error: "Enter your current password." });
  }
  if (!await comparePassword(password, req.user.password)) {
    return res.status(403).json({ error: "Current password is incorrect." });
  }
  return next();
});

export const reserveUpload = asyncHandler(async (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  const userId = req.user._id;
  await User.findByIdAndUpdate(userId, {
    $pull: { uploadReservations: { expiresAt: { $lte: new Date() } } },
  });
  const reservation = { _id: randomUUID(), expiresAt: new Date(Date.now() + 10 * 60 * 1000) };
  const owner = await User.findOneAndUpdate({
    _id: userId,
    deletingAccount: { $ne: true },
    $expr: { $lt: [{ $add: [
      { $size: { $ifNull: ["$uploadedImageIds", []] } },
      { $size: { $ifNull: ["$uploadReservations", []] } },
    ] }, MAX_UPLOADED_IMAGES] },
  }, { $push: { uploadReservations: reservation } });
  if (!owner) return res.status(409).json({ error: "Your upload limit has been reached or your account is being deleted." });
  req.uploadReservation = reservation._id;
  req.releaseUpload = async () => {
    if (!req.uploadReservation) return;
    const id = req.uploadReservation;
    req.uploadReservation = null;
    await User.findByIdAndUpdate(userId, { $pull: { uploadReservations: { _id: id } } });
  };
  const release = () => req.releaseUpload().catch(() => {
    // A lost request cannot reserve space indefinitely: reservations expire.
    console.error("Could not release an upload reservation.");
  });
  res.once("finish", release);
  res.once("close", release);
  return next();
});
