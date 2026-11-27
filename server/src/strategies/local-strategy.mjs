import passport from "passport";
import { Strategy } from "passport-local";
import { User } from "../models/user.mjs";
import { comparePassword, SESSION_MAX_AGE_MS } from "../utils/helpers.mjs";

const dummyPasswordHash = "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

passport.serializeUser((user, done) => {
  done(null, { id: user.id, version: user.sessionVersion ?? 0, issuedAt: Date.now() });
});

passport.deserializeUser(async (session, done) => {
  try {
    if (!session || typeof session !== "object" || !Number.isFinite(session.issuedAt)
      || session.issuedAt > Date.now() || Date.now() - session.issuedAt >= SESSION_MAX_AGE_MS) {
      return done(null, false);
    }
    const findUser = await User.findById(session.id);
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
