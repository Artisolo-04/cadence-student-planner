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

const PASSWORD = "Cadence-timetables-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-timetables-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body && res.body.user && res.body.user.id) {
    createdUserIds.push(res.body.user.id);
  }
  assert.equal(res.status, 201);
  return { id: res.body.user.id, token: res.body.token };
}

async function createWorkspace(token, name) {
  const res = await request(app)
    .post("/api/timetables")
    .set("Authorization", bearer(token))
    .send({ name });
  assert.equal(res.status, 201);
  return res.body.timetable;
}

async function listWorkspaces(token) {
  const res = await request(app)
    .get("/api/timetables")
    .set("Authorization", bearer(token));
  assert.equal(res.status, 200);
  return res.body.timetables;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    // Deleting a user cascades to that user's timetables and child rows.
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("workspace endpoints reject missing and invalid tokens", async () => {
  const calls = [
    ["post", "/api/timetables"],
    ["get", "/api/timetables"],
    ["get", "/api/timetables/1"],
    ["patch", "/api/timetables/1"],
    ["delete", "/api/timetables/1"],
  ];

  for (const [method, url] of calls) {
    const missing = await request(app)[method](url);
    assert.equal(missing.status, 401, `${method} ${url} without a token`);

    const invalid = await request(app)
      [method](url)
      .set("Authorization", "Bearer not-a-real-token");
    assert.equal(invalid.status, 401, `${method} ${url} with an invalid token`);
  }
});

test("creating a workspace validates and trims the name", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "create");

    const invalidBodies = [
      {},
      { name: "" },
      { name: "   " },
      { name: 123 },
      { name: null },
      { name: "x".repeat(256) },
    ];
    for (const body of invalidBodies) {
      const res = await request(app)
        .post("/api/timetables")
        .set("Authorization", bearer(user.token))
        .send(body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body).slice(0, 40)}`);
      assert.equal(typeof res.body.error, "string");
    }

    const arrayBody = await request(app)
      .post("/api/timetables")
      .set("Authorization", bearer(user.token))
      .send([]);
    assert.equal(arrayBody.status, 400);

    assert.deepEqual(await listWorkspaces(user.token), []);

    const trimmed = await createWorkspace(user.token, "  Study Test  ");
    assert.equal(trimmed.name, "Study Test");
    assert.equal(trimmed.user_id, user.id);
    assert.equal(typeof trimmed.id, "number");
    assert.equal(trimmed.my_group, null);
    assert.equal(trimmed.current_version, 0);

    const longest = await createWorkspace(user.token, "x".repeat(255));
    assert.equal(longest.name.length, 255);

    assert.equal((await listWorkspaces(user.token)).length, 2);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("user can create, list, and fetch separate workspaces", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "list");

    assert.deepEqual(await listWorkspaces(user.token), []);

    const study = await createWorkspace(user.token, "Study Test");
    const sport = await createWorkspace(user.token, "Sport Test");
    assert.notEqual(study.id, sport.id);

    // The list is ordered newest first (created_at DESC).
    const list = await listWorkspaces(user.token);
    assert.deepEqual(
      list.map((item) => item.id),
      [sport.id, study.id]
    );
    for (const item of list) {
      assert.equal(item.user_id, user.id);
    }

    // "Switching" is client-side; the backend contract is that each
    // workspace is fetched on its own with its own data.
    for (const expected of [study, sport]) {
      const detail = await request(app)
        .get(`/api/timetables/${expected.id}`)
        .set("Authorization", bearer(user.token));
      assert.equal(detail.status, 200);
      assert.equal(detail.body.timetable.id, expected.id);
      assert.equal(detail.body.timetable.name, expected.name);
      assert.deepEqual(detail.body.days, []);
      assert.deepEqual(detail.body.slots, []);
      assert.deepEqual(detail.body.entries, []);
      assert.equal(detail.body.currentVersion, 0);
      assert.equal(Number(detail.body.maxVersion), 0);
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("malformed and nonexistent workspace ids return 404", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "badid");
    const owned = await createWorkspace(user.token, "Id Test");

    const badIds = ["abc", "0", "-1", "01", "1.5", "2147483647"];
    for (const id of badIds) {
      const url = `/api/timetables/${id}`;

      const get = await request(app).get(url).set("Authorization", bearer(user.token));
      assert.equal(get.status, 404, `GET ${url}`);
      assert.equal(get.body.error, "Workspace not found");

      const patch = await request(app)
        .patch(url)
        .set("Authorization", bearer(user.token))
        .send({ name: "Nope" });
      assert.equal(patch.status, 404, `PATCH ${url}`);

      const del = await request(app).delete(url).set("Authorization", bearer(user.token));
      assert.equal(del.status, 404, `DELETE ${url}`);
    }

    // None of the failed calls should have touched the real workspace.
    const list = await listWorkspaces(user.token);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, owned.id);
    assert.equal(list[0].name, "Id Test");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("renaming a workspace validates, trims, and persists", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "rename");
    const first = await createWorkspace(user.token, "Original Name");
    const second = await createWorkspace(user.token, "Untouched Name");

    const renamed = await request(app)
      .patch(`/api/timetables/${first.id}`)
      .set("Authorization", bearer(user.token))
      .send({ name: "  Renamed  " });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.timetable.id, first.id);
    assert.equal(renamed.body.timetable.name, "Renamed");
    assert.equal(renamed.body.timetable.user_id, user.id);
    assert.ok(
      new Date(renamed.body.timetable.updated_at) >=
        new Date(renamed.body.timetable.created_at)
    );

    const invalidBodies = [{}, { name: "   " }, { name: 42 }, { name: "x".repeat(256) }];
    for (const body of invalidBodies) {
      const res = await request(app)
        .patch(`/api/timetables/${first.id}`)
        .set("Authorization", bearer(user.token))
        .send(body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body).slice(0, 40)}`);
    }

    const firstDetail = await request(app)
      .get(`/api/timetables/${first.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(firstDetail.body.timetable.name, "Renamed");

    const secondDetail = await request(app)
      .get(`/api/timetables/${second.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(secondDetail.body.timetable.name, "Untouched Name");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a workspace removes only that workspace", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "delete");
    const doomed = await createWorkspace(user.token, "Delete Me");
    const kept = await createWorkspace(user.token, "Keep Me");

    const deleted = await request(app)
      .delete(`/api/timetables/${doomed.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { id: doomed.id });

    const dbCheck = await pool.query("SELECT 1 FROM timetables WHERE id = $1", [doomed.id]);
    assert.equal(dbCheck.rowCount, 0);

    const getDeleted = await request(app)
      .get(`/api/timetables/${doomed.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(getDeleted.status, 404);

    const deleteAgain = await request(app)
      .delete(`/api/timetables/${doomed.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(deleteAgain.status, 404);

    const list = await listWorkspaces(user.token);
    assert.deepEqual(
      list.map((item) => item.id),
      [kept.id]
    );
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("a user cannot see, rename, or delete another user's workspace", async () => {
  const createdUserIds = [];
  try {
    const owner = await signUp(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const ownerWorkspace = await createWorkspace(owner.token, "Owner Private");
    const intruderWorkspace = await createWorkspace(intruder.token, "Intruder Own");

    const url = `/api/timetables/${ownerWorkspace.id}`;

    const get = await request(app).get(url).set("Authorization", bearer(intruder.token));
    assert.equal(get.status, 404);
    assert.equal(get.body.error, "Workspace not found");

    const patch = await request(app)
      .patch(url)
      .set("Authorization", bearer(intruder.token))
      .send({ name: "Hijacked" });
    assert.equal(patch.status, 404);

    const del = await request(app).delete(url).set("Authorization", bearer(intruder.token));
    assert.equal(del.status, 404);

    // Owner's workspace is unchanged and still present.
    const ownerDetail = await request(app).get(url).set("Authorization", bearer(owner.token));
    assert.equal(ownerDetail.status, 200);
    assert.equal(ownerDetail.body.timetable.name, "Owner Private");

    // Each user's list contains only their own workspace.
    assert.deepEqual(
      (await listWorkspaces(owner.token)).map((item) => item.id),
      [ownerWorkspace.id]
    );
    assert.deepEqual(
      (await listWorkspaces(intruder.token)).map((item) => item.id),
      [intruderWorkspace.id]
    );
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
