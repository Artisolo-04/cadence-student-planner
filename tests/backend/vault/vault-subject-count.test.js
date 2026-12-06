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

test("subject vault deletion does not count URL-backed PDFs as unlinked files", async () => {
  const userIds = [];
  try {
    const signup = await request(app).post("/api/auth/signup").send({
      email: "cadence-vault-url-pdf-" + randomUUID() + "@example.test",
      password: "Cadence-vault-count-password-2026!",
    });
    if (signup.body?.user?.id) userIds.push(signup.body.user.id);
    assert.equal(signup.status, 201);

    const subjectRes = await request(app)
      .post("/api/subjects")
      .set("Authorization", "Bearer " + signup.body.token)
      .send({ name: "URL PDF count probe", color: "#14b8a6" });
    assert.equal(subjectRes.status, 201);

    await pool.query(
      `INSERT INTO subject_resources
         (user_id, subject_id, resource_type, title, url_path)
       VALUES ($1, $2, 'pdf', $3, 'https://example.test/probe.pdf')`,
      [
        signup.body.user.id,
        subjectRes.body.subject.id,
        "URL PDF " + randomUUID(),
      ]
    );

    const deleted = await request(app)
      .delete("/api/vault/subjects/" + subjectRes.body.subject.id)
      .set("Authorization", "Bearer " + signup.body.token);

    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.rowsDeleted, 1);
    assert.equal(deleted.body.filesUnlinked, 0);
  } finally {
    if (userIds.length) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [userIds]);
    }
  }
});

after(async () => {
  await pool.end();
});
