// Minimal in-memory limiter (per user, per window). Used on "join with invite
// code" so codes cannot be brute-forced. Resets on server restart, which is
// fine for this purpose; swap for express-rate-limit if you later add Redis.
const simpleRateLimit = ({ windowMs = 60_000, max = 10 } = {}) => {
  const hits = new Map();

  return (req, res, next) => {
    const key = String(req.user?._id || req.ip);
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || now > entry.reset) {
      hits.set(key, { count: 1, reset: now + windowMs });
    } else if (entry.count >= max) {
      return res.status(429).json({ message: "Too many attempts. Please wait a minute and try again." });
    } else {
      entry.count += 1;
    }

    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    }
    return next();
  };
};

module.exports = { simpleRateLimit };
