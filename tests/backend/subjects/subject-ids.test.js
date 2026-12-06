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

const OVERSIZED = ["2147483648", "99999999999", "9007199254740991"];

test("subject ids and timetableId above the integer range return 404 or 400, not 500", async () => {
  let userId;
  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        email: `cadence-subj-ids-${randomUUID()}@example.test`,
        password: "Cadence-subjids-password-2026!",
      });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    const auth = `Bearer ${signup.body.token}`;
    const api = (method, url, body) => {
      const req = request(app)[method](url).set("Authorization", auth);
      return body ? req.send(body) : req;
    };

    const created = await api("post", "/api/subjects", { name: "Subject Ids", color: "#14b8a6" });
    assert.equal(created.status, 201);
    const subject = created.body.subject;

    for (const big of OVERSIZED) {
      const detail = await api("get", `/api/subjects/${big}/detail`);
      assert.equal(detail.status, 404, `GET detail ${big}`);

      const patch = await api("patch", `/api/subjects/${big}`, { name: "x", color: "#14b8a6" });
      assert.equal(patch.status, 404, `PATCH ${big}`);

      const del = await api("delete", `/api/subjects/${big}`);
      assert.equal(del.status, 404, `DELETE ${big}`);

      const list = await api("get", `/api/subjects?timetableId=${big}`);
      assert.equal(list.status, 400, `list timetableId ${big}`);

      const ownedDetail = await api("get", `/api/subjects/${subject.id}/detail?timetableId=${big}`);
      assert.equal(ownedDetail.status, 400, `detail timetableId ${big}`);
    }

    // The real subject is untouched.
    const list = await api("get", "/api/subjects");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.subjects.map((s) => s.id), [subject.id]);
  } finally {
    if (userId) await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
});

after(async () => {
  await pool.end();
});
