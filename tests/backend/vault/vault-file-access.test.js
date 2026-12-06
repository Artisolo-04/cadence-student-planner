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
    email: "cadence-vault-file-" + label + "-" + randomUUID() + "@example.test",
    password: "Cadence-vault-file-access-2026!",
  });
  if (res.body?.user?.id) ids.push(res.body.user.id);
  assert.equal(res.status, 201);
  return res.body;
}

test("Vault file downloads require authentication and resource ownership", async () => {
  const userIds = [];
  let ownerId;
  let urlPath;

  try {
    const owner = await signUp(userIds, "owner");
    ownerId = owner.user.id;
    const other = await signUp(userIds, "other");

    const upload = await request(app)
      .post("/api/vault/upload")
      .set("Authorization", "Bearer " + owner.token)
      .field("folderName", "Private test")
      .attach(
        "file",
        Buffer.from("Priv\u00e9 \u2013 fichier UTF-8\n"),
        {
          filename: "cadence-vault-private-access-" + randomUUID() + ".txt",
          contentType: "text/plain",
        }
      );
    assert.equal(upload.status, 201, "upload synthetic Vault file");
    urlPath = upload.body.url_path;

    const filename = path.posix.basename(urlPath);
    const endpoint = "/api/vault/files/" + encodeURIComponent(filename);

    const oldPublicUrl = await request(app).get(urlPath);
    assert.equal(oldPublicUrl.status, 404, "Vault files are not served from public static URLs");

    const unauthenticated = await request(app).get(endpoint);
    assert.equal(unauthenticated.status, 401);

    const foreign = await request(app)
      .get(endpoint)
      .set("Authorization", "Bearer " + other.token);
    assert.equal(foreign.status, 404);

    const owned = await request(app)
      .get(endpoint)
      .set("Authorization", "Bearer " + owner.token);
    assert.equal(owned.status, 200);
    assert.equal(owned.text, "Priv\u00e9 \u2013 fichier UTF-8\n");
    assert.match(owned.headers["content-type"], /charset=utf-8/i);
    assert.equal(owned.headers["cache-control"], "private, no-store");
    assert.equal(owned.headers["x-content-type-options"], "nosniff");
  } finally {
    if (urlPath && ownerId) await unlinkOwnedVaultFile(urlPath, ownerId);
    if (userIds.length) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [userIds]);
    }
  }
});

after(async () => {
  await pool.end();
});
