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

const PASSWORD = "Cadence-history-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-tt-history-${label}-${randomUUID()}@example.test`;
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
  const ws = await createWorkspace(user.token, `History ${label}`);
  const s1 = await addSlot(user.token, ws.id, "09:00", "10:00");
  const s2 = await addSlot(user.token, ws.id, "10:00", "11:00");
  const s3 = await addSlot(user.token, ws.id, "11:00", "12:00");
  const a = await addSubject(user.token, "Subject A");
  const b = await addSubject(user.token, "Subject B");
  const c = await addSubject(user.token, "Subject C");
  return { user, ws, slots: [s1, s2, s3], subjects: { a, b, c } };
}

const wsUrl = (env) => `/api/timetables/${env.ws.id}`;
const postEntry = (env, body) => api(env.user.token, "post", `${wsUrl(env)}/entries`, body);
const patchEntry = (env, id, body) => api(env.user.token, "patch", `${wsUrl(env)}/entries/${id}`, body);
const deleteEntry = (env, id) => api(env.user.token, "delete", `${wsUrl(env)}/entries/${id}`);
const undo = (env) => api(env.user.token, "post", `${wsUrl(env)}/entries/undo`);
const redo = (env) => api(env.user.token, "post", `${wsUrl(env)}/entries/redo`);
const checkpoint = (env) => api(env.user.token, "post", `${wsUrl(env)}/entries/checkpoint`);
const postBatch = (env, operations) =>
  api(env.user.token, "post", `${wsUrl(env)}/entries/batch`, { operations });

async function getDetail(token, wsId) {
  const res = await api(token, "get", `/api/timetables/${wsId}`);
  assert.equal(res.status, 200);
  return res.body;
}

const sortedIds = (entries) => entries.map((e) => e.id).sort((x, y) => x - y);

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("history and batch routes reject missing tokens", async () => {
  for (const url of [
    "/api/timetables/1/entries/checkpoint",
    "/api/timetables/1/entries/undo",
    "/api/timetables/1/entries/redo",
    "/api/timetables/1/entries/batch",
  ]) {
    const res = await request(app).post(url).send({});
    assert.equal(res.status, 401, url);
  }
});

