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

const PASSWORD = "Cadence-analytics-password-2026!";
const BASE = "/api/analytics/overview";
const MAX_INT = 2147483647;
const bearer = (token) => `Bearer ${token}`;

async function signUp(ids, label) {
  const email = `cadence-analytics-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body?.user?.id) ids.push(res.body.user.id);
  assert.equal(res.status, 201, `signup ${label}`);
  return { id: res.body.user.id, token: res.body.token };
}

function api(token, method, url, body) {
  const req = request(app)[method](url).set("Authorization", bearer(token));
  return body === undefined ? req : req.send(body);
}

async function createWorkspace(token, name) {
  const res = await api(token, "post", "/api/timetables", { name });
  assert.equal(res.status, 201, `create workspace ${name}`);
  return res.body.timetable;
}

async function addSlot(token, workspaceId, startTime, endTime) {
  const res = await api(
    token,
    "post",
    `/api/timetables/${workspaceId}/slots`,
    { startTime, endTime }
  );
  assert.equal(res.status, 201, "create timetable slot");
  return res.body.slot;
}

async function addSubject(token, name) {
  const res = await api(token, "post", "/api/subjects", {
    name,
    color: "#14b8a6",
  });
  assert.equal(res.status, 201, `create subject ${name}`);
  return res.body.subject;
}

async function addHomework(token, title, dueDate, status, priority = "normal") {
  const res = await api(token, "post", "/api/homework", {
    title,
    dueDate,
    status,
    priority,
  });
  assert.equal(res.status, 201, `create homework ${title}`);
  return res.body;
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

function dateOffset(base, offset) {
  const date = new Date(`${base}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

test("analytics requires authentication", async () => {
  const res = await request(app).get(BASE);
  assert.equal(res.status, 401);
});

test("analytics validates scalar query parameters and integer bounds", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "query");
    const cases = [
      ["?timetableId=0", "timetableId must be a positive integer"],
      ["?timetableId=-1", "timetableId must be a positive integer"],
      ["?timetableId=1.5", "timetableId must be a positive integer"],
      [`?timetableId=${MAX_INT + 1}`, "timetableId must be a positive integer"],
      ["?timetableId[]=1", "timetableId must be a positive integer"],
      ["?days=0", "days must be 7, 30, or 90"],
      ["?days=8", "days must be 7, 30, or 90"],
      ["?days=7&days=30", "days must be 7, 30, or 90"],
      ["?days[]=7", "days must be 7, 30, or 90"],
      ["?groupTag=G1", "groupTag must be all, g1, or g2"],
      ["?groupTag[]=g1", "groupTag must be all, g1, or g2"],
    ];

    for (const [query, message] of cases) {
      const res = await api(user.token, "get", `${BASE}${query}`);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error, message, query);
    }

    for (const days of [7, 30, 90]) {
      const res = await api(user.token, "get", `${BASE}?days=${days}`);
      assert.equal(res.status, 200, `days=${days}`);
      assert.equal(res.body.windowDays, days);
      assert.equal(res.body.homework.dueByDate.length, days);
      assert.equal(res.body.homework.createdByDate.length, days);
      assert.equal(res.body.timetableActivity.length, days);
    }
  } finally {
    await cleanupUsers(ids);
  }
});

test("analytics returns empty data and zero completion for a new user", async () => {
  const ids = [];
  try {
    const user = await signUp(ids, "empty");
    const res = await api(user.token, "get", BASE);
    assert.equal(res.status, 200);
    assert.equal(res.body.windowDays, 30);
    assert.deepEqual(res.body.workspaces, []);
    assert.equal(res.body.homework.total, 0);
    assert.deepEqual(res.body.homework.byStatus, {
      todo: 0,
      inProgress: 0,
      done: 0,
    });
    assert.equal(res.body.homework.completionPercent, 0);
    assert.equal(res.body.vault.totalResources, 0);
    assert.equal(res.body.vault.storageBytes, "0");
  } finally {
    await cleanupUsers(ids);
  }
});

