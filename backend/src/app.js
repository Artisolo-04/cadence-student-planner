const express = require("express");
const cors = require("cors");
const path = require("path");
const apiRoutes = require("./routes/api");

const app = express();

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

module.exports = app;
