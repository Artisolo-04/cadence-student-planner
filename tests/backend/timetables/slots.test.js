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

const PASSWORD = "Cadence-slots-password-2026!";
const bearer = (token) => `Bearer ${token}`;

async function signUp(createdUserIds, label) {
  const email = `cadence-tt-slots-${label}-${randomUUID()}@example.test`;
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

function postSlot(token, workspaceId, body) {
  return request(app)
    .post(`/api/timetables/${workspaceId}/slots`)
    .set("Authorization", bearer(token))
    .send(body);
}

function patchSlot(token, workspaceId, slotId, body) {
  return request(app)
    .patch(`/api/timetables/${workspaceId}/slots/${slotId}`)
    .set("Authorization", bearer(token))
    .send(body);
}

function deleteSlot(token, workspaceId, slotId) {
  return request(app)
    .delete(`/api/timetables/${workspaceId}/slots/${slotId}`)
    .set("Authorization", bearer(token));
}

async function addSlot(token, workspaceId, body) {
  const res = await postSlot(token, workspaceId, body);
  assert.equal(res.status, 201, `create slot ${JSON.stringify(body)}`);
  return res.body.slot;
}

async function getSlots(token, workspaceId) {
  const res = await request(app)
    .get(`/api/timetables/${workspaceId}`)
    .set("Authorization", bearer(token));
  assert.equal(res.status, 200);
  return res.body.slots;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("slot routes reject missing tokens", async () => {
  const post = await request(app)
    .post("/api/timetables/1/slots")
    .send({ startTime: "09:00", endTime: "10:00" });
  assert.equal(post.status, 401);

  const patch = await request(app)
    .patch("/api/timetables/1/slots/1")
    .send({ startTime: "09:00", endTime: "10:00" });
  assert.equal(patch.status, 401);

  const del = await request(app).delete("/api/timetables/1/slots/1");
  assert.equal(del.status, 401);
});

test("creating a slot validates input and trims the label", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "create");
    const ws = await createWorkspace(user.token, "Slot Create");

    const invalidBodies = [
      {},
      { startTime: "09:00" },
      { endTime: "10:00" },
      { startTime: "9:00", endTime: "10:00" },
      { startTime: "09:00", endTime: "24:00" },
      { startTime: "09:60", endTime: "10:00" },
      { startTime: "09:00:00", endTime: "10:00:00" },
      { startTime: 900, endTime: 1000 },
      { startTime: "10:00", endTime: "10:00" },
      { startTime: "10:00", endTime: "09:00" },
      { startTime: "09:00", endTime: "10:00", label: 5 },
      { startTime: "09:00", endTime: "10:00", label: "x".repeat(51) },
    ];
    for (const body of invalidBodies) {
      const res = await postSlot(user.token, ws.id, body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
      assert.equal(typeof res.body.error, "string");
    }

    const arrayBody = await postSlot(user.token, ws.id, []);
    assert.equal(arrayBody.status, 400);

    assert.deepEqual(await getSlots(user.token, ws.id), []);

    const trimmed = await addSlot(user.token, ws.id, {
      label: "  Period 1  ",
      startTime: "09:00",
      endTime: "10:00",
    });
    assert.equal(trimmed.label, "Period 1");
    assert.equal(trimmed.start_time, "09:00:00");
    assert.equal(trimmed.end_time, "10:00:00");
    assert.equal(typeof trimmed.id, "number");

    const blank = await addSlot(user.token, ws.id, {
      label: "   ",
      startTime: "10:00",
      endTime: "11:00",
    });
    assert.equal(blank.label, null);

    const noLabel = await addSlot(user.token, ws.id, {
      startTime: "11:00",
      endTime: "12:00",
    });
    assert.equal(noLabel.label, null);

    const longestLabel = await addSlot(user.token, ws.id, {
      label: "x".repeat(50),
      startTime: "12:00",
      endTime: "13:00",
    });
    assert.equal(longestLabel.label.length, 50);

    assert.equal((await getSlots(user.token, ws.id)).length, 4);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("slots are returned ordered by start time with renumbered sort_order", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "order");
    const ws = await createWorkspace(user.token, "Slot Order");

    // Created out of order on purpose.
    await addSlot(user.token, ws.id, { label: "Third", startTime: "13:00", endTime: "14:00" });
    await addSlot(user.token, ws.id, { label: "First", startTime: "09:00", endTime: "10:00" });
    await addSlot(user.token, ws.id, { label: "Second", startTime: "11:00", endTime: "12:00" });

    const slots = await getSlots(user.token, ws.id);
    assert.deepEqual(slots.map((s) => s.label), ["First", "Second", "Third"]);
    assert.deepEqual(slots.map((s) => s.start_time), ["09:00:00", "11:00:00", "13:00:00"]);
    assert.deepEqual(slots.map((s) => s.sort_order), [1, 2, 3]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("slot overlaps return 409 on create, and touching slots are allowed", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "overlap");
    const ws = await createWorkspace(user.token, "Slot Overlap");
    await addSlot(user.token, ws.id, { startTime: "09:00", endTime: "10:00" });

    const conflicts = [
      ["09:30", "10:30"], // overlaps the end
      ["08:00", "09:30"], // overlaps the start
      ["09:00", "10:00"], // identical
      ["08:00", "11:00"], // contains it
      ["09:15", "09:45"], // inside it
    ];
    for (const [startTime, endTime] of conflicts) {
      const res = await postSlot(user.token, ws.id, { startTime, endTime });
      assert.equal(res.status, 409, `${startTime}-${endTime}`);
      assert.equal(typeof res.body.error, "string");
    }
    assert.equal((await getSlots(user.token, ws.id)).length, 1);

    // Slots that only touch at a boundary do not overlap.
    const after = await postSlot(user.token, ws.id, { startTime: "10:00", endTime: "11:00" });
    assert.equal(after.status, 201);
    const before = await postSlot(user.token, ws.id, { startTime: "08:00", endTime: "09:00" });
    assert.equal(before.status, 201);

    assert.deepEqual(
      (await getSlots(user.token, ws.id)).map((s) => s.start_time),
      ["08:00:00", "09:00:00", "10:00:00"]
    );
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("editing a slot persists changes and reorders when the start time moves", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "edit");
    const ws = await createWorkspace(user.token, "Slot Edit");
    const a = await addSlot(user.token, ws.id, { label: "A", startTime: "09:00", endTime: "10:00" });
    const b = await addSlot(user.token, ws.id, { label: "B", startTime: "11:00", endTime: "12:00" });

    const renamed = await patchSlot(user.token, ws.id, a.id, {
      label: "  A renamed  ",
      startTime: "09:00",
      endTime: "10:30",
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.slot.id, a.id);
    assert.equal(renamed.body.slot.label, "A renamed");
    assert.equal(renamed.body.slot.end_time, "10:30:00");

    // Moving A after B swaps their order.
    const moved = await patchSlot(user.token, ws.id, a.id, {
      label: "A renamed",
      startTime: "13:00",
      endTime: "14:00",
    });
    assert.equal(moved.status, 200);

    const slots = await getSlots(user.token, ws.id);
    assert.deepEqual(slots.map((s) => s.id), [b.id, a.id]);
    assert.deepEqual(slots.map((s) => s.sort_order), [1, 2]);
    assert.equal(slots[1].label, "A renamed");
    assert.equal(slots[1].start_time, "13:00:00");

    // A blank label is stored as null.
    const cleared = await patchSlot(user.token, ws.id, b.id, {
      label: "   ",
      startTime: "11:00",
      endTime: "12:00",
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.slot.label, null);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("editing a slot rejects overlaps and invalid input without changing it", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "editbad");
    const ws = await createWorkspace(user.token, "Slot Edit Conflicts");
    const a = await addSlot(user.token, ws.id, { label: "A", startTime: "09:00", endTime: "10:00" });
    const b = await addSlot(user.token, ws.id, { label: "B", startTime: "11:00", endTime: "12:00" });

    const overlap = await patchSlot(user.token, ws.id, b.id, {
      label: "B",
      startTime: "09:30",
      endTime: "11:30",
    });
    assert.equal(overlap.status, 409);

    const invalidBodies = [
      {},
      { startTime: "11:00", endTime: "11:00" },
      { startTime: "bad", endTime: "12:00" },
      { startTime: "11:00", endTime: "12:00", label: "x".repeat(51) },
    ];
    for (const body of invalidBodies) {
      const res = await patchSlot(user.token, ws.id, b.id, body);
      assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
    }

    // B is unchanged after the failed edits.
    const unchanged = (await getSlots(user.token, ws.id)).find((s) => s.id === b.id);
    assert.equal(unchanged.start_time, "11:00:00");
    assert.equal(unchanged.end_time, "12:00:00");
    assert.equal(unchanged.label, "B");

    // A slot never conflicts with itself.
    const same = await patchSlot(user.token, ws.id, a.id, {
      label: "A again",
      startTime: "09:00",
      endTime: "10:00",
    });
    assert.equal(same.status, 200);

    // Touching another slot is allowed.
    const touching = await patchSlot(user.token, ws.id, b.id, {
      label: "B",
      startTime: "10:00",
      endTime: "11:00",
    });
    assert.equal(touching.status, 200);

    const missing = await patchSlot(user.token, ws.id, 2147483647, {
      startTime: "15:00",
      endTime: "16:00",
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, "Slot not found");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a slot removes it, renumbers the rest, and a repeat returns 404", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "delete");
    const ws = await createWorkspace(user.token, "Slot Delete");
    const a = await addSlot(user.token, ws.id, { label: "A", startTime: "09:00", endTime: "10:00" });
    const b = await addSlot(user.token, ws.id, { label: "B", startTime: "10:00", endTime: "11:00" });
    const c = await addSlot(user.token, ws.id, { label: "C", startTime: "11:00", endTime: "12:00" });

    const deleted = await deleteSlot(user.token, ws.id, b.id);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { id: b.id, cascadedEntries: 0 });

    const slots = await getSlots(user.token, ws.id);
    assert.deepEqual(slots.map((s) => s.id), [a.id, c.id]);
    assert.deepEqual(slots.map((s) => s.sort_order), [1, 2]);

    const again = await deleteSlot(user.token, ws.id, b.id);
    assert.equal(again.status, 404);
    assert.equal(again.body.error, "Slot not found");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("another user cannot touch slots, and slot ids do not cross workspaces", async () => {
  const createdUserIds = [];
  try {
    const owner = await signUp(createdUserIds, "owner");
    const intruder = await signUp(createdUserIds, "intruder");
    const wsA = await createWorkspace(owner.token, "Owner A");
    const wsB = await createWorkspace(owner.token, "Owner B");
    const slot = await addSlot(owner.token, wsA.id, {
      label: "Private",
      startTime: "09:00",
      endTime: "10:00",
    });
    const validBody = { label: "Hijack", startTime: "14:00", endTime: "15:00" };

    // Intruder against the owner's workspace.
    const create = await postSlot(intruder.token, wsA.id, validBody);
    assert.equal(create.status, 404);
    assert.equal(create.body.error, "Workspace not found");

    const edit = await patchSlot(intruder.token, wsA.id, slot.id, validBody);
    assert.equal(edit.status, 404);

    const del = await deleteSlot(intruder.token, wsA.id, slot.id);
    assert.equal(del.status, 404);

    // Owner using a slot id from workspace A through workspace B.
    const crossEdit = await patchSlot(owner.token, wsB.id, slot.id, validBody);
    assert.equal(crossEdit.status, 404);
    assert.equal(crossEdit.body.error, "Slot not found");

    const crossDelete = await deleteSlot(owner.token, wsB.id, slot.id);
    assert.equal(crossDelete.status, 404);

    // Nothing changed.
    const slotsA = await getSlots(owner.token, wsA.id);
    assert.equal(slotsA.length, 1);
    assert.equal(slotsA[0].label, "Private");
    assert.equal(slotsA[0].start_time, "09:00:00");
    assert.deepEqual(await getSlots(owner.token, wsB.id), []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a workspace removes its slots", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "cascade");
    const ws = await createWorkspace(user.token, "Slot Cascade");
    await addSlot(user.token, ws.id, { startTime: "09:00", endTime: "10:00" });
    await addSlot(user.token, ws.id, { startTime: "10:00", endTime: "11:00" });

    const before = await pool.query(
      "SELECT COUNT(*)::int AS n FROM timetable_slots WHERE timetable_id = $1",
      [ws.id]
    );
    assert.equal(before.rows[0].n, 2);

    const del = await request(app)
      .delete(`/api/timetables/${ws.id}`)
      .set("Authorization", bearer(user.token));
    assert.equal(del.status, 200);

    const afterDelete = await pool.query(
      "SELECT COUNT(*)::int AS n FROM timetable_slots WHERE timetable_id = $1",
      [ws.id]
    );
    assert.equal(afterDelete.rows[0].n, 0);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

after(async () => {
  await pool.end();
});