test("analytics computes synthetic data and isolates each user", async () => {
  const ids = [];
  try {
    const owner = await signUp(ids, "owner");
    const other = await signUp(ids, "other");

    const workspace = await createWorkspace(owner.token, "Analytics Test");
    const slot = await addSlot(owner.token, workspace.id, "09:00", "10:30");
    const subject = await addSubject(owner.token, "Analytics Subject");
    const entry = await api(owner.token, "post", `/api/timetables/${workspace.id}/entries`, {
      slotId: slot.id,
      dayOfWeek: 1,
      subjectId: subject.id,
    });
    assert.equal(entry.status, 201, "create timetable entry");

    const todayResult = await pool.query("SELECT CURRENT_DATE::text AS today");
    const today = todayResult.rows[0].today;
    await addHomework(owner.token, "Overdue task", dateOffset(today, -1), "todo", "high");
    await addHomework(owner.token, "Completed task", today, "done", "low");
    await addHomework(owner.token, "Upcoming task", dateOffset(today, 3), "in_progress");

    const vault = await api(owner.token, "post", "/api/vault/items", {
      resourceType: "link",
      title: "Analytics Link",
      urlPath: "https://example.com/analytics",
      folderName: "Analytics Folder",
    });
    assert.equal(vault.status, 201, "create synthetic Vault link");

    const otherWorkspace = await createWorkspace(other.token, "Other User Workspace");
    await addHomework(other.token, "Other user's task", today, "todo");

    const res = await api(owner.token, "get", BASE);
    assert.equal(res.status, 200);

    assert.equal(res.body.workspaces.length, 1);
    const reportWorkspace = res.body.workspaces[0];
    assert.equal(reportWorkspace.timetableId, workspace.id);
    assert.equal(reportWorkspace.name, "Analytics Test");
    assert.equal(reportWorkspace.schedules.length, 3);
    for (const schedule of reportWorkspace.schedules) {
      assert.equal(schedule.weeklyMinutes, 90);
      assert.equal(schedule.classCount, 1);
      assert.equal(schedule.activeDays, 1);
      assert.equal(schedule.byDay[0].scheduledMinutes, 90);
      assert.equal(schedule.bySubject[0].subjectId, subject.id);
      assert.equal(schedule.bySubject[0].classCount, 1);
    }

    assert.equal(res.body.homework.total, 3);
    assert.deepEqual(res.body.homework.byStatus, {
      todo: 1,
      inProgress: 1,
      done: 1,
    });
    assert.equal(res.body.homework.completionPercent, 33.3);
    assert.equal(res.body.homework.overdue, 1);
    assert.equal(res.body.homework.dueToday, 0);
    assert.equal(res.body.homework.dueNext7Days, 1);

    assert.equal(res.body.vault.totalResources, 1);
    assert.equal(res.body.vault.linkCount, 1);
    assert.equal(res.body.vault.fileCount, 0);
    assert.equal(res.body.vault.storageBytes, "0");
    assert.equal(res.body.vault.byDestination[0].destinationType, "folder");
    assert.equal(res.body.vault.byDestination[0].folderName, "Analytics Folder");

    const foreign = await api(
      owner.token,
      "get",
      `${BASE}?timetableId=${otherWorkspace.id}`
    );
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error, "Timetable not found");

    const filtered = await api(
      owner.token,
      "get",
      `${BASE}?timetableId=${workspace.id}&groupTag=g1`
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.workspaces.length, 1);
    assert.equal(filtered.body.workspaces[0].schedules.length, 1);
    assert.equal(filtered.body.workspaces[0].schedules[0].groupTag, "g1");

    const otherReport = await api(other.token, "get", BASE);
    assert.equal(otherReport.status, 200);
    assert.equal(otherReport.body.workspaces.length, 1);
    assert.equal(otherReport.body.workspaces[0].timetableId, otherWorkspace.id);
    assert.equal(otherReport.body.homework.total, 1);
    assert.equal(otherReport.body.vault.totalResources, 0);
  } finally {
    await cleanupUsers(ids);
  }
});

after(async () => {
  await pool.end();
});
