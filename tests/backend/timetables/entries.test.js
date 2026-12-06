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

const PASSWORD = "Cadence-entries-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-tt-entries-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body && res.body.user && res.body.user.id) {
    createdUserIds.push(res.body.user.id);
  }
  assert.equal(res.status, 201);
  return { id: res.body.user.id, token: res.body.token };
}

function api(token, method, url, body) {
  const req = request(app)[method](url).set("Authorization", bearer(token));
  return body === undefined ? req : req.send(body);
}

async function createWorkspace(token, name) {
  const res = await api(token, "post", "/api/timetables", { name });
  assert.equal(res.status, 201);
  return res.body.timetable;
}

async function addSlot(token, wsId, startTime, endTime) {
  const res = await api(token, "post", `/api/timetables/${wsId}/slots`, { startTime, endTime });
  assert.equal(res.status, 201);
  return res.body.slot;
}

async function addSubject(token, name) {
  const res = await api(token, "post", "/api/subjects", { name, color: "#14b8a6" });
  assert.equal(res.status, 201);
  return res.body.subject;
}

// One user, one workspace, three consecutive slots, three subjects.
async function setup(createdUserIds, label) {
  const user = await signUp(createdUserIds, label);
  const ws = await createWorkspace(user.token, `Entries ${label}`);
  const s1 = await addSlot(user.token, ws.id, "09:00", "10:00");
  const s2 = await addSlot(user.token, ws.id, "10:00", "11:00");
  const s3 = await addSlot(user.token, ws.id, "11:00", "12:00");
  const a = await addSubject(user.token, "Subject A");
  const b = await addSubject(user.token, "Subject B");
  const c = await addSubject(user.token, "Subject C");
  return { user, ws, slots: [s1, s2, s3], subjects: { a, b, c } };
}

function postEntry(env, body) {
  return api(env.user.token, "post", `/api/timetables/${env.ws.id}/entries`, body);
}

function patchEntry(env, entryId, body) {
  return api(env.user.token, "patch", `/api/timetables/${env.ws.id}/entries/${entryId}`, body);
}

function deleteEntry(env, entryId) {
  return api(env.user.token, "delete", `/api/timetables/${env.ws.id}/entries/${entryId}`);
}

