const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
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
const NUL = "a\u0000b";
const NUL_ERROR = "Request body must not contain null characters";
const VAULT_DIR = path.resolve(__dirname, "../../../backend/uploads/vault-docs");
const MARK = "cadence-vaulttest";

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

function upload(token, filename, fields = {}) {
  let req = request(app).post(`${BASE}/upload`).set("Authorization", `Bearer ${token}`);
  for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
  return req.attach("file", Buffer.from("hello\n"), { filename, contentType: "text/plain" });
}

// Only files created by these test users and carrying the test marker are ever touched.
function userFiles(userIds) {
  return fs
    .readdirSync(VAULT_DIR)
    .filter((f) => f.includes(MARK) && userIds.some((id) => f.startsWith(`user-${id}-`)));
}

function removeUserFiles(userIds) {
  for (const f of userFiles(userIds)) fs.unlinkSync(path.join(VAULT_DIR, f));
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

function assertRejected(res, label) {
  assert.equal(res.status, 400, label);
  assert.equal(res.body.error, NUL_ERROR, label);
}

test("folder delete rejects null characters in the folder name", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "foldernul");
    const created = await api(user.token, "post", `${BASE}/items`, {
      folderName: "Keep",
      resourceType: "link",
      title: "Safe",
      urlPath: "https://example.com",
    });
    assert.equal(created.status, 201);

    for (const name of ["Keep%00", "a%00b"]) {
      const res = await api(user.token, "delete", `${BASE}/folders/${name}`);
      assert.equal(res.status, 400, name);
      assert.equal(res.body.error, "Invalid folder name", name);
    }

    const list = await api(user.token, "get", BASE);
    assert.equal(list.status, 200);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].folder_name, "Keep");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("upload rejects null characters in multipart fields and leaves no file", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "uploadnul");

    assertRejected(await upload(user.token, `${MARK}-t.txt`, { title: NUL }), "multipart title");
    assertRejected(
      await upload(user.token, `${MARK}-f.txt`, { folderName: NUL }),
      "multipart folderName"
    );

    const badName = await upload(user.token, `a\u0000b-${MARK}.txt`);
    assert.equal(badName.status, 400, "multipart filename");

    assert.deepEqual(userFiles(createdUserIds), []);
    const list = await api(user.token, "get", BASE);
    assert.deepEqual(list.body.items, []);

    // a valid upload still works, and deleting it removes the file
    const ok = await upload(user.token, `${MARK}-ok.txt`, {
      title: "Valid title",
      folderName: "Docs",
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.title, "Valid title");
    assert.equal(ok.body.folder_name, "Docs");
    const filePath = path.join(VAULT_DIR, path.basename(ok.body.url_path));
    assert.ok(fs.existsSync(filePath), "file exists after upload");

    const del = await api(user.token, "delete", `${BASE}/items/${ok.body.id}`);
    assert.equal(del.status, 200);
    assert.ok(!fs.existsSync(filePath), "file removed after delete");
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("vault json routes reject null characters", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "jsonnul");
    const base = {
      folderName: "Keep",
      resourceType: "link",
      title: "Safe",
      urlPath: "https://example.com",
    };
    const created = await api(user.token, "post", `${BASE}/items`, base);
    assert.equal(created.status, 201);

    assertRejected(await api(user.token, "post", `${BASE}/items`, { ...base, title: NUL }), "create title");
    assertRejected(await api(user.token, "post", `${BASE}/items`, { ...base, folderName: NUL }), "create folder");
    assertRejected(
      await api(user.token, "post", `${BASE}/items`, { ...base, urlPath: "https://example.com/a\u0000b" }),
      "create url"
    );
    assertRejected(
      await api(user.token, "patch", `${BASE}/items/${created.body.id}`, { title: NUL }),
      "update title"
    );
    assertRejected(
      await api(user.token, "patch", `${BASE}/items/${created.body.id}`, { folderName: NUL }),
      "update folder"
    );

    const list = await api(user.token, "get", BASE);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].title, "Safe");
    assert.equal(list.body.items[0].folder_name, "Keep");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
