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

const PASSWORD = "Cadence-nul-password-2026!";
const NUL = "a\u0000b";
const NUL_ERROR = "Request body must not contain null characters";

async function signUp(createdUserIds, label) {
  const email = `cadence-nul-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body && res.body.user && res.body.user.id) {
    createdUserIds.push(res.body.user.id);
  }
  assert.equal(res.status, 201);
  return { id: res.body.user.id, token: res.body.token, email };
}

function api(token, method, url, body) {
  const req = request(app)[method](url).set("Authorization", `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
}

function pick(body, keys) {
  for (const k of keys) if (body && body[k] && body[k].id) return body[k];
  return body;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

function assertRejected(res, label) {
  assert.equal(res.status, 400, label);
  assert.equal(res.body.error, NUL_ERROR, label);
}

test("auth rejects null characters in the email", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "auth");
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email: `cadence-nul-x-${randomUUID()}\u0000@example.test`, password: PASSWORD });
    assertRejected(signup, "signup email");
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: `${user.email}\u0000`, password: PASSWORD });
    assertRejected(login, "login email");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("profile rejects null characters and stores nothing", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "profile");
    const base = { fullName: "A", faculty: "F", classYear: "Y" };
    for (const key of Object.keys(base)) {
      const res = await api(user.token, "put", "/api/profile", { ...base, [key]: NUL });
      assertRejected(res, `profile ${key}`);
    }
    const profile = await api(user.token, "get", "/api/profile");
    assert.equal(profile.status, 200);
    assert.equal(profile.body.profile, null);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("subjects reject null characters on create and edit", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "subjects");
    const base = { name: "Safe", color: "#14b8a6" };
    for (const key of ["name", "teacher"]) {
      const res = await api(user.token, "post", "/api/subjects", { ...base, [key]: NUL });
      assertRejected(res, `create ${key}`);
    }
    let list = await api(user.token, "get", "/api/subjects");
    assert.deepEqual(list.body.subjects, []);

    const created = await api(user.token, "post", "/api/subjects", { ...base, teacher: "Mr T" });
    assert.equal(created.status, 201);
    const id = created.body.subject.id;
    for (const key of ["name", "teacher"]) {
      const res = await api(user.token, "patch", `/api/subjects/${id}`, { ...base, [key]: NUL });
      assertRejected(res, `edit ${key}`);
    }
    list = await api(user.token, "get", "/api/subjects");
    assert.equal(list.body.subjects.length, 1);
    assert.equal(list.body.subjects[0].name, "Safe");
    assert.equal(list.body.subjects[0].teacher, "Mr T");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("workspaces reject null characters on create and rename", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "workspace");
    const create = await api(user.token, "post", "/api/timetables", { name: NUL });
    assertRejected(create, "workspace create");

    const ok = await api(user.token, "post", "/api/timetables", { name: "Keep me" });
    assert.equal(ok.status, 201);
    const ws = pick(ok.body, ["timetable", "workspace"]);
    const rename = await api(user.token, "patch", `/api/timetables/${ws.id}`, { name: NUL });
    assertRejected(rename, "workspace rename");

    const row = await pool.query("SELECT name FROM timetables WHERE id = $1", [ws.id]);
    assert.equal(row.rows[0].name, "Keep me");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("slots reject null characters in the label", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "slots");
    const ws = pick(
      (await api(user.token, "post", "/api/timetables", { name: "WS" })).body,
      ["timetable", "workspace"]
    );
    const W = `/api/timetables/${ws.id}`;
    const create = await api(user.token, "post", `${W}/slots`, {
      label: NUL,
      startTime: "08:00",
      endTime: "09:00",
    });
    assertRejected(create, "slot create");

    const ok = await api(user.token, "post", `${W}/slots`, {
      label: "Period 1",
      startTime: "08:00",
      endTime: "09:00",
    });
    assert.equal(ok.status, 201);
    const slot = pick(ok.body, ["slot"]);
    const edit = await api(user.token, "patch", `${W}/slots/${slot.id}`, {
      label: NUL,
      startTime: "08:00",
      endTime: "09:00",
    });
    assertRejected(edit, "slot edit");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("entries reject null characters in the room", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "entries");
    const ws = pick(
      (await api(user.token, "post", "/api/timetables", { name: "WS" })).body,
      ["timetable", "workspace"]
    );
    const W = `/api/timetables/${ws.id}`;
    const days = await api(user.token, "put", `${W}/days`, { days: [0, 1, 2] });
    assert.equal(days.status, 200);
    const slot = pick(
      (await api(user.token, "post", `${W}/slots`, { label: "P", startTime: "08:00", endTime: "09:00" })).body,
      ["slot"]
    );
    const subject = (await api(user.token, "post", "/api/subjects", { name: "S", color: "#14b8a6" })).body.subject;
    const entryBody = { slotId: slot.id, dayOfWeek: 0, subjectId: subject.id };

    const create = await api(user.token, "post", `${W}/entries`, { ...entryBody, room: NUL });
    assertRejected(create, "entry create");

    const ok = await api(user.token, "post", `${W}/entries`, { ...entryBody, room: "R1" });
    assert.equal(ok.status, 201);
    const entry = pick(ok.body, ["entry"]);
    const update = await api(user.token, "patch", `${W}/entries/${entry.id}`, { ...entryBody, room: NUL });
    assertRejected(update, "entry update");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("valid look-alike input is not rejected", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "ok");
    const subject = await api(user.token, "post", "/api/subjects", {
      name: "Maths \u{1F4D0} \\u0000 literal",
      color: "#14b8a6",
      teacher: "Zoë",
    });
    assert.equal(subject.status, 201);
    assert.equal(subject.body.subject.name, "Maths \u{1F4D0} \\u0000 literal");

    const hw = await api(user.token, "post", "/api/homework", {
      title: "Line1\nLine2\ttabbed",
      dueDate: "2026-12-10",
      notes: "plain text",
    });
    assert.equal(hw.status, 201);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
