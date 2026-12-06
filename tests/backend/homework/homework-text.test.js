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
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

const PASSWORD = "Cadence-homework-password-2026!";

async function signUp(createdUserIds, label) {
  const email = `cadence-hw-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body && res.body.user && res.body.user.id) {
    createdUserIds.push(res.body.user.id);
  }
  assert.equal(res.status, 201);
  return { id: res.body.user.id, token: res.body.token };
}

function api(token, method, url, body) {
  const req = request(app)[method](url).set("Authorization", `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("homework title and notes reject null bytes with 400", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "nul");
    const base = { title: "Null byte check", dueDate: "2026-12-10" };

    const badTitle = await api(user.token, "post", "/api/homework", {
      ...base,
      title: "a\u0000b",
    });
    assert.equal(badTitle.status, 400);
    assert.equal(badTitle.body.error, "Request body must not contain null characters");

    const badNotes = await api(user.token, "post", "/api/homework", {
      ...base,
      notes: "a\u0000b",
    });
    assert.equal(badNotes.status, 400);
    assert.equal(badNotes.body.error, "Request body must not contain null characters");

    const created = await api(user.token, "post", "/api/homework", {
      ...base,
      notes: "keep",
    });
    assert.equal(created.status, 201);
    const id = created.body.id;

    const updTitle = await api(user.token, "patch", `/api/homework/${id}`, {
      ...base,
      title: "a\u0000b",
    });
    assert.equal(updTitle.status, 400);
    assert.equal(updTitle.body.error, "Request body must not contain null characters");

    const updNotes = await api(user.token, "patch", `/api/homework/${id}`, {
      ...base,
      notes: "a\u0000b",
    });
    assert.equal(updNotes.status, 400);
    assert.equal(updNotes.body.error, "Request body must not contain null characters");

    const list = await api(user.token, "get", "/api/homework");
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].title, "Null byte check");
    assert.equal(list.body[0].notes, "keep");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
