const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
require("dotenv").config({
  path: path.resolve(__dirname, "../../../backend/.env.test"),
  override: true,
});

assert.equal(process.env.DB_NAME, "cadence_test", "Tests must use cadence_test");

const request = require("supertest");
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

after(async () => {
  await pool.end();
});

test("login is rate limited after 10 attempts", async () => {
  for (let i = 0; i < 10; i += 1) {
    const response = await request(app).post("/api/auth/login").send({});
    assert.equal(response.status, 400, `login attempt ${i + 1}`);
  }

  const limited = await request(app).post("/api/auth/login").send({});
  assert.equal(limited.status, 429);
});

test("signup is rate limited after 100 attempts", async () => {
  for (let i = 0; i < 100; i += 1) {
    const response = await request(app).post("/api/auth/signup").send({});
    assert.equal(response.status, 400, `signup attempt ${i + 1}`);
  }

  const limited = await request(app).post("/api/auth/signup").send({});
  assert.equal(limited.status, 429);
});
