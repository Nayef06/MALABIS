import {
  CLOTHING_COLORS,
  CLOTHING_TYPES,
} from "../models/clothingItem.mjs";
import { MAX_INVENTORY_ITEMS } from "./helpers.mjs";

// Avoid expanding up to 500 wildcard chains. Keep the indexed validation
// errors used by API clients, and bound the work before visiting any IDs.
export function validateInventoryIds(field, { optional = false } = {}) {
  return (req, res, next) => {
    const ids = req.body?.[field];
    if (optional && ids === undefined) return next();
    const errors = [];
    const error = (path, msg) => errors.push({ type: "field", msg, path, location: "body" });
    if (!Array.isArray(ids) || ids.length > MAX_INVENTORY_ITEMS || (!optional && !ids.length)) {
      error(field, optional
        ? `${field} must contain at most ${MAX_INVENTORY_ITEMS} IDs`
        : `${field} must contain between 1 and ${MAX_INVENTORY_ITEMS} IDs`);
    } else {
      for (let i = 0; i < ids.length; i++) {
        if (typeof ids[i] !== "string") {
          error(`${field}[${i}]`, "Each clothing item ID must be a string");
        } else if (!/^[a-f\d]{24}$/i.test(ids[i])) {
          error(`${field}[${i}]`, "Each clothing item ID must be valid");
        }
      }
    }
    if (errors.length) return res.status(400).json({ errors });
    return next();
  };
}

const itemIdValidation = {
  in: ["params"],
  isMongoId: { errorMessage: "Invalid resource ID" },
};

const passwordValidation = {
  in: ["body"],
  isString: { bail: true, errorMessage: "Password must be a string" },
  isLength: {
    options: { min: 8 },
    errorMessage: "Password must be at least 8 characters",
  },
  custom: {
    options: (value) => Buffer.byteLength(value, "utf8") <= 72,
    errorMessage: "Password must be 72 bytes or fewer",
  },
};

export const createUserValidationSchema = {
  username: {
    in: ["body"],
    isString: true,
    trim: true,
    notEmpty: { errorMessage: "Username is required" },
    isLength: {
      options: { max: 64 },
      errorMessage: "Username must be 64 characters or fewer",
    },
  },
  displayName: {
    in: ["body"],
    isString: true,
    trim: true,
    notEmpty: { errorMessage: "Display name is required" },
    isLength: {
      options: { min: 3, max: 100 },
      errorMessage: "Display name must be between 3 and 100 characters",
    },
  },
  email: {
    in: ["body"],
    optional: true,
    isEmail: { errorMessage: "Invalid email" },
  },
  password: passwordValidation,
};

export const loginValidationSchema = {
  username: {
    in: ["body"],
    isString: true,
    trim: true,
    notEmpty: { errorMessage: "Username is required" },
    isLength: { options: { max: 64 }, errorMessage: "Username must be 64 characters or fewer" },
  },
  password: {
    in: ["body"],
    isString: { bail: true, errorMessage: "Password must be a string" },
    notEmpty: { errorMessage: "Password is required" },
    custom: passwordValidation.custom,
  },
};

export const clothingItemValidationSchema = {
  type: {
    in: ["body"],
    isString: true,
    exists: {
      errorMessage: "Type is required",
    },
    isIn: {
      options: [CLOTHING_TYPES],
      errorMessage: "Invalid clothing type",
    },
  },
  color: {
    in: ["body"],
    isString: true,
    exists: {
      errorMessage: "Color is required",
    },
    isIn: {
      options: [CLOTHING_COLORS],
      errorMessage: "Invalid color",
    },
  },
  name: {
    in: ["body"],
    isString: true,
    trim: true,
    exists: {
      errorMessage: "Name is required",
    },
    notEmpty: { errorMessage: "Name cannot be empty" },
    isLength: {
      options: { max: 100 },
      errorMessage: "Name must be 100 characters or fewer",
    },
  },
  imageLink: {
    in: ["body"],
    isString: true,
    exists: {
      errorMessage: "Image link is required",
    },
    notEmpty: { errorMessage: "Image link cannot be empty" },
    isURL: {
      options: { protocols: ["http", "https"], require_protocol: true },
      errorMessage: "Image link must be a valid HTTP URL",
    },
  },
};

export const profileValidationSchema = {
  displayName: {
    in: ["body"],
    optional: true,
    isString: { errorMessage: "Display name must be a string" },
    trim: true,
    isLength: {
      options: { min: 3, max: 100 },
      errorMessage: "Display name must be between 3 and 100 characters",
    },
  },
  password: {
    ...passwordValidation,
    optional: true,
  },
};

export const favoriteValidationSchema = {
  id: itemIdValidation,
  isFavorited: {
    in: ["body"],
    isBoolean: {
      options: { strict: true },
      errorMessage: "isFavorited must be a boolean",
    },
    toBoolean: true,
  },
};

export const resourceIdValidationSchema = { id: itemIdValidation };

export const outfitValidationSchema = {
  name: {
    in: ["body"],
    isString: { errorMessage: "Name is required" },
    trim: true,
    notEmpty: { errorMessage: "Name is required" },
    isLength: {
      options: { max: 100 },
      errorMessage: "Name must be 100 characters or fewer",
    },
  },
  clothingItems: {
    in: ["body"],
    isArray: {
      options: { min: 1, max: 20 },
      errorMessage: "clothingItems must contain between 1 and 20 items",
    },
  },
  "clothingItems.*": {
    in: ["body"],
    isString: { bail: true, errorMessage: "Each clothing item ID must be a string" },
    isMongoId: { errorMessage: "Each clothing item ID must be valid" },
  },
};

export const renameValidationSchema = {
  id: itemIdValidation,
  name: {
    ...outfitValidationSchema.name,
    isString: { bail: true, errorMessage: "Name must be a string" },
  },
};

export const generatorValidationSchema = {
  selectedTypes: {
    in: ["body"],
    isArray: { bail: true, options: { max: 5 }, errorMessage: "selectedTypes must contain at most 5 types" },
  },
  "selectedTypes.*": {
    in: ["body"],
    isString: { bail: true, errorMessage: "Each selected type must be a string" },
    isIn: {
      options: [CLOTHING_TYPES.filter((type) => type !== "accessory")],
      errorMessage: "selectedTypes contains an unsupported type",
    },
  },
  lockedItems: {
    in: ["body"],
    optional: true,
    isArray: { bail: true, options: { max: 20 }, errorMessage: "lockedItems must contain at most 20 IDs" },
  },
  "lockedItems.*": {
    in: ["body"],
    optional: true,
    isString: { bail: true, errorMessage: "Each locked item ID must be a string" },
    isMongoId: { errorMessage: "Each locked item ID must be valid" },
  },
  accessoryCount: {
    in: ["body"],
    optional: true,
    custom: {
      options: (value) => typeof value === "number" || typeof value === "string",
      bail: true,
      errorMessage: "accessoryCount must be an integer from 0 to 5",
    },
    isInt: {
      options: { min: 0, max: 5 },
      errorMessage: "accessoryCount must be an integer from 0 to 5",
    },
    toInt: true,
  },
};
