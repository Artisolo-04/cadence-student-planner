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

const CREDS = {
  email: "cadence-auth-errors@example.test",
  password: "Cadence-auth-errors-2026!",
};

function breakDb(t, error) {
  t.mock.method(pool, "query", async () => {
    throw error;
  });
  t.mock.method(console, "error", () => {});
}

test("signup returns 500 when the database fails", async (t) => {
  breakDb(t, new Error("db down"));
  const res = await request(app).post("/api/auth/signup").send(CREDS);
  assert.equal(res.status, 500);
  assert.match(res.body.error, /signup/i);
});

test("signup returns 409 when the database reports a duplicate email", async (t) => {
  breakDb(t, Object.assign(new Error("duplicate"), { code: "23505" }));
  const res = await request(app).post("/api/auth/signup").send(CREDS);
  assert.equal(res.status, 409);
});

test("login returns 500 when the database fails", async (t) => {
  breakDb(t, new Error("db down"));
  const res = await request(app).post("/api/auth/login").send(CREDS);
  assert.equal(res.status, 500);
  assert.match(res.body.error, /login/i);
});

test("GET /api/auth/me returns 500 when the database fails", async (t) => {
  const token = jwt.sign({ userId: 1 }, process.env.JWT_SECRET, { expiresIn: "5m" });
  breakDb(t, new Error("db down"));
  const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer " + token);
  assert.equal(res.status, 500);
});

test("GET /api/auth/me returns the user without the password hash", async () => {
  const email = "cadence-me-" + randomUUID() + "@example.test";
  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email, password: "Cadence-me-password-2026!" });
    assert.equal(signup.status, 201);

    const unauth = await request(app).get("/api/auth/me");
    assert.equal(unauth.status, 401);

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer " + signup.body.token);
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);
    assert.equal(me.body.profile, null);
    assert.equal("password_hash" in me.body.user, false);
  } finally {
    await pool.query("DELETE FROM users WHERE email = $1", [email]);
  }
});

test("GET /api/auth/me returns 404 for a valid token whose user does not exist", async () => {
  const token = jwt.sign({ userId: 2147483647 }, process.env.JWT_SECRET, { expiresIn: "5m" });
  const res = await request(app).get("/api/auth/me").set("Authorization", "Bearer " + token);
  assert.equal(res.status, 404);
});

after(async () => {
  await pool.end();
});
