const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../backend/.env.test"),
  override: true,
});
assert.equal(process.env.DB_NAME, "cadence_test");

const request = require("supertest");
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

test("API responses include baseline security headers", async () => {
  const response = await request(app).get("/api/hello");

  assert.equal(response.status, 200);
  assert.equal(response.headers["x-powered-by"], undefined);
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["x-frame-options"], "SAMEORIGIN");
  assert.equal(response.headers["cross-origin-resource-policy"], "cross-origin");
  assert.match(response.headers["content-security-policy"], /default-src 'self'/);
  assert.equal(
    response.headers["strict-transport-security"],
    process.env.NODE_ENV === "production"
      ? "max-age=15552000"
      : undefined
  );
});

after(async () => {
  await pool.end();
});
