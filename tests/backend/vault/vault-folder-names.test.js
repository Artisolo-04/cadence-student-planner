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

const PASSWORD = "Cadence-vault-password-2026!";
const BASE = "/api/vault";
const PROTO_NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];

async function signUp(createdUserIds, label) {
  const email = `cadence-vault-${label}-${randomUUID()}@example.test`;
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

async function addLink(token, folderName, title) {
  const res = await api(token, "post", `${BASE}/items`, {
    folderName,
    resourceType: "link",
    title,
    urlPath: "https://example.com",
  });
  assert.equal(res.status, 201, `create ${folderName}/${title}`);
  return res.body;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("vault groups ordinary folders and keeps them separate", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "group");
    await addLink(user.token, "Alpha", "one");
    await addLink(user.token, "Alpha", "two");
    await addLink(user.token, "Beta", "one");

    const res = await api(user.token, "get", BASE);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 3);
    assert.deepEqual(res.body.bySubject, []);
    assert.equal(res.body.byFolder.length, 2);
    assert.equal(res.body.byFolder.find((f) => f.folderName === "Alpha").items.length, 2);
    assert.equal(res.body.byFolder.find((f) => f.folderName === "Beta").items.length, 1);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("vault lists and deletes folders named like object properties", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "proto");
    await addLink(user.token, "Normal", "n1");
    for (const name of PROTO_NAMES) {
      await addLink(user.token, name, `item-${name}`);
    }
    await addLink(user.token, "__proto__", "second");

    const res = await api(user.token, "get", BASE);
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 7);
    assert.equal(res.body.byFolder.length, 6);
    for (const name of PROTO_NAMES) {
      const group = res.body.byFolder.find((f) => f.folderName === name);
      assert.ok(group, `group for ${name}`);
      assert.equal(group.items.length, name === "__proto__" ? 2 : 1, name);
    }

    for (const name of PROTO_NAMES) {
      const del = await api(user.token, "delete", `${BASE}/folders/${encodeURIComponent(name)}`);
      assert.equal(del.status, 200, `delete ${name}`);
      assert.equal(del.body.rowsDeleted, name === "__proto__" ? 2 : 1, `rows ${name}`);
    }

    const after = await api(user.token, "get", BASE);
    assert.equal(after.status, 200);
    assert.deepEqual(after.body.byFolder.map((f) => f.folderName), ["Normal"]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
