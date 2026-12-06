const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const apiRoutes = require("./routes/api");

const app = express();

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  strictTransportSecurity: process.env.NODE_ENV === "production"
    ? { maxAge: 15552000, includeSubDomains: false }
    : false,
}));

const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);
if (allowedOrigins.has("*")) {
  throw new Error("CORS_ORIGINS must list explicit origins; wildcard is not allowed");
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(null, false);
  },
}));
app.use(express.json());
app.use(require("./middleware/rejectNullChars"));
app.use("/uploads/avatars", express.static(path.join(__dirname, "..", "uploads", "avatars")));
app.use("/api", apiRoutes);

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large" });
  }

  console.error("Unhandled request error:", err);
  return res.status(500).json({ error: "Internal server error" });
});

module.exports = app;
