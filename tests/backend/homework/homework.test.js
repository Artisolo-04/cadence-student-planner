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

const PASSWORD = "Cadence-homework-password-2026!";
const BASE = "/api/homework";
const DUE = "2026-12-10";
const DATE_ERROR = "Due date must be a valid date in YYYY-MM-DD format";
const MAX_INT = 2147483647;

const valid = (extra = {}) => ({ title: "Read chapter 4", dueDate: DUE, ...extra });

async function signUp(createdUserIds, label) {
  const email = `cadence-hw-${label}-${randomUUID()}@example.test`;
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
  const req = request(app)[method](url).set("Authorization", `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
}

async function addSubject(token, name) {
  const res = await api(token, "post", "/api/subjects", { name, color: "#14b8a6" });
  assert.equal(res.status, 201, `create subject ${name}`);
  return res.body.subject;
}

async function addHomework(token, body) {
  const res = await api(token, "post", BASE, body);
  assert.equal(res.status, 201, `create homework ${JSON.stringify(body).slice(0, 80)}`);
  return res.body;
}

async function listHomework(token) {
  const res = await api(token, "get", BASE);
  assert.equal(res.status, 200);
  return res.body;
}

async function getOne(token, id) {
  const list = await listHomework(token);
  return list.find((h) => h.id === id);
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("homework routes reject missing tokens", async () => {
  const calls = [
    ["post", BASE],
    ["get", BASE],
    ["patch", `${BASE}/1`],
    ["patch", `${BASE}/1/status`],
    ["delete", `${BASE}/1`],
  ];
  for (const [method, url] of calls) {
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `${method} ${url}`);
  }
});

test("create applies defaults, trims the title and persists", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "create");

    const created = await addHomework(user.token, { title: "  Essay draft  ", dueDate: DUE });
    assert.equal(typeof created.id, "number");
    assert.equal(created.user_id, user.id);
    assert.equal(created.title, "Essay draft");
    assert.equal(created.due_date, DUE);
    assert.equal(created.status, "todo");
    assert.equal(created.priority, "normal");
    assert.equal(created.notes, null);
    assert.equal(created.subject_id, null);

    const explicit = await addHomework(
      user.token,
      valid({
        title: "Explicit",
        notes: "Bring calculator",
        status: "in_progress",
        priority: "high",
      })
    );
    assert.equal(explicit.notes, "Bring calculator");
    assert.equal(explicit.status, "in_progress");
    assert.equal(explicit.priority, "high");

    const nulls = await addHomework(
      user.token,
      valid({ title: "Nulls", notes: null, status: null, priority: null, subjectId: null })
    );
    assert.equal(nulls.status, "todo");
    assert.equal(nulls.priority, "normal");
    assert.equal(nulls.notes, null);
    assert.equal(nulls.subject_id, null);

    const list = await listHomework(user.token);
    assert.equal(list.length, 3);
    const stored = list.find((h) => h.id === explicit.id);
    assert.equal(stored.title, "Explicit");
    assert.equal(stored.notes, "Bring calculator");
    assert.equal(stored.status, "in_progress");
    assert.equal(stored.priority, "high");
    assert.equal(stored.due_date, DUE);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("create validates the body and stores nothing when it fails", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "createbad");
    const cases = [
      ["missing title", { dueDate: DUE }, "Title is required"],
      ["blank title", valid({ title: "   " }), "Title is required"],
      ["numeric title", valid({ title: 5 }), "Title is required"],
      ["title 256", valid({ title: "x".repeat(256) }), "Title must be 255 characters or fewer"],
      ["missing date", { title: "t" }, DATE_ERROR],
      ["null date", valid({ dueDate: null }), DATE_ERROR],
      ["numeric date", valid({ dueDate: 20261210 }), DATE_ERROR],
      ["short date", valid({ dueDate: "2026-1-5" }), DATE_ERROR],
      ["impossible date", valid({ dueDate: "2026-02-30" }), DATE_ERROR],
      ["leap day in common year", valid({ dueDate: "2027-02-29" }), DATE_ERROR],
      ["month 13", valid({ dueDate: "2026-13-01" }), DATE_ERROR],
      ["year 0", valid({ dueDate: "0000-01-01" }), DATE_ERROR],
      ["numeric notes", valid({ notes: 5 }), "Notes must be a string"],
      ["bad status", valid({ status: "finished" }), "Invalid status"],
      ["bad priority", valid({ priority: "urgent" }), "Invalid priority"],
      ["string subjectId", valid({ subjectId: "5" }), "Invalid subjectId"],
      ["fractional subjectId", valid({ subjectId: 1.5 }), "Invalid subjectId"],
      ["zero subjectId", valid({ subjectId: 0 }), "Invalid subjectId"],
      ["negative subjectId", valid({ subjectId: -1 }), "Invalid subjectId"],
      ["boolean subjectId", valid({ subjectId: true }), "Invalid subjectId"],
      ["oversized subjectId", valid({ subjectId: MAX_INT + 1 }), "Invalid subjectId"],
      ["nonexistent subjectId", valid({ subjectId: MAX_INT }), "Invalid subjectId"],
      ["array body", [valid()], "Invalid request body"],
    ];
    for (const [label, body, error] of cases) {
      const res = await api(user.token, "post", BASE, body);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error, error, label);
    }

    const noBody = await api(user.token, "post", BASE);
    assert.equal(noBody.status, 400);
    assert.equal(noBody.body.error, "Title is required");

    assert.deepEqual(await listHomework(user.token), []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("create accepts boundary titles, dates and long notes", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "bounds");

    const padded = await addHomework(
      user.token,
      valid({ title: `  ${"x".repeat(255)}  ` })
    );
    assert.equal(padded.title.length, 255);

    for (const date of ["2028-02-29", "0001-01-01", "9999-12-31"]) {
      const created = await addHomework(user.token, valid({ title: `d ${date}`, dueDate: date }));
      assert.equal(created.due_date, date);
      const stored = await getOne(user.token, created.id);
      assert.equal(stored.due_date, date, `stored ${date}`);
    }

    const notes = "n".repeat(50000);
    const long = await addHomework(user.token, valid({ title: "Long notes", notes }));
    const stored = await getOne(user.token, long.id);
    assert.equal(stored.notes.length, 50000);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("list orders by due date then newest first and includes subject fields", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "lista");
    const b = await signUp(createdUserIds, "listb");
    assert.deepEqual(await listHomework(a.token), []);

    const subject = await addSubject(a.token, "Physics");
    await addHomework(a.token, valid({ title: "C late", dueDate: "2026-12-12" }));
    await addHomework(a.token, valid({ title: "A first", dueDate: "2026-12-10", subjectId: subject.id }));
    await addHomework(a.token, valid({ title: "D mid", dueDate: "2026-12-11" }));
    await addHomework(a.token, valid({ title: "B second", dueDate: "2026-12-10" }));
    await addHomework(b.token, valid({ title: "Other user" }));

    const list = await listHomework(a.token);
    assert.deepEqual(
      list.map((h) => h.title),
      ["B second", "A first", "D mid", "C late"]
    );

    const withSubject = list.find((h) => h.title === "A first");
    assert.equal(withSubject.subject_id, subject.id);
    assert.equal(withSubject.subject_name, "Physics");
    assert.equal(withSubject.subject_color, "#14b8a6");
    const without = list.find((h) => h.title === "C late");
    assert.equal(without.subject_id, null);
    assert.equal(without.subject_name, null);
    assert.equal(without.subject_color, null);

    const otherList = await listHomework(b.token);
    assert.deepEqual(otherList.map((h) => h.title), ["Other user"]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("update replaces subject and notes but keeps status and priority when omitted", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "update");
    const subject = await addSubject(user.token, "Maths");
    const hw = await addHomework(
      user.token,
      valid({ subjectId: subject.id, notes: "original", status: "in_progress", priority: "high" })
    );

    const res = await api(user.token, "patch", `${BASE}/${hw.id}`, {
      title: "  Renamed  ",
      dueDate: "2026-12-20",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.id, hw.id);
    assert.equal(res.body.title, "Renamed");
    assert.equal(res.body.due_date, "2026-12-20");
    assert.equal(res.body.subject_id, null);
    assert.equal(res.body.notes, null);
    assert.equal(res.body.status, "in_progress");
    assert.equal(res.body.priority, "high");
    assert.equal(res.body.created_at, hw.created_at);
    assert.ok(new Date(res.body.updated_at) > new Date(res.body.created_at));

    const stored = await getOne(user.token, hw.id);
    assert.equal(stored.title, "Renamed");
    assert.equal(stored.subject_id, null);
    assert.equal(stored.notes, null);
    assert.equal(stored.status, "in_progress");

    const full = await api(
      user.token,
      "patch",
      `${BASE}/${hw.id}`,
      valid({
        title: "Final",
        subjectId: subject.id,
        notes: "again",
        status: "done",
        priority: "low",
      })
    );
    assert.equal(full.status, 200);
    assert.equal(full.body.title, "Final");
    assert.equal(full.body.subject_id, subject.id);
    assert.equal(full.body.notes, "again");
    assert.equal(full.body.status, "done");
    assert.equal(full.body.priority, "low");

    const storedFull = await getOne(user.token, hw.id);
    assert.equal(storedFull.subject_name, "Maths");
    assert.equal(storedFull.status, "done");
    assert.equal(storedFull.priority, "low");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("update rejects invalid bodies and leaves the row unchanged", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "updatebad");
    const subject = await addSubject(user.token, "History");
    const hw = await addHomework(
      user.token,
      valid({ subjectId: subject.id, notes: "keep", priority: "high" })
    );
    const before = await getOne(user.token, hw.id);

    const bodies = [
      { title: "", dueDate: DUE },
      valid({ status: "finished" }),
      valid({ priority: "urgent" }),
      valid({ subjectId: "5" }),
      valid({ subjectId: MAX_INT + 1 }),
      valid({ dueDate: "2026-02-30" }),
      valid({ notes: 5 }),
      valid({ title: "x".repeat(256) }),
      [valid()],
    ];
    for (const body of bodies) {
      const res = await api(user.token, "patch", `${BASE}/${hw.id}`, body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 60));
    }

    assert.deepEqual(await getOne(user.token, hw.id), before);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("status route updates only the status and rejects invalid values", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "status");
    const subject = await addSubject(user.token, "Biology");
    const hw = await addHomework(
      user.token,
      valid({ subjectId: subject.id, notes: "keep", priority: "high" })
    );

    for (const status of ["in_progress", "done", "todo"]) {
      const res = await api(user.token, "patch", `${BASE}/${hw.id}/status`, { status });
      assert.equal(res.status, 200, status);
      assert.equal(res.body.status, status);
      assert.equal(res.body.title, hw.title);
      assert.equal(res.body.notes, "keep");
      assert.equal(res.body.due_date, DUE);
      assert.equal(res.body.priority, "high");
      assert.equal(res.body.subject_id, subject.id);
      const stored = await getOne(user.token, hw.id);
      assert.equal(stored.status, status);
    }

    await api(user.token, "patch", `${BASE}/${hw.id}/status`, { status: "done" });
    const before = await getOne(user.token, hw.id);

    const badBodies = [{ status: "finished" }, { status: "DONE" }, { status: null }, { status: 5 }, {}];
    for (const body of badBodies) {
      const res = await api(user.token, "patch", `${BASE}/${hw.id}/status`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error, "Invalid status");
    }
    const noBody = await api(user.token, "patch", `${BASE}/${hw.id}/status`);
    assert.equal(noBody.status, 400);

    assert.deepEqual(await getOne(user.token, hw.id), before);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("delete removes the row once and later calls return 404", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "delete");
    const keep = await addHomework(user.token, valid({ title: "Keep" }));
    const gone = await addHomework(user.token, valid({ title: "Gone" }));

    const first = await api(user.token, "delete", `${BASE}/${gone.id}`);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { message: "Deleted" });

    const second = await api(user.token, "delete", `${BASE}/${gone.id}`);
    assert.equal(second.status, 404);
    assert.equal(second.body.error, "Homework not found");

    const upd = await api(user.token, "patch", `${BASE}/${gone.id}`, valid());
    assert.equal(upd.status, 404);
    const st = await api(user.token, "patch", `${BASE}/${gone.id}/status`, { status: "done" });
    assert.equal(st.status, 404);

    const list = await listHomework(user.token);
    assert.deepEqual(list.map((h) => h.id), [keep.id]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("homework and subjects are isolated between users", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "owna");
    const b = await signUp(createdUserIds, "ownb");
    const subjectA = await addSubject(a.token, "Mine");
    const subjectB = await addSubject(b.token, "Theirs");
    const hw = await addHomework(a.token, valid({ subjectId: subjectA.id, notes: "private" }));
    const before = await getOne(a.token, hw.id);

    const upd = await api(b.token, "patch", `${BASE}/${hw.id}`, valid({ title: "Hijack" }));
    assert.equal(upd.status, 404);
    assert.equal(upd.body.error, "Homework not found");
    const st = await api(b.token, "patch", `${BASE}/${hw.id}/status`, { status: "done" });
    assert.equal(st.status, 404);
    const del = await api(b.token, "delete", `${BASE}/${hw.id}`);
    assert.equal(del.status, 404);

    // body is validated before ownership, so an invalid body gets 400 first
    const badUpd = await api(b.token, "patch", `${BASE}/${hw.id}`, { title: "", dueDate: DUE });
    assert.equal(badUpd.status, 400);
    const badSt = await api(b.token, "patch", `${BASE}/${hw.id}/status`, { status: "nope" });
    assert.equal(badSt.status, 400);

    assert.deepEqual(await listHomework(b.token), []);
    assert.deepEqual(await getOne(a.token, hw.id), before);

    const foreignCreate = await api(a.token, "post", BASE, valid({ subjectId: subjectB.id }));
    assert.equal(foreignCreate.status, 400);
    assert.equal(foreignCreate.body.error, "Invalid subjectId");
    const foreignUpdate = await api(
      a.token,
      "patch",
      `${BASE}/${hw.id}`,
      valid({ subjectId: subjectB.id })
    );
    assert.equal(foreignUpdate.status, 400);
    assert.equal(foreignUpdate.body.error, "Invalid subjectId");
    assert.deepEqual(await getOne(a.token, hw.id), before);
    assert.equal((await listHomework(a.token)).length, 1);

    const missingUpd = await api(a.token, "patch", `${BASE}/${MAX_INT}`, valid());
    assert.equal(missingUpd.status, 404);
    const missingSt = await api(a.token, "patch", `${BASE}/${MAX_INT}/status`, { status: "done" });
    assert.equal(missingSt.status, 404);
    const missingDel = await api(a.token, "delete", `${BASE}/${MAX_INT}`);
    assert.equal(missingDel.status, 404);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a subject keeps its homework with no subject", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "subjdel");
    const b = await signUp(createdUserIds, "subjdelb");
    const subject = await addSubject(a.token, "Temporary");
    const linked = await addHomework(a.token, valid({ title: "Linked", subjectId: subject.id }));
    const plain = await addHomework(a.token, valid({ title: "Plain" }));
    const other = await addHomework(b.token, valid({ title: "Other" }));

    const del = await api(a.token, "delete", `/api/subjects/${subject.id}`);
    assert.equal(del.status, 200);

    const list = await listHomework(a.token);
    assert.equal(list.length, 2);
    const stored = list.find((h) => h.id === linked.id);
    assert.equal(stored.title, "Linked");
    assert.equal(stored.subject_id, null);
    assert.equal(stored.subject_name, null);
    assert.equal(stored.subject_color, null);
    assert.ok(list.find((h) => h.id === plain.id));
    assert.ok(await getOne(b.token, other.id));
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("malformed and oversized homework ids return 400", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "ids");
    const ids = ["2147483648", "99999999999999999999", "0", "-1", "abc", "1.5", "01"];
    for (const id of ids) {
      const upd = await api(user.token, "patch", `${BASE}/${id}`, valid());
      assert.equal(upd.status, 400, `PATCH ${id}`);
      assert.equal(upd.body.error, "Invalid homework id");
      const st = await api(user.token, "patch", `${BASE}/${id}/status`, { status: "done" });
      assert.equal(st.status, 400, `PATCH ${id}/status`);
      assert.equal(st.body.error, "Invalid homework id");
      const del = await api(user.token, "delete", `${BASE}/${id}`);
      assert.equal(del.status, 400, `DELETE ${id}`);
      assert.equal(del.body.error, "Invalid homework id");
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("malformed JSON returns 400 and bodies over the parser limit return 413", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "payload");

    const malformed = await request(app)
      .post(BASE)
      .set("Authorization", `Bearer ${user.token}`)
      .set("Content-Type", "application/json")
      .send("{bad");
    assert.equal(malformed.status, 400);
    assert.deepEqual(malformed.body, { error: "Invalid JSON body" });

    const huge = await api(user.token, "post", BASE, valid({ notes: "x".repeat(200000) }));
    assert.equal(huge.status, 413);
    assert.deepEqual(huge.body, { error: "Request body too large" });

    assert.deepEqual(await listHomework(user.token), []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
