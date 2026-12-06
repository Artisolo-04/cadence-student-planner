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

test("authenticated user can create and update their profile", async () => {
  const email = `cadence-profile-${randomUUID()}@example.test`;
  const password = "Cadence-profile-password-2026!";
  let userId;

  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email, password });

    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    const token = signup.body.token;

    const initialProfile = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${token}`);

    assert.equal(initialProfile.status, 200);
    assert.equal(initialProfile.body.profile, null);

    const invalidUpdate = await request(app)
      .put("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        fullName: " ",
        faculty: "Test Faculty",
        classYear: "Year 1",
      });

    assert.equal(invalidUpdate.status, 400);

    const savedProfile = await request(app)
      .put("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        fullName: "  Cadence Profile Test  ",
        faculty: "  Test Faculty  ",
        classYear: "  Year 1  ",
      });

    assert.equal(savedProfile.status, 200);
    assert.equal(savedProfile.body.profile.full_name, "Cadence Profile Test");
    assert.equal(savedProfile.body.profile.faculty, "Test Faculty");
    assert.equal(savedProfile.body.profile.class_year, "Year 1");

    const updatedProfile = await request(app)
      .put("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        fullName: "Cadence Profile Updated",
        faculty: "Test Faculty",
        classYear: "Year 2",
      });

    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.profile.full_name, "Cadence Profile Updated");
    assert.equal(updatedProfile.body.profile.class_year, "Year 2");
  } finally {
    if (userId) {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
  }
});

after(async () => {
  await pool.end();
});
