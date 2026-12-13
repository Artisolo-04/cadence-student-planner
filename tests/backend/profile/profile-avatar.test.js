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
// Only files created during this run may be deleted (names end with a ms timestamp).
const TEST_START = Date.now();

async function filesForUser(userId) {
  let names;
  try {
    names = await fs.readdir(avatarDir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const prefix = `user-${userId}-`;
  return names.filter((name) => {
    if (!name.startsWith(prefix)) return false;
    const m = name.match(/-(\d{13})\.[A-Za-z0-9]+$/);
    return m !== null && Number(m[1]) >= TEST_START;
  });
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


test("avatar upload saves, replaces, and updates crop while preserving the original", async () => {
  let userId;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/f2sAAAAASUVORK5CYII=",
    "base64"
  );

  async function submitAvatar(token, { original = false, zoom, offsetX, offsetY }) {
    let req = request(app)
      .post("/api/profile/avatar")
      .set("Authorization", `Bearer ${token}`)
      .field("zoom", String(zoom))
      .field("offsetX", String(offsetX))
      .field("offsetY", String(offsetY))
      .attach("avatar", png, {
        filename: "avatar.png",
        contentType: "image/png",
      });

    if (original) {
      req = req.attach("avatarOriginal", png, {
        filename: "original.png",
        contentType: "image/png",
      });
    }
    return req;
  }

  async function assertFileExists(url) {
    const filename = path.posix.basename(url);
    assert.ok(url.startsWith("/uploads/avatars/"));
    await fs.access(path.join(avatarDir, filename));
  }

  async function assertFileMissing(url) {
    const filename = path.posix.basename(url);
    await assert.rejects(fs.access(path.join(avatarDir, filename)), { code: "ENOENT" });
  }

  try {
    const signup = await request(app).post("/api/auth/signup").send({
      email: `cadence-profile-avatar-success-${randomUUID()}@example.test`,
      password: "Cadence-avatar-success-password-2026!",
    });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;

    const token = signup.body.token;
    const profile = await request(app)
      .put("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ fullName: "Avatar Test", faculty: "Test Faculty", classYear: "Year 1" });
    assert.equal(profile.status, 200);

    const first = await submitAvatar(token, {
      original: true,
      zoom: 125,
      offsetX: -10.5,
      offsetY: -20,
    });
    assert.equal(first.status, 200);
    const firstProfile = first.body.profile;
    assert.ok(firstProfile.avatar_url);
    assert.ok(firstProfile.avatar_original_url);
    assert.equal(Number(firstProfile.avatar_zoom), 125);
    assert.equal(Number(firstProfile.avatar_offset_x), -10.5);
    assert.equal(Number(firstProfile.avatar_offset_y), -20);
    await assertFileExists(firstProfile.avatar_url);
    await assertFileExists(firstProfile.avatar_original_url);

    const second = await submitAvatar(token, {
      original: true,
      zoom: 175,
      offsetX: -30,
      offsetY: -40.25,
    });
    assert.equal(second.status, 200);
    const secondProfile = second.body.profile;
    assert.notEqual(secondProfile.avatar_url, firstProfile.avatar_url);
    assert.notEqual(secondProfile.avatar_original_url, firstProfile.avatar_original_url);
    assert.equal(Number(secondProfile.avatar_zoom), 175);
    await assertFileMissing(firstProfile.avatar_url);
    await assertFileMissing(firstProfile.avatar_original_url);
    await assertFileExists(secondProfile.avatar_url);
    await assertFileExists(secondProfile.avatar_original_url);

    const cropOnly = await submitAvatar(token, {
      zoom: 200,
      offsetX: -50,
      offsetY: -60,
    });
    assert.equal(cropOnly.status, 200);
    const cropProfile = cropOnly.body.profile;
    assert.notEqual(cropProfile.avatar_url, secondProfile.avatar_url);
    assert.equal(cropProfile.avatar_original_url, secondProfile.avatar_original_url);
    assert.equal(Number(cropProfile.avatar_zoom), 200);
    await assertFileMissing(secondProfile.avatar_url);
    await assertFileExists(cropProfile.avatar_url);
    await assertFileExists(cropProfile.avatar_original_url);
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
