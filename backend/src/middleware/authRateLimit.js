const { rateLimit } = require("express-rate-limit");

// E2E only: start the backend with E2E_NO_RATE_LIMIT=1 to turn the auth limits off.
const skipForE2E = () => process.env.E2E_NO_RATE_LIMIT === "1";

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skip: skipForE2E,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again later." },
});

const signupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 100,
  skip: skipForE2E,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many signup attempts. Please try again later." },
});

module.exports = { loginRateLimit, signupRateLimit };
