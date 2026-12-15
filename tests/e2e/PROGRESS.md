# E2E progress (Playwright, tests/e2e)

## Areas
1. setup + auth: DONE (12 tests: signup, login, logout, route guards, profile setup)
2. settings + subjects: TODO
3. homework: TODO
4. dashboard + analytics (smoke): TODO
5. timetable (wizard, grid, drag and drop): TODO
6. vault (workspaces/folders, then upload/preview): TODO
7. full run on dev, fix remaining failures: TODO

## Known app issues
- UserMenu "Profile" item navigates to /profile, but App.jsx has no such route (the catch-all redirects to /). Not tested yet.

## Setup notes
- Playwright lives in tests/e2e (own package.json). Config: playwright.config.js, baseURL http://localhost:5173, 1 worker.
- Servers must be running: backend (cd backend && npm run dev), frontend (cd frontend && npm run dev -- --host).
- helpers/api.js: createUser(request, { withProfile }) signs up through the API (never calls /auth/login), useSession(page, token) seeds localStorage cadence_token, getToken(page).
- Login is rate limited to 10 per 15 min per IP (in memory). Only 2 UI logins per run. If you see "Too many login attempts", restart the backend.
- API profile fields are snake_case (full_name).
- data-testid added: user-menu-button (UserMenu.jsx).
- Every run leaves e2e_*@example.com users in the DB.

## Commands
- Run all: cd tests/e2e && npx playwright test
- One file: npx playwright test auth/signup.spec.js
- Headed: npm run test:headed
- Report: npm run report
