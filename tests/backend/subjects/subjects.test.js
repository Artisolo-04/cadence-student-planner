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

const PASSWORD = "Cadence-subjects-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-subj-${label}-${randomUUID()}@example.test`;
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

async function addSubject(token, name, extra = {}) {
  const res = await api(token, "post", "/api/subjects", { name, color: "#14b8a6", ...extra });
  assert.equal(res.status, 201, `create subject ${name}`);
  return res.body.subject;
}

async function listSubjects(token, query = "") {
  const res = await api(token, "get", `/api/subjects${query}`);
  assert.equal(res.status, 200);
  return res.body.subjects;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("subject routes reject missing tokens", async () => {
  const calls = [
    ["post", "/api/subjects"],
    ["get", "/api/subjects"],
    ["get", "/api/subjects/1/detail"],
    ["patch", "/api/subjects/1"],
    ["delete", "/api/subjects/1"],
  ];
  for (const [method, url] of calls) {
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `${method} ${url}`);
  }
});

test("creating a subject validates input, trims fields, and stores nothing on failure", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "create");

    const invalidBodies = [
      {},
      { color: "#14b8a6" },
      { name: "   ", color: "#14b8a6" },
      { name: 5, color: "#14b8a6" },
      { name: "x".repeat(256), color: "#14b8a6" },
      { name: "No Color" },
      { name: "Bad Color", color: "14b8a6" },
      { name: "Bad Color", color: "#14b8a" },
      { name: "Bad Color", color: "#14b8a6f" },
      { name: "Bad Color", color: "#gggggg" },
      { name: "Bad Color", color: 123 },
      { name: "Bad Teacher", color: "#14b8a6", teacher: 5 },
      { name: "Bad Teacher", color: "#14b8a6", teacher: "x".repeat(256) },
    ];
    for (const body of invalidBodies) {
      const res = await api(user.token, "post", "/api/subjects", body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body).slice(0, 50)}`);
      assert.equal(typeof res.body.error, "string");
    }
    const arrayBody = await api(user.token, "post", "/api/subjects", []);
    assert.equal(arrayBody.status, 400);
    assert.deepEqual(await listSubjects(user.token), []);

    const trimmed = await addSubject(user.token, "  Mathematics  ", {
      color: "#ABCDEF",
      teacher: "  Dr. Test  ",
    });
    assert.equal(trimmed.name, "Mathematics");
    assert.equal(trimmed.color, "#ABCDEF");
    assert.equal(trimmed.teacher, "Dr. Test");
    assert.equal(trimmed.user_id, user.id);
    assert.equal(typeof trimmed.id, "number");

    const noTeacher = await addSubject(user.token, "Physics");
    assert.equal(noTeacher.teacher, null);

    const blankTeacher = await addSubject(user.token, "Chemistry", { teacher: "   " });
    assert.equal(blankTeacher.teacher, null);

    const longest = await addSubject(user.token, "x".repeat(255), { teacher: "t".repeat(255) });
    assert.equal(longest.name.length, 255);
    assert.equal(longest.teacher.length, 255);

    assert.equal((await listSubjects(user.token)).length, 4);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("subject names are unique per user, ignoring case and spacing", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "dupe");
    const other = await signUp(createdUserIds, "dupeother");
    await addSubject(user.token, "Biology");

    for (const name of ["Biology", "biology", "BIOLOGY", "  Biology  "]) {
      const res = await api(user.token, "post", "/api/subjects", { name, color: "#14b8a6" });
      assert.equal(res.status, 409, `name "${name}"`);
      assert.equal(res.body.error, "You already have a subject with this name");
    }
    assert.equal((await listSubjects(user.token)).length, 1);

    // A different user may use the same name.
    const sameNameOtherUser = await api(other.token, "post", "/api/subjects", {
      name: "Biology",
      color: "#14b8a6",
    });
    assert.equal(sameNameOtherUser.status, 201);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("listing returns only the user's subjects, newest first", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "list");
    const other = await signUp(createdUserIds, "listother");
    assert.deepEqual(await listSubjects(user.token), []);

    const first = await addSubject(user.token, "First");
    const second = await addSubject(user.token, "Second");
    await addSubject(other.token, "Other User Subject");

    const list = await listSubjects(user.token);
    assert.deepEqual(list.map((s) => s.id), [second.id, first.id]);
    for (const item of list) {
      assert.equal(item.user_id, user.id);
      assert.equal(item.weekly_hours, 0);
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("weekly hours are computed per workspace from timetable entries", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "hours");
    const other = await signUp(createdUserIds, "hoursother");

    const mkWs = async (token, name) =>
      (await api(token, "post", "/api/timetables", { name })).body.timetable;
    const mkSlot = async (token, wsId, start, end) =>
      (await api(token, "post", `/api/timetables/${wsId}/slots`, { startTime: start, endTime: end })).body.slot;

    const ws1 = await mkWs(user.token, "Hours One");
    const ws2 = await mkWs(user.token, "Hours Two");
    const [a1, a2, a3] = [
      await mkSlot(user.token, ws1.id, "09:00", "10:00"),
      await mkSlot(user.token, ws1.id, "10:00", "11:00"),
      await mkSlot(user.token, ws1.id, "11:00", "12:00"),
    ];
    const b1 = await mkSlot(user.token, ws2.id, "09:00", "10:00");
    const otherWs = await mkWs(other.token, "Other Hours");

    const subject = await addSubject(user.token, "Hours Subject");
    const idle = await addSubject(user.token, "Idle Subject");

    // 2 hours on day 1 (two slots) plus 1 hour on day 2 in workspace one.
    assert.equal(
      (await api(user.token, "post", `/api/timetables/${ws1.id}/entries`, {
        slotId: a1.id, endSlotId: a2.id, dayOfWeek: 1, subjectId: subject.id,
      })).status,
      201
    );
    assert.equal(
      (await api(user.token, "post", `/api/timetables/${ws1.id}/entries`, {
        slotId: a3.id, dayOfWeek: 2, subjectId: subject.id,
      })).status,
      201
    );
    // 1 hour in workspace two.
    assert.equal(
      (await api(user.token, "post", `/api/timetables/${ws2.id}/entries`, {
        slotId: b1.id, dayOfWeek: 1, subjectId: subject.id,
      })).status,
      201
    );

    const hoursFor = (list, id) => list.find((s) => s.id === id).weekly_hours;

    const forWs1 = await listSubjects(user.token, `?timetableId=${ws1.id}`);
    assert.equal(hoursFor(forWs1, subject.id), 3);
    assert.equal(hoursFor(forWs1, idle.id), 0);

    const forWs2 = await listSubjects(user.token, `?timetableId=${ws2.id}`);
    assert.equal(hoursFor(forWs2, subject.id), 1);

    // No workspace, a missing workspace, and someone else's workspace all give 0.
    assert.equal(hoursFor(await listSubjects(user.token), subject.id), 0);
    assert.equal(hoursFor(await listSubjects(user.token, "?timetableId=2147483647"), subject.id), 0);
    assert.equal(hoursFor(await listSubjects(user.token, `?timetableId=${otherWs.id}`), subject.id), 0);

    for (const bad of ["abc", "0", "-1", "1.5"]) {
      const res = await api(user.token, "get", `/api/subjects?timetableId=${bad}`);
      assert.equal(res.status, 400, `timetableId ${bad}`);
      assert.equal(res.body.error, "Invalid timetableId");
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("editing a subject persists, validates, and rejects duplicate names", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "edit");
    const a = await addSubject(user.token, "Alpha", { teacher: "Teacher A" });
    const b = await addSubject(user.token, "Beta");

    const edited = await api(user.token, "patch", `/api/subjects/${a.id}`, {
      name: "  Alpha Renamed  ",
      color: "#FF0000",
      teacher: null,
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.subject.id, a.id);
    assert.equal(edited.body.subject.name, "Alpha Renamed");
    assert.equal(edited.body.subject.color, "#FF0000");
    assert.equal(edited.body.subject.teacher, null);

    // Changing only the case of its own name is allowed.
    const recased = await api(user.token, "patch", `/api/subjects/${a.id}`, {
      name: "ALPHA RENAMED",
      color: "#FF0000",
    });
    assert.equal(recased.status, 200);

    const dupe = await api(user.token, "patch", `/api/subjects/${b.id}`, {
      name: "alpha renamed",
      color: "#14b8a6",
    });
    assert.equal(dupe.status, 409);

    const invalidBodies = [
      {},
      { name: "  ", color: "#14b8a6" },
      { name: "Fine" },
      { name: "Fine", color: "red" },
      { name: "Fine", color: "#14b8a6", teacher: 7 },
    ];
    for (const body of invalidBodies) {
      const res = await api(user.token, "patch", `/api/subjects/${b.id}`, body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
    }

    for (const id of ["abc", "0", "-1", "2147483647"]) {
      const res = await api(user.token, "patch", `/api/subjects/${id}`, { name: "Zed", color: "#14b8a6" });
      assert.equal(res.status, 404, `id ${id}`);
      assert.equal(res.body.error, "Subject not found");
    }

    // Beta is unchanged after the failed edits.
    const list = await listSubjects(user.token);
    const beta = list.find((s) => s.id === b.id);
    assert.equal(beta.name, "Beta");
    assert.equal(beta.color, "#14b8a6");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("subject detail returns entries only for the requested workspace", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "detail");
    const other = await signUp(createdUserIds, "detailother");
    const ws = (await api(user.token, "post", "/api/timetables", { name: "Detail WS" })).body.timetable;
    const otherWs = (await api(other.token, "post", "/api/timetables", { name: "Other Detail WS" })).body.timetable;
    const s1 = (await api(user.token, "post", `/api/timetables/${ws.id}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;
    const s2 = (await api(user.token, "post", `/api/timetables/${ws.id}/slots`, { startTime: "10:00", endTime: "11:00" })).body.slot;
    const subject = await addSubject(user.token, "Detail Subject", { teacher: "Prof Detail" });

    // Created out of day order on purpose.
    await api(user.token, "post", `/api/timetables/${ws.id}/entries`, {
      slotId: s1.id, endSlotId: s2.id, dayOfWeek: 4, subjectId: subject.id, room: "Lab 1",
    });
    await api(user.token, "post", `/api/timetables/${ws.id}/entries`, {
      slotId: s1.id, dayOfWeek: 1, subjectId: subject.id, groupTag: "g1",
    });

    const noWs = await api(user.token, "get", `/api/subjects/${subject.id}/detail`);
    assert.equal(noWs.status, 200);
    assert.equal(noWs.body.subject.id, subject.id);
    assert.equal(noWs.body.subject.teacher, "Prof Detail");
    assert.deepEqual(noWs.body.entries, []);
    assert.deepEqual(noWs.body.homework, []);

    const withWs = await api(user.token, "get", `/api/subjects/${subject.id}/detail?timetableId=${ws.id}`);
    assert.equal(withWs.status, 200);
    assert.deepEqual(
      withWs.body.entries.map((e) => [e.day_of_week, e.start_time, e.end_time, e.room, e.group_tag]),
      [
        [1, "09:00:00", "10:00:00", null, "g1"],
        [4, "09:00:00", "11:00:00", "Lab 1", "all"],
      ]
    );
    assert.deepEqual(withWs.body.homework, []);

    // Someone else's workspace and a missing workspace give no entries.
    for (const id of [otherWs.id, 2147483647]) {
      const res = await api(user.token, "get", `/api/subjects/${subject.id}/detail?timetableId=${id}`);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.entries, []);
    }

    for (const bad of ["abc", "0", "-1", "1.5"]) {
      const res = await api(user.token, "get", `/api/subjects/${subject.id}/detail?timetableId=${bad}`);
      assert.equal(res.status, 400, `timetableId ${bad}`);
    }

    for (const id of ["abc", "0", "2147483647"]) {
      const res = await api(user.token, "get", `/api/subjects/${id}/detail`);
      assert.equal(res.status, 404, `id ${id}`);
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("another user cannot see, edit, or delete a subject", async () => {
  const createdUserIds = [];
  try {
    const owner = await signUp(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const subject = await addSubject(owner.token, "Owner Private");

    const detail = await api(intruder.token, "get", `/api/subjects/${subject.id}/detail`);
    assert.equal(detail.status, 404);
    const edit = await api(intruder.token, "patch", `/api/subjects/${subject.id}`, {
      name: "Hijacked",
      color: "#000000",
    });
    assert.equal(edit.status, 404);
    const del = await api(intruder.token, "delete", `/api/subjects/${subject.id}`);
    assert.equal(del.status, 404);

    assert.deepEqual(await listSubjects(intruder.token), []);
    const ownerList = await listSubjects(owner.token);
    assert.equal(ownerList.length, 1);
    assert.equal(ownerList[0].name, "Owner Private");
    assert.equal(ownerList[0].color, "#14b8a6");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a subject removes its entries, and a repeat delete returns 404", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "delete");
    const ws = (await api(user.token, "post", "/api/timetables", { name: "Delete WS" })).body.timetable;
    const slot = (await api(user.token, "post", `/api/timetables/${ws.id}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;
    const doomed = await addSubject(user.token, "Doomed");
    const kept = await addSubject(user.token, "Kept");

    const doomedEntry = await api(user.token, "post", `/api/timetables/${ws.id}/entries`, {
      slotId: slot.id, dayOfWeek: 1, subjectId: doomed.id,
    });
    const keptEntry = await api(user.token, "post", `/api/timetables/${ws.id}/entries`, {
      slotId: slot.id, dayOfWeek: 2, subjectId: kept.id,
    });
    assert.equal(doomedEntry.status, 201);
    assert.equal(keptEntry.status, 201);

    const deleted = await api(user.token, "delete", `/api/subjects/${doomed.id}`);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { id: doomed.id });

    const rows = await pool.query(
      "SELECT COUNT(*)::int AS n FROM timetable_entries WHERE subject_id = $1",
      [doomed.id]
    );
    assert.equal(rows.rows[0].n, 0);

    const detail = await api(user.token, "get", `/api/timetables/${ws.id}`);
    assert.deepEqual(detail.body.entries.map((e) => e.id), [keptEntry.body.entry.id]);

    assert.equal((await api(user.token, "get", `/api/subjects/${doomed.id}/detail`)).status, 404);
    assert.equal((await api(user.token, "delete", `/api/subjects/${doomed.id}`)).status, 404);
    assert.deepEqual((await listSubjects(user.token)).map((s) => s.id), [kept.id]);

    // The name is free to use again.
    assert.equal((await api(user.token, "post", "/api/subjects", { name: "Doomed", color: "#14b8a6" })).status, 201);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("undo returns 409 when an earlier timetable state needs a deleted subject", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "undofk");
    const ws = (await api(user.token, "post", "/api/timetables", { name: "Undo FK" })).body.timetable;
    const slot = (await api(user.token, "post", `/api/timetables/${ws.id}/slots`, { startTime: "09:00", endTime: "10:00" })).body.slot;
    const subject = await addSubject(user.token, "Soon Deleted");

    const created = await api(user.token, "post", `/api/timetables/${ws.id}/entries`, {
      slotId: slot.id, dayOfWeek: 1, subjectId: subject.id,
    });
    assert.equal(created.status, 201);
    const cleared = await api(user.token, "delete", `/api/timetables/${ws.id}/entries/${created.body.entry.id}`);
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.currentVersion, 2);

    assert.equal((await api(user.token, "delete", `/api/subjects/${subject.id}`)).status, 200);

    const failed = await api(user.token, "post", `/api/timetables/${ws.id}/entries/undo`);
    assert.equal(failed.status, 409);
    assert.equal(
      failed.body.error,
      "Can't undo: a slot or subject from that earlier state no longer exists"
    );

    const detail = await api(user.token, "get", `/api/timetables/${ws.id}`);
    assert.equal(detail.body.currentVersion, 2);
    assert.deepEqual(detail.body.entries, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
