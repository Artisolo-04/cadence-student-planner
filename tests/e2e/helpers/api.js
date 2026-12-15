const API = process.env.E2E_API_URL || 'http://127.0.0.1:4000/api';
const PASSWORD = 'Passw0rd!test';
let counter = 0;

function uniqueEmail() {
  return `e2e_${Date.now()}_${process.pid}_${counter++}@example.com`;
}

// Creates a fresh user through the API. Never calls /auth/login (rate limited).
async function createUser(request, { withProfile = false } = {}) {
  const email = uniqueEmail();
  const res = await request.post(`${API}/auth/signup`, {
    data: { email, password: PASSWORD },
  });
  if (res.status() !== 201) {
    throw new Error(`signup failed: ${res.status()} ${await res.text()}`);
  }
  const { token, user } = await res.json();
  if (withProfile) {
    const p = await request.put(`${API}/profile`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { fullName: 'Test Student', faculty: 'Engineering', classYear: 'Year 2' },
    });
    if (!p.ok()) throw new Error(`profile failed: ${p.status()} ${await p.text()}`);
  }
  return { id: user.id, email, password: PASSWORD, token };
}

// Puts the token in localStorage before the app loads (acts as "already logged in").
async function useSession(page, token) {
  await page.addInitScript((t) => localStorage.setItem('cadence_token', t), token);
}

const getToken = (page) => page.evaluate(() => localStorage.getItem('cadence_token'));

async function createSubject(request, token, { name = 'Mathematics', teacher = '', color = '#14b8a6' } = {}) {
  const res = await request.post(`${API}/subjects`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name, teacher, color },
  });
  if (res.status() !== 201 && res.status() !== 200) {
    throw new Error(`createSubject failed: ${res.status()} ${await res.text()}`);
  }
  return (await res.json()).subject;
}

const authHeaders = (token) => ({ Authorization: `Bearer ${token}` });

async function createWorkspace(request, token, name) {
  const res = await request.post(`${API}/timetables`, { headers: authHeaders(token), data: { name } });
  if (res.status() !== 201) throw new Error(`createWorkspace failed: ${res.status()} ${await res.text()}`);
  return (await res.json()).timetable;
}

async function setMyGroup(request, token, id, myGroup) {
  const res = await request.patch(`${API}/timetables/${id}/my-group`, {
    headers: authHeaders(token),
    data: { myGroup },
  });
  if (!res.ok()) throw new Error(`setMyGroup failed: ${res.status()} ${await res.text()}`);
}

async function listWorkspaces(request, token) {
  const res = await request.get(`${API}/timetables`, { headers: authHeaders(token) });
  return (await res.json()).timetables;
}

// Makes this workspace the active one when the app loads.
async function setLastWorkspace(page, id) {
  await page.addInitScript((i) => localStorage.setItem('cadence_last_workspace', String(i)), id);
}

// Local calendar day (YYYY-MM-DD), offset by N days from today. The app uses local time.
function isoDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// Creates homework through the API. The API returns the homework object directly.
async function createHomework(request, token, { title, dueDate = isoDay(3), subjectId = null, notes = '', status, priority } = {}) {
  const data = { title, dueDate, subjectId, notes };
  if (status) data.status = status;
  if (priority) data.priority = priority;
  const res = await request.post(`${API}/homework`, { headers: authHeaders(token), data });
  if (res.status() !== 201) throw new Error(`createHomework failed: ${res.status()} ${await res.text()}`);
  return res.json();
}

module.exports = {
  API, PASSWORD, uniqueEmail, createUser, createSubject, createWorkspace,
  setMyGroup, listWorkspaces, setLastWorkspace, useSession, getToken,
  isoDay, createHomework,
};
