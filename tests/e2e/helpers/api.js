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

module.exports = { API, PASSWORD, uniqueEmail, createUser, useSession, getToken };
