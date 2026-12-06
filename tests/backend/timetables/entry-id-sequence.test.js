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

test("undo and redo never hand out an entry id that was already issued", async () => {
  let userId;
  try {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        email: `cadence-tt-idseq-${randomUUID()}@example.test`,
        password: "Cadence-idseq-password-2026!",
      });
    assert.equal(signup.status, 201);
    userId = signup.body.user.id;
    const auth = `Bearer ${signup.body.token}`;
    const api = (method, url, body) => {
      const req = request(app)[method](url).set("Authorization", auth);
      return body === undefined ? req : req.send(body);
    };

    const subject = (await api("post", "/api/subjects", { name: "Id Sequence", color: "#14b8a6" })).body.subject;
    const w1 = (await api("post", "/api/timetables", { name: "Seq W1" })).body.timetable;
    const w2 = (await api("post", "/api/timetables", { name: "Seq W2" })).body.timetable;
    const w1Slot = (await api("post", `/api/timetables/${w1.id}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;
    const w2Slot = (await api("post", `/api/timetables/${w2.id}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;

    const entryBody = (slot, day) => ({ slotId: slot.id, dayOfWeek: day, subjectId: subject.id });

    // Two entries in W1.
    assert.equal((await api("post", `/api/timetables/${w1.id}/entries`, entryBody(w1Slot, 1))).status, 201);
    assert.equal((await api("post", `/api/timetables/${w1.id}/entries`, entryBody(w1Slot, 2))).status, 201);

    // An id is issued in W2 and then removed, so it no longer exists in the table.
    const issued = await api("post", `/api/timetables/${w2.id}/entries`, entryBody(w2Slot, 1));
    assert.equal(issued.status, 201);
    const issuedId = issued.body.entry.id;
    assert.equal((await api("delete", `/api/timetables/${w2.id}/entries/${issuedId}`)).status, 200);

    // Undo then redo in W1 re-inserts an entry with its original id.
    assert.equal((await api("post", `/api/timetables/${w1.id}/entries/undo`)).status, 200);
    assert.equal((await api("post", `/api/timetables/${w1.id}/entries/redo`)).status, 200);

    // New ids must keep moving forward.
    const next = await api("post", `/api/timetables/${w2.id}/entries`, entryBody(w2Slot, 3));
    assert.equal(next.status, 201);
    assert.ok(
      next.body.entry.id > issuedId,
      `new entry id ${next.body.entry.id} must be greater than already issued id ${issuedId}`
    );
  } finally {
    if (userId) await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
});

after(async () => {
  await pool.end();
});
