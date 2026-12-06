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

const PASSWORD = "Cadence-settings-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-tt-settings-${label}-${randomUUID()}@example.test`;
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

async function getDetail(token, id) {
  const res = await request(app)
    .get(`/api/timetables/${id}`)
    .set("Authorization", bearer(token));
  assert.equal(res.status, 200);
  return res.body;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("my-group and days routes reject missing tokens", async () => {
  const myGroup = await request(app).patch("/api/timetables/1/my-group").send({ myGroup: "g1" });
  assert.equal(myGroup.status, 401);

  const days = await request(app).put("/api/timetables/1/days").send({ days: [0] });
  assert.equal(days.status, 401);
});

test("my-group accepts g1, g2, and null and persists", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "group");
    const workspace = await createWorkspace(user.token, "Group Test");
    const other = await createWorkspace(user.token, "Other Workspace");
    assert.equal(workspace.my_group, null);

    for (const value of ["g1", "g2", null]) {
      const res = await request(app)
        .patch(`/api/timetables/${workspace.id}/my-group`)
        .set("Authorization", bearer(user.token))
        .send({ myGroup: value });
      assert.equal(res.status, 200, `myGroup ${value}`);
      assert.equal(res.body.timetable.id, workspace.id);
      assert.equal(res.body.timetable.my_group, value);

      const detail = await getDetail(user.token, workspace.id);
      assert.equal(detail.timetable.my_group, value);
    }

    // Setting a group on one workspace must not affect another.
    await request(app)
      .patch(`/api/timetables/${workspace.id}/my-group`)
      .set("Authorization", bearer(user.token))
      .send({ myGroup: "g2" });
    assert.equal((await getDetail(user.token, other.id)).timetable.my_group, null);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("my-group rejects invalid values and leaves the stored group unchanged", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "groupbad");
    const workspace = await createWorkspace(user.token, "Group Validation");

    await request(app)
      .patch(`/api/timetables/${workspace.id}/my-group`)
      .set("Authorization", bearer(user.token))
      .send({ myGroup: "g1" });

    const invalidBodies = [{}, { myGroup: "g3" }, { myGroup: "" }, { myGroup: 1 }, { myGroup: "G1" }];
    for (const body of invalidBodies) {
      const res = await request(app)
        .patch(`/api/timetables/${workspace.id}/my-group`)
        .set("Authorization", bearer(user.token))
        .send(body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
    }

    const arrayBody = await request(app)
      .patch(`/api/timetables/${workspace.id}/my-group`)
      .set("Authorization", bearer(user.token))
      .send([]);
    assert.equal(arrayBody.status, 400);

    assert.equal((await getDetail(user.token, workspace.id)).timetable.my_group, "g1");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("days replaces the set, orders by weekday, and allows clearing", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "days");
    const workspace = await createWorkspace(user.token, "Days Test");
    const other = await createWorkspace(user.token, "Other Days");
    const url = `/api/timetables/${workspace.id}/days`;

    assert.deepEqual((await getDetail(user.token, workspace.id)).days, []);

    const first = await request(app)
      .put(url)
      .set("Authorization", bearer(user.token))
      .send({ days: [4, 0, 2] });
    assert.equal(first.status, 200);
    assert.deepEqual(
      first.body.days.map((d) => d.day_of_week).sort((a, b) => a - b),
      [0, 2, 4]
    );

    // Detail returns the days ordered by day_of_week.
    assert.deepEqual(
      (await getDetail(user.token, workspace.id)).days.map((d) => d.day_of_week),
      [0, 2, 4]
    );

    // A second PUT replaces, not appends.
    const second = await request(app)
      .put(url)
      .set("Authorization", bearer(user.token))
      .send({ days: [1, 6] });
    assert.equal(second.status, 200);
    assert.deepEqual(
      (await getDetail(user.token, workspace.id)).days.map((d) => d.day_of_week),
      [1, 6]
    );

    // All seven days is the allowed maximum.
    const full = await request(app)
      .put(url)
      .set("Authorization", bearer(user.token))
      .send({ days: [0, 1, 2, 3, 4, 5, 6] });
    assert.equal(full.status, 200);
    assert.equal((await getDetail(user.token, workspace.id)).days.length, 7);

    // An empty array clears everything.
    const cleared = await request(app)
      .put(url)
      .set("Authorization", bearer(user.token))
      .send({ days: [] });
    assert.equal(cleared.status, 200);
    assert.deepEqual(cleared.body.days, []);
    assert.deepEqual((await getDetail(user.token, workspace.id)).days, []);

    // Days on one workspace do not leak into another.
    assert.deepEqual((await getDetail(user.token, other.id)).days, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("days rejects invalid input and keeps the stored days unchanged", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "daysbad");
    const workspace = await createWorkspace(user.token, "Days Validation");
    const url = `/api/timetables/${workspace.id}/days`;

    await request(app)
      .put(url)
      .set("Authorization", bearer(user.token))
      .send({ days: [1, 3] });

    const invalidBodies = [
      {},
      { days: "1,2" },
      { days: null },
      { days: [-1] },
      { days: [7] },
      { days: [1.5] },
      { days: ["1"] },
      { days: [1, 1] },
      { days: [0, 1, 2, 3, 4, 5, 6, 0] },
    ];
    for (const body of invalidBodies) {
      const res = await request(app)
        .put(url)
        .set("Authorization", bearer(user.token))
        .send(body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
      assert.equal(typeof res.body.error, "string");
    }

    assert.deepEqual(
      (await getDetail(user.token, workspace.id)).days.map((d) => d.day_of_week),
      [1, 3]
    );
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("another user cannot change my-group or days, and unknown ids return 404", async () => {
  const createdUserIds = [];
  try {
    const owner = await signUp(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const workspace = await createWorkspace(owner.token, "Owner Settings");

    await request(app)
      .patch(`/api/timetables/${workspace.id}/my-group`)
      .set("Authorization", bearer(owner.token))
      .send({ myGroup: "g1" });
    await request(app)
      .put(`/api/timetables/${workspace.id}/days`)
      .set("Authorization", bearer(owner.token))
      .send({ days: [2] });

    const groupAttack = await request(app)
      .patch(`/api/timetables/${workspace.id}/my-group`)
      .set("Authorization", bearer(intruder.token))
      .send({ myGroup: "g2" });
    assert.equal(groupAttack.status, 404);

    const daysAttack = await request(app)
      .put(`/api/timetables/${workspace.id}/days`)
      .set("Authorization", bearer(intruder.token))
      .send({ days: [5] });
    assert.equal(daysAttack.status, 404);

    const detail = await getDetail(owner.token, workspace.id);
    assert.equal(detail.timetable.my_group, "g1");
    assert.deepEqual(detail.days.map((d) => d.day_of_week), [2]);

    for (const id of ["abc", "0", "2147483647"]) {
      const group = await request(app)
        .patch(`/api/timetables/${id}/my-group`)
        .set("Authorization", bearer(owner.token))
        .send({ myGroup: "g1" });
      assert.equal(group.status, 404, `my-group id ${id}`);

      const days = await request(app)
        .put(`/api/timetables/${id}/days`)
        .set("Authorization", bearer(owner.token))
        .send({ days: [1] });
      assert.equal(days.status, 404, `days id ${id}`);
    }
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
