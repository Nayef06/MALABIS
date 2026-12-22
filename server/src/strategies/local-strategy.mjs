import passport from "passport";
import { Strategy } from "passport-local";
import { User } from "../models/user.mjs";
import { comparePassword, SESSION_MAX_AGE_MS } from "../utils/helpers.mjs";

const dummyPasswordHash = "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

passport.serializeUser((user, done) => {
  done(null, { id: user.id, version: user.sessionVersion ?? 0, issuedAt: Date.now() });
});

passport.deserializeUser(async (req, session, done) => {
  try {
    if (!session || typeof session !== "object" || !Number.isFinite(session.issuedAt)
      || session.issuedAt > Date.now() || Date.now() - session.issuedAt >= SESSION_MAX_AGE_MS) {
      return done(null, false);
    }
    // Most requests need only identity and revocation state. Only creation
    // routes check collection capacity, and sensitive actions need the hash.
    const fields = { username: 1, displayName: 1, sessionVersion: 1 };
    if (req.method === "POST" && /^\/api\/clothing\/?$/i.test(req.path)) fields.inventory = 1;
    if (req.method === "POST" && /^\/api\/outfits\/?$/i.test(req.path)) fields.outfits = 1;
    if (/^\/api\/auth\//i.test(req.path) && ["POST", "DELETE"].includes(req.method)) fields.password = 1;
    const findUser = await User.findById(session.id).select(fields).lean();
    done(null, findUser && (findUser.sessionVersion ?? 0) === session.version ? findUser : false);
  } catch (error) {
    done(error, null);
  }
});

passport.use(
  new Strategy(async (username, password, done) => {
    try {
      const findUser = await User.findOne({ username: username.toLowerCase() });
      const matches = await comparePassword(password, findUser?.password ?? dummyPasswordHash);
      if (!findUser || !matches) {
        return done(null, false, { message: "Invalid username or password." });
      }

      return done(null, findUser);
    } catch (err) {
      return done(err, null);
    }
  })
);

export default passport;
