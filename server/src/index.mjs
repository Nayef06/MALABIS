import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const localEnvPath = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath });
}
dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

import routes from "../api/index.mjs";
import express from "express";
import mongoose from "mongoose";
import passport from "passport";
import cookieParser from "cookie-parser";
import session from "express-session";
import MongoStore from "connect-mongo";
import "./strategies/local-strategy.mjs";
import cors from "cors";
import { initializeRedis, redisStatus } from "./utils/redis.mjs";
import { SESSION_MAX_AGE_MS } from "./utils/helpers.mjs";
import { RequestBudget } from "./models/user.mjs";

const isTest = process.env.NODE_ENV === "test";
const requiredEnvironmentVariables = ["MONGODB_URI", "SESSION_SECRET"];

if (!isTest) {
  const missingVariables = requiredEnvironmentVariables.filter(
    (name) => !process.env[name],
  );
  if (missingVariables.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missingVariables.join(", ")}`,
    );
  }

  // Optional cache connection retries must not hold up a cold page load.
  void initializeRedis();
  await mongoose.connect(process.env.MONGODB_URI);
  await RequestBudget.init();
  console.log("Connected to MongoDB");
}

const defaultOrigins = [
  "https://malabis-frontend.vercel.app",
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173"]),
  "https://www.malabis.io",
  "https://malabis.io",
];
const configuredOrigins = (process.env.CLIENT_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = new Set([...defaultOrigins, ...configuredOrigins]);

const sessionOptions = {
  name: "malabis.sid",
  secret: process.env.SESSION_SECRET || "test-session-secret",
  saveUninitialized: false,
  resave: false,
  rolling: true,
  cookie: {
    maxAge: SESSION_MAX_AGE_MS,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  },
};

if (!isTest) {
  sessionOptions.store = MongoStore.create({
    client: mongoose.connection.getClient(),
  });
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", process.env.VERCEL ? 1 : "loopback");
app.use((_req, res, next) => {
  res.set({
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  next();
});
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
  credentials: true,
  allowedHeaders: ["Content-Type", "X-Malabis-Request"],
  exposedHeaders: ["Retry-After", "X-Cache"],
}));
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  res.set("Cache-Control", "private, no-store");
  const origin = req.get("Origin");
  if ((origin && !allowedOrigins.has(origin)) || req.get("X-Malabis-Request") !== "1"
    || (!origin && req.get("Sec-Fetch-Site") === "cross-site")) {
    return res.status(403).json({ error: "Request origin could not be verified." });
  }
  return next();
});
app.use(express.json({ limit: "1mb" }));
// Bound arrays before express-validator expands wildcard field chains.
app.use((req, res, next) => {
  for (const [field, max] of [["selectedTypes", 5], ["lockedItems", 20], ["clothingItems", 20]]) {
    if (Array.isArray(req.body?.[field]) && req.body[field].length > max) {
      return res.status(400).json({ error: `${field} must contain at most ${max} entries.` });
    }
  }
  return next();
});
app.use(cookieParser(process.env.COOKIE_SECRET));
app.use(session(sessionOptions));

app.use(passport.initialize());
app.use(passport.session());
app.use((req, res, next) => {
  if (req.session?.passport && !req.user) {
    return req.session.destroy((error) => {
      res.clearCookie("malabis.sid");
      next(error);
    });
  }
  if (req.user) {
    const remaining = SESSION_MAX_AGE_MS - (Date.now() - req.session.passport.user.issuedAt);
    req.session.cookie.maxAge = remaining;
  }
  return next();
});

app.get("/api/health", (_req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.set("Cache-Control", "no-store");
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "ok" : "unavailable",
    database: databaseConnected ? "connected" : "disconnected",
    redis: redisStatus(),
  });
});

app.use(routes);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);

  let status = error.status || error.statusCode || 500;
  let message = status < 500 ? error.message : "Internal server error.";

  if (error.code === "LIMIT_FILE_SIZE") {
    status = 413;
    message = "Image must be 5 MB or smaller.";
  } else if (["LIMIT_UNEXPECTED_FILE", "LIMIT_FILE_COUNT"].includes(error.code)) {
    status = 400;
    message = "Upload a single image using the image field.";
  } else if (["LIMIT_FIELD_COUNT", "LIMIT_PART_COUNT", "LIMIT_FIELD_VALUE", "LIMIT_FIELD_KEY"].includes(error.code)) {
    status = 413;
    message = "Upload form contains too many fields or a field is too large.";
  } else if (error.message === "Only image files are allowed") {
    status = 400;
    message = error.message;
  } else if (error.name === "CastError" || error.name === "ValidationError") {
    status = 400;
    message = "Invalid request data.";
  } else if (error.type === "entity.too.large") {
    status = 413;
    message = "JSON request body must be 1 MB or smaller.";
  } else if (error.type === "entity.parse.failed") {
    status = 400;
    message = "Request body must be valid JSON.";
  }

  if (status >= 500) console.error(error);
  return res.status(status).json({ error: message });
});

const isMainModule = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`API server listening on http://localhost:${port}`);
  });
}

export default app;
