const express = require("express");
const router = express.Router();
const { signup, login, getCurrentUser } = require("../controllers/authController");
const { requireAuth } = require("../middleware/auth");
const { loginRateLimit, signupRateLimit } = require("../middleware/authRateLimit");

router.post("/signup", signupRateLimit, signup);
router.post("/login", loginRateLimit, login);
router.get("/me", requireAuth, getCurrentUser);

module.exports = router;
