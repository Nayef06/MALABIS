import mongoose from "mongoose";

const UserSchema = new mongoose.Schema({
  username: {
    type: mongoose.Schema.Types.String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  displayName: {
    type: mongoose.Schema.Types.String,
    required: true,
    trim: true,
  },
  password: {
    type: mongoose.Schema.Types.String,
    required: true,
  },
  sessionVersion: { type: Number, default: 0 },
  inventory: {
    type: [mongoose.Schema.Types.ObjectId], 
    ref: "ClothingItem",
    default: [], 
  },
  outfits: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Outfit",
    default: [],
  }],
  uploadedImageIds: {
    type: [String],
    default: [],
  },
  uploadReservations: {
    type: [{ _id: String, expiresAt: Date }],
    default: [],
  },
  deletingAccount: {
    type: Boolean,
    default: false,
  },
  deletionStartedAt: {
    type: Date,
    default: null,
  },
});

export const User = mongoose.model("User", UserSchema);

// Shared by every API instance; expired windows are removed by MongoDB.
const RequestBudgetSchema = new mongoose.Schema({
  _id: String,
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, expires: 0 },
}, { versionKey: false });

export const RequestBudget = mongoose.model("RequestBudget", RequestBudgetSchema);
