const express = require("express");
const cors = require("cors");
const path = require("path");
const apiRoutes = require("./routes/api");

const app = express();

app.use(cors());
app.use(express.json());
app.use(require("./middleware/rejectNullChars"));
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));
app.use("/api", apiRoutes);

module.exports = app;
