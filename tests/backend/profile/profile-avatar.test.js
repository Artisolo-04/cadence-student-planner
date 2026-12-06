const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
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
const avatarDir = path.resolve(__dirname, "../../../backend/uploads/avatars");

async function filesForUser(userId) {
  let names;
  try {
    names = await fs.readdir(avatarDir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const prefix = `user-${userId}-`;
  return names.filter((name) => name.startsWith(prefix));
}

test("avatar upload rejects invalid requests and cleans uploaded files", async () => {
  let userId;
  let token;

  try {
    const signup = await request(app).post("/api/auth/signup").send({
      email: `cadence-profile-avatar-${randomUUID()}@example.test`,
      password: "Cadence-avatar-test-password-2026!",
    });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    token = signup.body.token;

    const unauthenticated = await request(app).post("/api/profile/avatar");
    assert.equal(unauthenticated.status, 401);

    const noFile = await request(app)
      .post("/api/profile/avatar")
      .set("Authorization", `Bearer ${token}`)
      .field("zoom", "100");
    assert.equal(noFile.status, 400);
    assert.deepEqual(await filesForUser(userId), []);

    const invalidImage = await request(app)
      .post("/api/profile/avatar")
      .set("Authorization", `Bearer ${token}`)
      .field("zoom", "100")
      .field("offsetX", "0")
      .field("offsetY", "0")
      .attach("avatar", Buffer.from("not an image"), {
        filename: "avatar.png",
        contentType: "image/png",
      });
    assert.equal(invalidImage.status, 400);
    assert.match(invalidImage.body.error, /not a valid image/i);
    assert.deepEqual(await filesForUser(userId), []);

    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const invalidCrop = await request(app)
      .post("/api/profile/avatar")
      .set("Authorization", `Bearer ${token}`)
      .field("zoom", "99")
      .field("offsetX", "0")
      .field("offsetY", "0")
      .attach("avatar", pngSignature, {
        filename: "avatar.png",
        contentType: "image/png",
      });
    assert.equal(invalidCrop.status, 400);
    assert.match(invalidCrop.body.error, /crop values/i);
    assert.deepEqual(await filesForUser(userId), []);

    const missingProfile = await request(app)
      .post("/api/profile/avatar")
      .set("Authorization", `Bearer ${token}`)
      .field("zoom", "100")
      .field("offsetX", "0")
      .field("offsetY", "0")
      .attach("avatar", pngSignature, {
        filename: "avatar.png",
        contentType: "image/png",
      });
    assert.equal(missingProfile.status, 404);
    assert.deepEqual(await filesForUser(userId), []);
  } finally {
    if (userId) {
      for (const name of await filesForUser(userId)) {
        await fs.unlink(path.join(avatarDir, name));
      }
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
  }
});

after(async () => {
  await pool.end();
});
