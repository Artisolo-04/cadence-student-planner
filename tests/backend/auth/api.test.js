const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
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
const jwt = require("jsonwebtoken");
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

test("GET /api/hello returns the public hello message", async () => {
  const response = await request(app).get("/api/hello");

  assert.equal(response.status, 200);
  assert.equal(
    response.body.message,
    "Hello from your automatically generated backend!"
  );
});

test("GET /api/profile rejects a request without a token", async () => {
  const response = await request(app).get("/api/profile");

  assert.equal(response.status, 401);
});

test("signup, login, duplicate signup, and wrong password work", async () => {
  const email = `cadence-test-${randomUUID()}@example.test`;
  const password = "Cadence-test-password-2026!";

  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email, password });

    assert.equal(signup.status, 201);
    assert.equal(signup.body.user.email, email);
    assert.equal(typeof signup.body.token, "string");

    const tokenPayload = jwt.verify(signup.body.token, process.env.JWT_SECRET);
    assert.equal(tokenPayload.userId, signup.body.user.id);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email, password });

    assert.equal(login.status, 200);
    assert.equal(login.body.user.email, email);
    assert.equal(typeof login.body.token, "string");

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email, password: "not-the-password" });

    assert.equal(wrongPassword.status, 401);

    const duplicateSignup = await request(app)
      .post("/api/auth/signup")
      .send({ email, password });

    assert.equal(duplicateSignup.status, 409);
  } finally {
    await pool.query("DELETE FROM users WHERE email = $1", [email]);
  }
});

after(async () => {
  await pool.end();
});
