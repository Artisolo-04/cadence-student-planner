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
const SENTINEL = ".vault_sentinel";

async function signUp(createdUserIds, label) {
  const email = `cadence-vault-${label}-${randomUUID()}@example.test`;
  const res = await request(app).post("/api/auth/signup").send({ email, password: PASSWORD });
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

function folderUrl(name) {
  return `${BASE}/folders/${encodeURIComponent(name)}`;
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

async function folders(token) {
  const res = await api(token, "get", BASE);
  assert.equal(res.status, 200);
  return Object.fromEntries(
    res.body.byFolder.map((g) => [g.folderName, g.items.map((i) => i.title).sort()])
  );
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

after(async () => {
  await pool.end();
});

test("renaming an empty custom workspace persists and stays deletable", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "empty");
    await addLink(user.token, "Old workspace", SENTINEL);

    const res = await api(user.token, "patch", folderUrl("Old workspace"), { newName: "New workspace" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { folderName: "New workspace", renamed: 1 });

    assert.deepEqual(await folders(user.token), { "New workspace": [SENTINEL] });

    const del = await api(user.token, "delete", folderUrl("New workspace"));
    assert.ok(del.status === 200 || del.status === 204, `delete returned ${del.status}`);
    assert.deepEqual(await folders(user.token), {});
  } finally {
    await cleanupUsers(ids);
  }
});

test("renaming a workspace with resources moves every row", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "items");
    await addLink(user.token, "Old", SENTINEL);
    await addLink(user.token, "Old", "a");
    await addLink(user.token, "Old", "b");
    await addLink(user.token, "Other", "c");

    const res = await api(user.token, "patch", folderUrl("Old"), { newName: "Renamed" });
    assert.equal(res.status, 200);
    assert.equal(res.body.renamed, 3);

    assert.deepEqual(await folders(user.token), {
      Renamed: [SENTINEL, "a", "b"].sort(),
      Other: ["c"],
    });
  } finally {
    await cleanupUsers(ids);
  }
});

test("renaming onto an existing folder returns 409 and changes nothing", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "conflict");
    await addLink(user.token, "A", "x");
    await addLink(user.token, "B", "y");

    const res = await api(user.token, "patch", folderUrl("A"), { newName: "B" });
    assert.equal(res.status, 409);
    assert.deepEqual(await folders(user.token), { A: ["x"], B: ["y"] });
  } finally {
    await cleanupUsers(ids);
  }
});

test("rename returns 404 for missing folders and never touches another user's folders", async () => {
  const ids = [];
  try {
    const owner = await signUp(ids, "owner");
    const other = await signUp(ids, "other");
    await addLink(owner.token, "Private", "secret");

    const missing = await api(owner.token, "patch", folderUrl("Nope"), { newName: "Whatever" });
    assert.equal(missing.status, 404);

    const foreign = await api(other.token, "patch", folderUrl("Private"), { newName: "Stolen" });
    assert.equal(foreign.status, 404);

    assert.deepEqual(await folders(owner.token), { Private: ["secret"] });
    assert.deepEqual(await folders(other.token), {});
  } finally {
    await cleanupUsers(ids);
  }
});

test("rename validates the new name and trims it", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "validate");
    await addLink(user.token, "Keep", "one");

    const bad = [
      {},
      { newName: "" },
      { newName: "   " },
      { newName: 123 },
      { newName: "x".repeat(121) },
      { newName: "Keep" },
      { newName: "bad\u0000name" },
    ];
    for (const body of bad) {
      const res = await api(user.token, "patch", folderUrl("Keep"), body);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body).slice(0, 40)}`);
    }
    assert.deepEqual(await folders(user.token), { Keep: ["one"] });

    const boundary = "x".repeat(120);
    const ok = await api(user.token, "patch", folderUrl("Keep"), { newName: boundary });
    assert.equal(ok.status, 200);

    const trimmed = await api(user.token, "patch", folderUrl(boundary), { newName: "  Padded  " });
    assert.equal(trimmed.status, 200);
    assert.equal(trimmed.body.folderName, "Padded");
    assert.deepEqual(await folders(user.token), { Padded: ["one"] });
  } finally {
    await cleanupUsers(ids);
  }
});

test("rename route rejects missing tokens", async () => {
  const res = await request(app).patch(folderUrl("Any")).send({ newName: "Other" });
  assert.equal(res.status, 401);
});
