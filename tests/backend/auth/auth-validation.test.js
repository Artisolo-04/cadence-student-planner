const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../backend/.env.test"),
  override: true,
});
assert.equal(process.env.DB_NAME, "cadence_test");

const request = require("supertest");
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

test("signup rejects malformed credential bodies and values", async () => {
  const cases = [
    [],
    {},
    { email: 123, password: "ValidPassword123!" },
    { email: "not-an-email", password: "ValidPassword123!" },
    { email: `${"a".repeat(250)}@example.test`, password: "ValidPassword123!" },
    { email: "student@example.test", password: 12345678 },
    { email: "student@example.test", password: "" },
    { email: "student@example.test", password: "a".repeat(1025) },
    { email: "student@example.test", password: "short" },
    { email: "student@example.test", password: "é".repeat(37) },
  ];

  for (const body of cases) {
    const response = await request(app).post("/api/auth/signup").send(body);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 100));
  }
});

test("login rejects malformed credentials and does not disclose unknown accounts", async () => {
  const invalidCases = [
    [],
    {},
    { email: "bad-email", password: "ValidPassword123!" },
    { email: "student@example.test", password: 12345678 },
    { email: "student@example.test", password: "" },
    { email: "student@example.test", password: "a".repeat(1025) },
  ];

  for (const body of invalidCases) {
    const response = await request(app).post("/api/auth/login").send(body);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 100));
  }

  const unknown = await request(app).post("/api/auth/login").send({
    email: `cadence-auth-unknown-${randomUUID()}@example.test`,
    password: "ValidPassword123!",
  });
  assert.equal(unknown.status, 401);
  assert.deepEqual(unknown.body, { error: "Invalid email or password" });
});

after(async () => {
  await pool.end();
});