async function getDetail(token, wsId) {
  const res = await api(token, "get", `/api/timetables/${wsId}`);
  assert.equal(res.status, 200);
  return res.body;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("entry routes reject missing tokens", async () => {
  const post = await request(app).post("/api/timetables/1/entries").send({});
  assert.equal(post.status, 401);
  const patch = await request(app).patch("/api/timetables/1/entries/1").send({});
  assert.equal(patch.status, 401);
  const del = await request(app).delete("/api/timetables/1/entries/1");
  assert.equal(del.status, 401);
});

test("creating an entry validates input and stores nothing on failure", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "validate");
    const slotId = env.slots[0].id;
    const subjectId = env.subjects.a.id;

    const invalidBodies = [
      {},
      { slotId, dayOfWeek: 1 },
      { dayOfWeek: 1, subjectId },
      { slotId, subjectId },
      { slotId: String(slotId), dayOfWeek: 1, subjectId },
      { slotId: 0, dayOfWeek: 1, subjectId },
      { slotId, dayOfWeek: 1, subjectId: -1 },
      { slotId, endSlotId: 0, dayOfWeek: 1, subjectId },
      { slotId, dayOfWeek: 7, subjectId },
      { slotId, dayOfWeek: -1, subjectId },
      { slotId, dayOfWeek: 1.5, subjectId },
      { slotId, dayOfWeek: 1, subjectId, groupTag: "g3" },
      { slotId, dayOfWeek: 1, subjectId, groupTag: "G1" },
      { slotId, dayOfWeek: 1, subjectId, room: 5 },
      { slotId, dayOfWeek: 1, subjectId, room: "x".repeat(101) },
    ];
    for (const body of invalidBodies) {
      const res = await postEntry(env, body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
      assert.equal(typeof res.body.error, "string");
    }

    const arrayBody = await postEntry(env, []);
    assert.equal(arrayBody.status, 400);

    // A span that ends before it starts is rejected by the model.
    const reversed = await postEntry(env, {
      slotId: env.slots[2].id,
      endSlotId: env.slots[0].id,
      dayOfWeek: 1,
      subjectId,
    });
    assert.equal(reversed.status, 400);

    assert.deepEqual((await getDetail(env.user.token, env.ws.id)).entries, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("creating entries: stored fields, repeat skip, adjacent merge, version bumps", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "create");
    const [s1, s2] = env.slots;
    const a = env.subjects.a;

    const first = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(first.status, 201);
    assert.equal(first.body.entry.start_slot_id, s1.id);
    assert.equal(first.body.entry.end_slot_id, s1.id);
    assert.equal(first.body.entry.day_of_week, 1);
    assert.equal(first.body.entry.subject_id, a.id);
    assert.equal(first.body.entry.group_tag, "all");
    assert.equal(first.body.entry.room, null);
    assert.deepEqual(first.body.deletedIds, []);
    assert.deepEqual(first.body.createdFragments, []);
    assert.equal(first.body.currentVersion, 1);

    let detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.entries.length, 1);
    assert.equal(detail.entries[0].id, first.body.entry.id);
    assert.equal(detail.entries[0].subject_name, "Subject A");
    assert.equal(detail.entries[0].subject_color, "#14b8a6");
    assert.equal(detail.currentVersion, 1);

    // Repeating the same cell is skipped and changes nothing.
    const repeat = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.skipped, true);
    assert.equal(repeat.body.reason, "covered_by_all");
    assert.equal(repeat.body.entry.id, first.body.entry.id);
    assert.equal(repeat.body.currentVersion, 1);
    assert.equal((await getDetail(env.user.token, env.ws.id)).entries.length, 1);

    // The same subject in the next slot merges into one spanning entry.
    const merged = await postEntry(env, { slotId: s2.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(merged.status, 201);
    assert.equal(merged.body.entry.start_slot_id, s1.id);
    assert.equal(merged.body.entry.end_slot_id, s2.id);
    assert.deepEqual(merged.body.deletedIds, [first.body.entry.id]);
    assert.equal(merged.body.currentVersion, 2);

    detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.entries.length, 1);
    assert.equal(detail.entries[0].start_slot_id, s1.id);
    assert.equal(detail.entries[0].end_slot_id, s2.id);
    assert.equal(detail.currentVersion, 2);

    // Room is trimmed, and a blank room is stored as null.
    const withRoom = await postEntry(env, {
      slotId: s1.id,
      dayOfWeek: 3,
      subjectId: a.id,
      room: "  Lab 1  ",
    });
    assert.equal(withRoom.status, 201);
    assert.equal(withRoom.body.entry.room, "Lab 1");

    const blankRoom = await postEntry(env, {
      slotId: s1.id,
      dayOfWeek: 4,
      subjectId: a.id,
      room: "   ",
    });
    assert.equal(blankRoom.status, 201);
    assert.equal(blankRoom.body.entry.room, null);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a different subject replaces a cell, and a middle cell splits a span", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "replace");
    const [s1, s2, s3] = env.slots;
    const { a, b } = env.subjects;

    // Replace on day 2.
    const original = await postEntry(env, { slotId: s1.id, dayOfWeek: 2, subjectId: a.id });
    assert.equal(original.status, 201);
    const replacement = await postEntry(env, { slotId: s1.id, dayOfWeek: 2, subjectId: b.id });
    assert.equal(replacement.status, 201);
    assert.deepEqual(replacement.body.deletedIds, [original.body.entry.id]);
    assert.equal(replacement.body.entry.subject_id, b.id);

    let day2 = (await getDetail(env.user.token, env.ws.id)).entries.filter((e) => e.day_of_week === 2);
    assert.equal(day2.length, 1);
    assert.equal(day2[0].subject_id, b.id);

    // Split on day 5: A spans all three slots, B takes the middle one.
    const span = await postEntry(env, {
      slotId: s1.id,
      endSlotId: s3.id,
      dayOfWeek: 5,
      subjectId: a.id,
    });
    assert.equal(span.status, 201);
    assert.equal(span.body.entry.end_slot_id, s3.id);

    const middle = await postEntry(env, { slotId: s2.id, dayOfWeek: 5, subjectId: b.id });
    assert.equal(middle.status, 201);
    assert.equal(middle.body.entry.subject_id, b.id);
    assert.ok(middle.body.deletedIds.includes(span.body.entry.id));
    assert.equal(middle.body.createdFragments.length, 2);

    const day5 = (await getDetail(env.user.token, env.ws.id)).entries
      .filter((e) => e.day_of_week === 5)
      .sort((x, y) => x.start_slot_id - y.start_slot_id);
    assert.deepEqual(
      day5.map((e) => [e.subject_id, e.start_slot_id, e.end_slot_id]),
      [
        [a.id, s1.id, s1.id],
        [b.id, s2.id, s2.id],
        [a.id, s3.id, s3.id],
      ]
    );
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("group entries can share a cell, and an all-groups entry replaces both", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "groups");
    const s1 = env.slots[0];
    const { a, b, c } = env.subjects;

    const g1 = await postEntry(env, { slotId: s1.id, dayOfWeek: 6, subjectId: a.id, groupTag: "g1" });
    assert.equal(g1.status, 201);
    assert.equal(g1.body.entry.group_tag, "g1");

    const g2 = await postEntry(env, { slotId: s1.id, dayOfWeek: 6, subjectId: b.id, groupTag: "g2" });
    assert.equal(g2.status, 201);
    assert.equal(g2.body.entry.group_tag, "g2");

    let day6 = (await getDetail(env.user.token, env.ws.id)).entries.filter((e) => e.day_of_week === 6);
    assert.equal(day6.length, 2);

    const all = await postEntry(env, { slotId: s1.id, dayOfWeek: 6, subjectId: c.id });
    assert.equal(all.status, 201);
    assert.deepEqual(
      [...all.body.deletedIds].sort((x, y) => x - y),
      [g1.body.entry.id, g2.body.entry.id].sort((x, y) => x - y)
    );

    day6 = (await getDetail(env.user.token, env.ws.id)).entries.filter((e) => e.day_of_week === 6);
    assert.equal(day6.length, 1);
    assert.equal(day6[0].subject_id, c.id);
    assert.equal(day6[0].group_tag, "all");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("updating an entry moves it, keeps its id, and validates input", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "update");
    const [s1, s2] = env.slots;
    const { a, b } = env.subjects;

    const created = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(created.status, 201);
    const entryId = created.body.entry.id;

    const moved = await patchEntry(env, entryId, { slotId: s2.id, dayOfWeek: 2, subjectId: a.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.entry.id, entryId);
    assert.equal(moved.body.entry.day_of_week, 2);
    assert.equal(moved.body.entry.start_slot_id, s2.id);
    assert.ok(moved.body.currentVersion > created.body.currentVersion);

    const changedSubject = await patchEntry(env, entryId, { slotId: s2.id, dayOfWeek: 2, subjectId: b.id });
    assert.equal(changedSubject.status, 200);
    assert.equal(changedSubject.body.entry.id, entryId);
    assert.equal(changedSubject.body.entry.subject_id, b.id);

    let entries = (await getDetail(env.user.token, env.ws.id)).entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, entryId);
    assert.equal(entries[0].subject_id, b.id);
    assert.equal(entries[0].day_of_week, 2);

    const invalid = await patchEntry(env, entryId, { slotId: s2.id, dayOfWeek: 9, subjectId: b.id });
    assert.equal(invalid.status, 400);

    const missing = await patchEntry(env, 2147483647, { slotId: s2.id, dayOfWeek: 2, subjectId: b.id });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, "Entry not found");

    const unknownSubject = await patchEntry(env, entryId, { slotId: s2.id, dayOfWeek: 2, subjectId: 2147483647 });
    assert.equal(unknownSubject.status, 404);
    assert.equal(unknownSubject.body.error, "Subject not found");

    // The failed calls changed nothing.
    entries = (await getDetail(env.user.token, env.ws.id)).entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0].subject_id, b.id);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("clearing an entry removes it, bumps the version, and a repeat returns 404", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "clear");
    const created = await postEntry(env, {
      slotId: env.slots[0].id,
      dayOfWeek: 1,
      subjectId: env.subjects.a.id,
    });
    assert.equal(created.status, 201);
    const entryId = created.body.entry.id;

    const cleared = await deleteEntry(env, entryId);
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.id, entryId);
    assert.ok(cleared.body.currentVersion > created.body.currentVersion);

    assert.deepEqual((await getDetail(env.user.token, env.ws.id)).entries, []);

    const again = await deleteEntry(env, entryId);
    assert.equal(again.status, 404);
    assert.equal(again.body.error, "Entry not found");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("entries are isolated between users, workspaces, and subjects", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const intruderSubject = await addSubject(intruder.token, "Intruder Subject");
    const otherWs = await createWorkspace(env.user.token, "Owner Other Workspace");
    const otherSlot = await addSlot(env.user.token, otherWs.id, "09:00", "10:00");

    const created = await postEntry(env, {
      slotId: env.slots[0].id,
      dayOfWeek: 1,
      subjectId: env.subjects.a.id,
    });
    assert.equal(created.status, 201);
    const entryId = created.body.entry.id;
    const base = `/api/timetables/${env.ws.id}/entries`;

    // Intruder against the owner's workspace (valid bodies, so ownership decides).
    const validBody = { slotId: env.slots[1].id, dayOfWeek: 1, subjectId: intruderSubject.id };
    const create = await api(intruder.token, "post", base, validBody);
    assert.equal(create.status, 404);
    assert.equal(create.body.error, "Workspace not found");
    const update = await api(intruder.token, "patch", `${base}/${entryId}`, validBody);
    assert.equal(update.status, 404);
    const clear = await api(intruder.token, "delete", `${base}/${entryId}`);
    assert.equal(clear.status, 404);

    // Owner using someone else's subject.
    const foreignSubject = await postEntry(env, {
      slotId: env.slots[1].id,
      dayOfWeek: 1,
      subjectId: intruderSubject.id,
    });
    assert.equal(foreignSubject.status, 404);
    assert.equal(foreignSubject.body.error, "Subject not found");

    // Owner using a slot from another workspace.
    const foreignSlot = await postEntry(env, {
      slotId: otherSlot.id,
      dayOfWeek: 1,
      subjectId: env.subjects.b.id,
    });
    assert.equal(foreignSlot.status, 400);

    // Owner addressing the entry through the wrong workspace.
    const wrongWsUpdate = await api(
      env.user.token,
      "patch",
      `/api/timetables/${otherWs.id}/entries/${entryId}`,
      { slotId: otherSlot.id, dayOfWeek: 1, subjectId: env.subjects.a.id }
    );
    assert.equal(wrongWsUpdate.status, 404);
    const wrongWsClear = await api(
      env.user.token,
      "delete",
      `/api/timetables/${otherWs.id}/entries/${entryId}`
    );
    assert.equal(wrongWsClear.status, 404);

    // Nothing changed.
    const entries = (await getDetail(env.user.token, env.ws.id)).entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, entryId);
    assert.equal(entries[0].subject_id, env.subjects.a.id);
    assert.deepEqual((await getDetail(env.user.token, otherWs.id)).entries, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a slot removes the entries that use it and reports the count", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "slotdel");
    const [s1, , s3] = env.slots;
    const a = env.subjects.a;

    const onS1 = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    const onS3 = await postEntry(env, { slotId: s3.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(onS1.status, 201);
    assert.equal(onS3.status, 201);

    const del = await api(
      env.user.token,
      "delete",
      `/api/timetables/${env.ws.id}/slots/${s1.id}`
    );
    assert.equal(del.status, 200);
    assert.deepEqual(del.body, { id: s1.id, cascadedEntries: 1 });

    const entries = (await getDetail(env.user.token, env.ws.id)).entries;
    assert.deepEqual(entries.map((e) => e.id), [onS3.body.entry.id]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a slot edit that would reverse an entry span returns 409 and changes nothing", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "reverse");
    const [s1, s2] = env.slots;

    const span = await postEntry(env, {
      slotId: s1.id,
      endSlotId: s2.id,
      dayOfWeek: 1,
      subjectId: env.subjects.a.id,
    });
    assert.equal(span.status, 201);

    // Moving the first slot after the second would put the span's start after its end.
    const edit = await api(
      env.user.token,
      "patch",
      `/api/timetables/${env.ws.id}/slots/${s1.id}`,
      { startTime: "12:00", endTime: "13:00" }
    );
    assert.equal(edit.status, 409);
    assert.equal(typeof edit.body.error, "string");

    const detail = await getDetail(env.user.token, env.ws.id);
    const slot = detail.slots.find((s) => s.id === s1.id);
    assert.equal(slot.start_time, "09:00:00");
    assert.equal(detail.entries.length, 1);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a workspace removes its entries and snapshots", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "cascade");
    const created = await postEntry(env, {
      slotId: env.slots[0].id,
      dayOfWeek: 1,
      subjectId: env.subjects.a.id,
    });
    assert.equal(created.status, 201);

    const count = (table) =>
      pool
        .query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE timetable_id = $1`, [env.ws.id])
        .then((r) => r.rows[0].n);

    assert.equal(await count("timetable_entries"), 1);
    assert.ok((await count("timetable_snapshots")) >= 1);

    const del = await api(env.user.token, "delete", `/api/timetables/${env.ws.id}`);
    assert.equal(del.status, 200);

    assert.equal(await count("timetable_entries"), 0);
    assert.equal(await count("timetable_snapshots"), 0);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
