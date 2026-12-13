const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const dotenv = require("dotenv");

dotenv.config({
  path: path.resolve(__dirname, "../../../backend/.env.test"),
  override: true,
});
assert.equal(
  process.env.DB_NAME,
  "cadence_test",
  "Backend tests must target the isolated cadence_test database"
);

const request = require("supertest");
const appPath = require.resolve("../../../backend/src/app");
const app = require(appPath);
const pool = require("../../../backend/src/config/db");

test("CORS allows the local frontend origin", async () => {
  const res = await request(app).get("/api/hello").set("Origin", "http://localhost:5173");
  assert.equal(res.status, 200);
  assert.equal(res.headers["access-control-allow-origin"], "http://localhost:5173");
});

test("CORS sends no allow-origin header to an unknown origin", async () => {
  const res = await request(app).get("/api/hello").set("Origin", "http://evil.example");
  assert.equal(res.status, 200);
  assert.equal(res.headers["access-control-allow-origin"], undefined);
});

test("a wildcard CORS_ORIGINS stops the app from loading", () => {
  const saved = process.env.CORS_ORIGINS;
  delete require.cache[appPath];
  process.env.CORS_ORIGINS = "*";
  try {
    assert.throws(() => require(appPath), /wildcard is not allowed/);
  } finally {
    if (saved === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = saved;
    delete require.cache[appPath];
  }
});

test("the database config refuses to load without explicit credentials", () => {
  const dbPath = path.resolve(__dirname, "../../../backend/src/config/db.js");
  const child = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(dbPath)})`], {
    env: { PATH: process.env.PATH },
    encoding: "utf8",
  });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /Missing required database environment variables: DB_USER, DB_PASSWORD, DB_NAME/);
});

after(async () => {
  await pool.end();
});