test("a fresh workspace has nothing to undo or redo, and a no-change checkpoint keeps version 0", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "fresh");

    const noUndo = await undo(env);
    assert.equal(noUndo.status, 409);
    assert.equal(noUndo.body.error, "Nothing to undo");

    const noRedo = await redo(env);
    assert.equal(noRedo.status, 409);
    assert.equal(noRedo.body.error, "Nothing to redo");

    const cp = await checkpoint(env);
    assert.equal(cp.status, 200);
    assert.deepEqual(cp.body, { currentVersion: 0 });

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 0);
    assert.equal(Number(detail.maxVersion), 0);

    assert.equal((await undo(env)).status, 409);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("undo and redo walk back and forward through created entries", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "walk");
    const s1 = env.slots[0];
    const { a, b } = env.subjects;

    const first = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    const second = await postEntry(env, { slotId: s1.id, dayOfWeek: 2, subjectId: b.id });
    assert.equal(first.body.currentVersion, 1);
    assert.equal(second.body.currentVersion, 2);
    const firstId = first.body.entry.id;
    const secondId = second.body.entry.id;

    let detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 2);
    assert.equal(Number(detail.maxVersion), 2);

    const u1 = await undo(env);
    assert.equal(u1.status, 200);
    assert.equal(u1.body.currentVersion, 1);
    assert.deepEqual(sortedIds(u1.body.entries), [firstId]);

    detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 1);
    assert.equal(Number(detail.maxVersion), 2);
    assert.deepEqual(sortedIds(detail.entries), [firstId]);

    const u2 = await undo(env);
    assert.equal(u2.status, 200);
    assert.equal(u2.body.currentVersion, 0);
    assert.deepEqual(u2.body.entries, []);

    const u3 = await undo(env);
    assert.equal(u3.status, 409);
    assert.equal(u3.body.error, "Nothing to undo");

    const r1 = await redo(env);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.currentVersion, 1);
    assert.deepEqual(sortedIds(r1.body.entries), [firstId]);
    assert.equal(r1.body.entries[0].subject_id, a.id);

    const r2 = await redo(env);
    assert.equal(r2.status, 200);
    assert.equal(r2.body.currentVersion, 2);
    assert.deepEqual(sortedIds(r2.body.entries), [firstId, secondId].sort((x, y) => x - y));

    const r3 = await redo(env);
    assert.equal(r3.status, 409);
    assert.equal(r3.body.error, "Nothing to redo");

    detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 2);
    assert.deepEqual(sortedIds(detail.entries), [firstId, secondId].sort((x, y) => x - y));
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("undo and redo restore updates and clears with the original entry id", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "restore");
    const [s1, s2] = env.slots;
    const a = env.subjects.a;

    const created = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    const id = created.body.entry.id;

    const moved = await patchEntry(env, id, { slotId: s2.id, dayOfWeek: 2, subjectId: a.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.currentVersion, 2);

    const undoMove = await undo(env);
    assert.equal(undoMove.status, 200);
    assert.equal(undoMove.body.entries.length, 1);
    assert.equal(undoMove.body.entries[0].id, id);
    assert.equal(undoMove.body.entries[0].day_of_week, 1);
    assert.equal(undoMove.body.entries[0].start_slot_id, s1.id);

    const redoMove = await redo(env);
    assert.equal(redoMove.status, 200);
    assert.equal(redoMove.body.entries[0].id, id);
    assert.equal(redoMove.body.entries[0].day_of_week, 2);
    assert.equal(redoMove.body.entries[0].start_slot_id, s2.id);

    const cleared = await deleteEntry(env, id);
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.currentVersion, 3);
    assert.deepEqual((await getDetail(env.user.token, env.ws.id)).entries, []);

    const undoClear = await undo(env);
    assert.equal(undoClear.status, 200);
    assert.equal(undoClear.body.entries.length, 1);
    assert.equal(undoClear.body.entries[0].id, id);
    assert.equal(undoClear.body.entries[0].day_of_week, 2);

    const redoClear = await redo(env);
    assert.equal(redoClear.status, 200);
    assert.deepEqual(redoClear.body.entries, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a new change after an undo discards the redo history", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "branch");
    const s1 = env.slots[0];
    const { a, b, c } = env.subjects;

    const first = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    await postEntry(env, { slotId: s1.id, dayOfWeek: 2, subjectId: b.id });

    assert.equal((await undo(env)).status, 200);

    const branch = await postEntry(env, { slotId: s1.id, dayOfWeek: 3, subjectId: c.id });
    assert.equal(branch.status, 201);
    assert.equal(branch.body.currentVersion, 2);

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 2);
    assert.equal(Number(detail.maxVersion), 2);

    const noRedo = await redo(env);
    assert.equal(noRedo.status, 409);
    assert.equal(noRedo.body.error, "Nothing to redo");

    // The discarded second entry is gone for good; undo goes back to just the first.
    const back = await undo(env);
    assert.equal(back.status, 200);
    assert.deepEqual(sortedIds(back.body.entries), [first.body.entry.id]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("undo returns 409 and changes nothing when an earlier state needs a deleted slot", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "fk");
    const s1 = env.slots[0];

    const created = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: env.subjects.a.id });
    assert.equal(created.status, 201);
    const cleared = await deleteEntry(env, created.body.entry.id);
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.currentVersion, 2);

    const slotDelete = await api(env.user.token, "delete", `${wsUrl(env)}/slots/${s1.id}`);
    assert.equal(slotDelete.status, 200);

    const failed = await undo(env);
    assert.equal(failed.status, 409);
    assert.equal(
      failed.body.error,
      "Can't undo: a slot or subject from that earlier state no longer exists"
    );

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 2);
    assert.deepEqual(detail.entries, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("checkpoint records an unsaved change as a new version", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "checkpoint");
    const [, s2] = env.slots;
    const a = env.subjects.a;

    const created = await postEntry(env, { slotId: env.slots[0].id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(created.body.currentVersion, 1);

    // No change since the last snapshot: the version stays the same.
    const same = await checkpoint(env);
    assert.equal(same.status, 200);
    assert.deepEqual(same.body, { currentVersion: 1 });

    // Simulate a change that did not go through the history-aware routes.
    await pool.query(
      `INSERT INTO timetable_entries (timetable_id, slot_id, end_slot_id, day_of_week, subject_id, group_tag)
       VALUES ($1, $2, $2, 3, $3, 'all')`,
      [env.ws.id, s2.id, a.id]
    );

    const recorded = await checkpoint(env);
    assert.equal(recorded.status, 200);
    assert.deepEqual(recorded.body, { currentVersion: 2 });

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 2);
    assert.equal(Number(detail.maxVersion), 2);
    assert.equal(detail.entries.length, 2);

    // Undo returns to the state before the checkpointed change.
    const back = await undo(env);
    assert.equal(back.status, 200);
    assert.deepEqual(sortedIds(back.body.entries), [created.body.entry.id]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("batch rejects malformed requests and operations without writing anything", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "batchbad");
    const slotId = env.slots[0].id;
    const subjectId = env.subjects.a.id;
    const url = `${wsUrl(env)}/entries/batch`;

    const badRequests = [
      {},
      [],
      { operations: [] },
      { operations: "x" },
      { operations: {} },
      { operations: Array.from({ length: 201 }, () => ({ op: "delete", entryId: 1 })) },
    ];
    for (const body of badRequests) {
      const res = await api(env.user.token, "post", url, body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body).slice(0, 40)}`);
      assert.equal(typeof res.body.error, "string");
    }

    const badOps = [
      { op: "nope" },
      null,
      "x",
      { op: "delete" },
      { op: "delete", entryId: 0 },
      { op: "update", slotId, dayOfWeek: 1, subjectId },
      { op: "create", slotId, dayOfWeek: 1, subjectId },
      { op: "create", tempId: "   ", slotId, dayOfWeek: 1, subjectId },
      { op: "create", tempId: "t", slotId, dayOfWeek: 9, subjectId },
      { op: "create", tempId: "t", slotId, dayOfWeek: 1, subjectId, groupTag: "g3" },
    ];
    for (const op of badOps) {
      const res = await postBatch(env, [op]);
      assert.equal(res.status, 400, `op ${JSON.stringify(op)}`);
      assert.equal(typeof res.body.error, "string");
    }

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.deepEqual(detail.entries, []);
    assert.equal(detail.currentVersion, 0);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("batch creates entries with temp ids, reports skips, and records one version", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "batchcreate");
    const s1 = env.slots[0];
    const { a, b } = env.subjects;

    const res = await postBatch(env, [
      { op: "create", tempId: "t1", slotId: s1.id, dayOfWeek: 1, subjectId: a.id },
      { op: "create", tempId: "t2", slotId: s1.id, dayOfWeek: 1, subjectId: a.id },
      { op: "create", tempId: "t3", slotId: s1.id, dayOfWeek: 2, subjectId: b.id },
    ]);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.created.map((item) => item.tempId), ["t1", "t3"]);
    assert.equal(res.body.created[0].entry.subject_name, "Subject A");
    assert.equal(res.body.created[0].entry.start_slot_id, s1.id);
    assert.equal(res.body.created[1].entry.subject_id, b.id);
    assert.deepEqual(res.body.updated, []);
    assert.deepEqual(res.body.deletedIds, []);
    assert.equal(res.body.currentVersion, 1);

    assert.equal(res.body.skipped.length, 1);
    assert.equal(res.body.skipped[0].tempId, "t2");
    assert.equal(res.body.skipped[0].reason, "covered_by_all");
    assert.equal(res.body.skipped[0].coveredBy.id, res.body.created[0].entry.id);

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.entries.length, 2);
    assert.equal(detail.currentVersion, 1);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a mixed batch applies as one version and undoes in one step", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "batchmixed");
    const [s1, s2] = env.slots;
    const { a, b, c } = env.subjects;

    const e1 = (await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id })).body.entry.id;
    const e2 = (await postEntry(env, { slotId: s1.id, dayOfWeek: 2, subjectId: b.id })).body.entry.id;

    const res = await postBatch(env, [
      { op: "update", entryId: e1, slotId: s2.id, dayOfWeek: 3, subjectId: a.id },
      { op: "delete", entryId: e2 },
      { op: "create", tempId: "new1", slotId: s1.id, dayOfWeek: 4, subjectId: c.id },
    ]);
    assert.equal(res.status, 200);
    assert.equal(res.body.currentVersion, 3);
    assert.deepEqual(res.body.skipped, []);
    assert.equal(res.body.updated.length, 1);
    assert.equal(res.body.updated[0].id, e1);
    assert.equal(res.body.updated[0].day_of_week, 3);
    assert.equal(res.body.updated[0].start_slot_id, s2.id);
    assert.ok(res.body.deletedIds.includes(e2));
    assert.equal(res.body.created.length, 1);
    assert.equal(res.body.created[0].tempId, "new1");
    assert.equal(res.body.created[0].entry.subject_id, c.id);
    const newId = res.body.created[0].entry.id;

    let detail = await getDetail(env.user.token, env.ws.id);
    assert.deepEqual(sortedIds(detail.entries), [e1, newId].sort((x, y) => x - y));

    // One undo reverts the whole batch.
    const back = await undo(env);
    assert.equal(back.status, 200);
    assert.equal(back.body.currentVersion, 2);
    assert.deepEqual(sortedIds(back.body.entries), [e1, e2].sort((x, y) => x - y));
    assert.equal(back.body.entries.find((e) => e.id === e1).day_of_week, 1);

    // One redo reapplies it.
    const forward = await redo(env);
    assert.equal(forward.status, 200);
    assert.equal(forward.body.currentVersion, 3);
    assert.deepEqual(sortedIds(forward.body.entries), [e1, newId].sort((x, y) => x - y));
    assert.equal(forward.body.entries.find((e) => e.id === e1).day_of_week, 3);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a failing batch is rolled back completely", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "batchatomic");
    const s1 = env.slots[0];
    const a = env.subjects.a;
    const otherWs = await createWorkspace(env.user.token, "Atomic Other");
    const otherSlot = await addSlot(env.user.token, otherWs.id, "09:00", "10:00");

    const validCreate = { op: "create", tempId: "ok", slotId: s1.id, dayOfWeek: 1, subjectId: a.id };

    const badSlot = await postBatch(env, [
      validCreate,
      { op: "create", tempId: "bad", slotId: otherSlot.id, dayOfWeek: 1, subjectId: a.id },
    ]);
    assert.equal(badSlot.status, 400);

    const missingEntry = await postBatch(env, [validCreate, { op: "delete", entryId: 2147483647 }]);
    assert.equal(missingEntry.status, 404);
    assert.ok(missingEntry.body.error.startsWith("Entry not found"));

    const detail = await getDetail(env.user.token, env.ws.id);
    assert.deepEqual(detail.entries, []);
    assert.equal(detail.currentVersion, 0);
    assert.equal(Number(detail.maxVersion), 0);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("history and batch routes are isolated between users and workspaces", async () => {
  const createdUserIds = [];
  try {
    const env = await setup(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const intruderSubject = await addSubject(intruder.token, "Intruder Subject");
    const [s1] = env.slots;
    const a = env.subjects.a;

    const otherWs = await createWorkspace(env.user.token, "Owner Other");
    const otherSlot = await addSlot(env.user.token, otherWs.id, "09:00", "10:00");
    const otherEntry = await api(env.user.token, "post", `/api/timetables/${otherWs.id}/entries`, {
      slotId: otherSlot.id,
      dayOfWeek: 1,
      subjectId: a.id,
    });
    assert.equal(otherEntry.status, 201);

    const owned = await postEntry(env, { slotId: s1.id, dayOfWeek: 1, subjectId: a.id });
    assert.equal(owned.status, 201);

    // Intruder against the owner's workspace.
    for (const action of ["checkpoint", "undo", "redo"]) {
      const res = await api(intruder.token, "post", `${wsUrl(env)}/entries/${action}`);
      assert.equal(res.status, 404, action);
      assert.equal(res.body.error, "Workspace not found");
    }
    const intruderBatch = await api(intruder.token, "post", `${wsUrl(env)}/entries/batch`, {
      operations: [
        { op: "create", tempId: "x", slotId: s1.id, dayOfWeek: 2, subjectId: intruderSubject.id },
      ],
    });
    assert.equal(intruderBatch.status, 404);
    assert.equal(intruderBatch.body.error, "Workspace not found");

    // Owner using someone else's subject in a batch.
    const foreignSubject = await postBatch(env, [
      { op: "create", tempId: "y", slotId: s1.id, dayOfWeek: 2, subjectId: intruderSubject.id },
    ]);
    assert.equal(foreignSubject.status, 404);
    assert.equal(foreignSubject.body.error, `Subject not found: ${intruderSubject.id}`);

    // Owner addressing an entry from another workspace through this one.
    const crossDelete = await postBatch(env, [{ op: "delete", entryId: otherEntry.body.entry.id }]);
    assert.equal(crossDelete.status, 404);
    assert.ok(crossDelete.body.error.startsWith("Entry not found"));

    // Malformed workspace ids on the history routes.
    for (const id of ["abc", "0", "2147483648"]) {
      for (const action of ["checkpoint", "undo", "redo", "batch"]) {
        const res = await api(env.user.token, "post", `/api/timetables/${id}/entries/${action}`, {
          operations: [{ op: "delete", entryId: 1 }],
        });
        assert.equal(res.status, 404, `${id} ${action}`);
      }
    }

    // Nothing changed anywhere.
    const detail = await getDetail(env.user.token, env.ws.id);
    assert.equal(detail.currentVersion, 1);
    assert.deepEqual(sortedIds(detail.entries), [owned.body.entry.id]);
    const otherDetail = await getDetail(env.user.token, otherWs.id);
    assert.deepEqual(sortedIds(otherDetail.entries), [otherEntry.body.entry.id]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
