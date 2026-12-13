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
const { unlinkOwnedVaultFile } = require("../../../backend/src/utils/vaultFiles");

async function signUp(ids, label) {
  const res = await request(app).post("/api/auth/signup").send({
    email: "cadence-vault-own-" + label + "-" + randomUUID() + "@example.test",
    password: "Cadence-vault-ownership-2026!",
  });
  assert.equal(res.status, 201);
  ids.push(res.body.user.id);
  return res.body;
}

async function uploadTxt(owner) {
  const upload = await request(app)
    .post("/api/vault/upload")
    .set("Authorization", "Bearer " + owner.token)
    .field("folderName", "Ownership test")
    .attach("file", Buffer.from("ownership test\n"), {
      filename: "cadence-vaulttest-ownership-" + randomUUID() + ".txt",
      contentType: "text/plain",
    });
  assert.equal(upload.status, 201, "upload synthetic Vault file");
  const filename = path.posix.basename(upload.body.url_path);
  return {
    urlPath: upload.body.url_path,
    endpoint: "/api/vault/files/" + encodeURIComponent(filename),
  };
}

test("a file whose database row is gone is not served, even if it is still on disk", async () => {
  const ids = [];
  let owner;
  let urlPath;
  try {
    owner = await signUp(ids, "orphan");
    const up = await uploadTxt(owner);
    urlPath = up.urlPath;

    const before = await request(app)
      .get(up.endpoint)
      .set("Authorization", "Bearer " + owner.token);
    assert.equal(before.status, 200);

    const removed = await pool.query(
      "DELETE FROM subject_resources WHERE user_id = $1 AND url_path = $2",
      [owner.user.id, urlPath]
    );
    assert.equal(removed.rowCount, 1, "the DB row must exist before it is removed");

    const after = await request(app)
      .get(up.endpoint)
      .set("Authorization", "Bearer " + owner.token);
    assert.equal(after.status, 404);
  } finally {
    if (urlPath && owner) await unlinkOwnedVaultFile(urlPath, owner.user.id);
    if (ids.length) await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
});

test("another user cannot read a file through a database row that points at it", async () => {
  const ids = [];
  let owner;
  let urlPath;
  try {
    owner = await signUp(ids, "owner");
    const other = await signUp(ids, "other");
    const up = await uploadTxt(owner);
    urlPath = up.urlPath;

    const planted = await pool.query(
      `INSERT INTO subject_resources
         (user_id, subject_id, folder_name, resource_type, title, url_path, file_size_bytes, mime_type)
       SELECT $1, NULL, folder_name, resource_type, title || ' copy', url_path, file_size_bytes, mime_type
       FROM subject_resources WHERE user_id = $2 AND url_path = $3`,
      [other.user.id, owner.user.id, urlPath]
    );
    assert.equal(planted.rowCount, 1, "the planted row must exist");

    const res = await request(app)
      .get(up.endpoint)
      .set("Authorization", "Bearer " + other.token);
    assert.equal(res.status, 404);

    const ownerRes = await request(app)
      .get(up.endpoint)
      .set("Authorization", "Bearer " + owner.token);
    assert.equal(ownerRes.status, 200);
  } finally {
    if (urlPath && owner) await unlinkOwnedVaultFile(urlPath, owner.user.id);
    if (ids.length) await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
});

after(async () => {
  await pool.end();
});
