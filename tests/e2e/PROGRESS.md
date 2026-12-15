# E2E progress (Playwright, tests/e2e)

## Areas
1. setup + auth: DONE (12 tests: signup, login, logout, route guards, profile setup)
2. settings + subjects: DONE (22 tests: profile form, group per workspace, theme, sidebar workspace switcher, subjects CRUD, detail drawer basics)
3. homework: DONE (18 tests: CRUD, status, filters, board)
4. dashboard + analytics (smoke): DONE (2 tests: dashboard student card, analytics overview summary tiles)
5. timetable (wizard, grid, drag and drop): TODO (next)
6. vault (workspaces/folders, then upload/preview): TODO
7. full run on dev, fix remaining failures: TODO

Total: 54 tests; all green in previous area runs (about 1.1 min for the original 52). Dashboard smoke run: 2 passed in 2.8s.

## Not covered yet (candidates for later)
- Avatar upload modal in settings (needs a real image file; AvatarUploadModal.jsx not read yet)
- Subject drawer: homework checkbox toggle, "Toggle Timetable Grid View", schedule list with real entries
- Subject colour picker (ColorSwatchPicker)
- Homework: toasts and Undo action, due filters Today/Next 7 days/Later, notes/title search on notes, phone layout
- Dashboard and analytics have smoke coverage only; richer interactions are not covered

## Known app issues
- UserMenu "Profile" item navigates to /profile, but App.jsx has no such route (the catch-all redirects to /). Not tested.
- HomeworkPage.handleReorder calls PATCH /homework/:id/position, which does not exist in backend routes. It is dead code today; nothing breaks unless drag reorder is added.

## Setup notes
- Playwright lives in tests/e2e (own package.json). Config: playwright.config.js, baseURL http://localhost:5173, 1 worker, testMatch **/*.spec.js.
- Specs: auth/, settings/, subjects/, homework/, dashboard/. Helpers: helpers/api.js, helpers/homework-ui.js.
- Servers: backend (cd backend && E2E_NO_RATE_LIMIT=1 npm run dev), frontend (cd frontend && npm run dev -- --host).
- E2E_NO_RATE_LIMIT=1 turns off auth rate limits. Without it signup is limited to 100/hour/IP and login to 10 per 15 min. Restart the backend to reset the in-memory limits.
- Right after a backend restart the first full run can show timeouts on the first tests (cold start). Rerun before debugging.
- helpers/api.js exports: API, PASSWORD, uniqueEmail, createUser(request, { withProfile }), createSubject(request, token, {name, teacher, color}), createWorkspace(request, token, name), setMyGroup(request, token, id, group), listWorkspaces(request, token), setLastWorkspace(page, id), useSession(page, token), getToken(page), isoDay(offsetDays), createHomework(request, token, {title, dueDate, subjectId, notes, status, priority}).
- createUser signs up through the API and never calls /auth/login. useSession seeds localStorage cadence_token with addInitScript.
- The active workspace is the id in localStorage cadence_last_workspace (else the first timetable). setLastWorkspace makes it deterministic.
- API profile fields are snake_case (full_name). Timetables expose my_group (null, "g1", "g2"). POST /homework returns the homework object directly.
- data-testid added: user-menu-button, homework-row, board-column-<status>.
- Homework tests use desktop viewport; rows appear at 640px and up, inline calendar at 768px and up.
- Every run leaves e2e_*@example.com users and their data in the DB.

## Selector gotchas learned
- Subject cards are <article role="button">: accessible name contains "Edit X"/"Delete X". Use exact: true for icon buttons and page.locator('article').filter({ hasText }) for cards.
- Toasts can repeat names. Scope text locators to a card or section.
- Dropdown triggers are labelled by their associated <label>; getByLabel('Workspace', { exact: true }) works. Options use role="option" in a portal on document.body.
- Subject detail drawer has no dialog role; use its h3 heading and close with Escape.
- Theme toggle is under main and state is the "dark" class on <html> and localStorage cadence-theme.
- Homework DatePicker is an always-open calendar on desktop; day cells have data-iso="YYYY-MM-DD" and aria-pressed. Its checkbox input is sr-only, so click with { force: true }.
- Homework view switch uses role="tab"; filters drawer is role="dialog" named "Homework filters". Due and sort selects use role="listbox" options.
- Homework due text uses toLocaleDateString (en-US in Playwright), see fmtDue.
- Dashboard smoke assertions use visible "Student ID" and "Test Student" text. Analytics smoke assertions use the Analytics heading and summary labels.

## Commands
- Run all: cd tests/e2e && npx playwright test
- One area: cd tests/e2e && npx playwright test dashboard
- One file: cd tests/e2e && npx playwright test dashboard/smoke.spec.js
- Headed: cd tests/e2e && npm run test:headed
- Report: cd tests/e2e && npm run report
