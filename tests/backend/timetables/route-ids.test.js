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

const OVERSIZED_IDS = ["2147483648", "99999999999", "9007199254740991"];

test("ids above the Postgres INTEGER range return 404, not 500", async () => {
  let userId;
  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        email: `cadence-tt-routeids-${randomUUID()}@example.test`,
        password: "Cadence-routeids-password-2026!",
      });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    const auth = `Bearer ${signup.body.token}`;

    const owned = await request(app)
      .post("/api/timetables")
      .set("Authorization", auth)
      .send({ name: "Route Id Test" });
    assert.equal(owned.status, 201);
    const ownedId = owned.body.timetable.id;

    for (const id of OVERSIZED_IDS) {
      const base = `/api/timetables/${id}`;
      const calls = [
        ["get", base],
        ["patch", base, { name: "x" }],
        ["delete", base],
        ["patch", `${base}/my-group`, { myGroup: "g1" }],
        ["put", `${base}/days`, { days: [1] }],
        ["delete", `/api/timetables/${ownedId}/slots/${id}`],
        ["delete", `/api/timetables/${ownedId}/entries/${id}`],
      ];
      for (const [method, url, body] of calls) {
        let req = request(app)[method](url).set("Authorization", auth);
        if (body) req = req.send(body);
        const res = await req;
        assert.equal(res.status, 404, `${method.toUpperCase()} ${url}`);
      }
    }
  } finally {
    if (userId) await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
});

after(async () => {
  await pool.end();
});
