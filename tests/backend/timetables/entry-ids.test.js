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

const OVERSIZED = [2147483648, 99999999999, Number.MAX_SAFE_INTEGER];

test("entry bodies with ids above the integer range return 400, not 500", async () => {
  let userId;
  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        email: `cadence-tt-entryids-${randomUUID()}@example.test`,
        password: "Cadence-entryids-password-2026!",
      });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    const auth = `Bearer ${signup.body.token}`;
    const api = (method, url, body) => {
      const req = request(app)[method](url).set("Authorization", auth);
      return body ? req.send(body) : req;
    };

    const ws = (await api("post", "/api/timetables", { name: "Entry Ids" })).body.timetable;
    const base = `/api/timetables/${ws.id}`;
    const slot = (await api("post", `${base}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;
    const subject = (
      await api("post", "/api/subjects", { name: "Entry Ids Subject", color: "#14b8a6" })
    ).body.subject;
    assert.ok(slot && subject);

    for (const big of OVERSIZED) {
      const calls = [
        ["post", `${base}/entries`, { slotId: slot.id, dayOfWeek: 1, subjectId: big }],
        ["post", `${base}/entries`, { slotId: big, dayOfWeek: 1, subjectId: subject.id }],
        ["post", `${base}/entries`, { slotId: slot.id, endSlotId: big, dayOfWeek: 1, subjectId: subject.id }],
        ["patch", `${base}/entries/1`, { slotId: slot.id, dayOfWeek: 1, subjectId: big }],
        ["post", `${base}/entries/batch`, { operations: [{ op: "delete", entryId: big }] }],
        ["post", `${base}/entries/batch`, { operations: [{ op: "update", entryId: big, slotId: slot.id, dayOfWeek: 1, subjectId: subject.id }] }],
        ["post", `${base}/entries/batch`, { operations: [{ op: "create", tempId: "t1", slotId: slot.id, dayOfWeek: 1, subjectId: big }] }],
        ["post", `${base}/entries/batch`, { operations: [{ op: "create", tempId: "t2", slotId: big, dayOfWeek: 1, subjectId: subject.id }] }],
      ];
      for (const [method, url, body] of calls) {
        const res = await api(method, url, body);
        assert.equal(res.status, 400, `${method.toUpperCase()} ${url} ${JSON.stringify(body)}`);
      }
    }

    const detail = await api("get", base);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.entries, []);
  } finally {
    if (userId) await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
});

after(async () => {
  await pool.end();
});
