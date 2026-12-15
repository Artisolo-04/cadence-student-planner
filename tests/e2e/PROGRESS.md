# E2E progress (Playwright, tests/e2e)

## Areas
1. setup + auth: DONE (12 tests: signup, login, logout, route guards, profile setup)
2. settings + subjects: DONE (22 tests: profile form, group per workspace, theme, sidebar workspace switcher, subjects CRUD, detail drawer basics)
3. homework: DONE (18 tests: CRUD, status, filters, board)
4. dashboard + analytics (smoke): DONE (2 tests: dashboard student card, analytics overview summary tiles)
5. timetable: DONE (3 tests: wizard validation and creation, grid subject assignment, drag and drop)
6. vault: DONE (4 tests: custom workspace creation, duplicate name rejection, workspace deletion, text file upload and preview)
7. full run on dev, fix remaining failures: TODO

Total: 61 tests. Vault tests passed (4 tests, 8.6s). Areas 1–5 passed in previous runs; no full run on dev yet.

## Not covered yet (candidates for later)
- Avatar upload modal in settings (needs a real image file; AvatarUploadModal.jsx not read yet)
- Subject drawer: homework checkbox toggle, "Toggle Timetable Grid View", schedule list with real entries
- Subject colour picker (ColorSwatchPicker)
- Homework: toasts and Undo action, due filters Today/Next 7 days/Later, notes/title search on notes, phone layout
- Dashboard and analytics richer interactions beyond smoke coverage
- Timetable: edit setup, delete, group/view options, clearing or changing entries, drag moves/resizing, undo/redo
- Vault: University Tracks workspace flows, resource links, filters, list layout, file deletion, PDF/DOCX/XLSX previews
- Vault empty custom workspace rename; tracked below as an app bug

## Known app issues
- UserMenu "Profile" item navigates to /profile, but App.jsx has no such route (the catch-all redirects to /). Not tested.
- HomeworkPage.handleReorder calls PATCH /homework/:id/position, which does not exist in backend routes. It is dead code today; nothing breaks unless drag reorder is added.
- Renaming an empty custom vault workspace is not persisted. The UI strips the hidden .vault_sentinel item before rename, so the rename has no resource IDs to update. Deleting the renamed workspace then returns "Folder not found or already empty."

## Setup notes
- Playwright lives in tests/e2e (own package.json). Config: playwright.config.js, baseURL http://localhost:5173, 1 worker, testMatch **/*.spec.js.
- Specs: auth/, settings/, subjects/, homework/, dashboard/, timetable/, vault/. Helpers: helpers/api.js, helpers/homework-ui.js.
- Servers: backend (cd backend && E2E_NO_RATE_LIMIT=1 npm run dev), frontend (cd frontend && npm run dev -- --host).
- E2E_NO_RATE_LIMIT=1 turns off auth rate limits. Without it signup is limited to 100/hour/IP and login to 10 per 15 min. Restart backend to reset in-memory limits.
- Right after a backend restart the first full run can show timeouts on the first tests (cold start). Rerun before debugging.
- helpers/api.js exports: API, PASSWORD, uniqueEmail, createUser(request, { withProfile }), createSubject(request, token, {name, teacher, color}), createWorkspace(request, token, name), setMyGroup(request, token, id, group), listWorkspaces(request, token), setLastWorkspace(page, id), useSession(page, token), getToken(page), isoDay(offsetDays), createHomework(request, token, {title, dueDate, subjectId, notes, status, priority}).
- createUser signs up through the API and never calls /auth/login. useSession seeds localStorage cadence_token with addInitScript.
- The active workspace is the id in localStorage cadence_last_workspace (else the first timetable). setLastWorkspace makes it deterministic.
- API profile fields are snake_case (full_name). Timetables expose my_group (null, "g1", "g2"). POST /homework returns the homework object directly.
- Timetable grid tests seed timetable, day, slot, and subject through the API. Wizard spec covers the UI setup flow.
- Vault workspaces are represented by a hidden .vault_sentinel link resource; useVaultData strips sentinel items from display. Custom workspace deletion coverage seeds a workspace through the API before reloading the page.
- Vault upload preview uses an in-memory UTF-8 .txt fixture with Playwright setInputFiles. The hidden file input is scoped to the Add resource dialog; selected filename appears in both form and dropzone.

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
- Timetable grid cells expose data-cell-key; saved entries expose data-entry-card and data-subject-id. Grid weekday labels are CSS-uppercase, so use a case-insensitive text matcher.
- For timetable drag and drop, start from the subject chip’s visible grip icon and use locator.dragTo with steps: 12 so dynamic drop targets render during movement.
- Vault content view controls expose tabs named "University Tracks" and "Custom Workspaces". The custom workspace explorer exposes an h3 heading and a "Close" button.
- Vault resource cards expose an exact "Open" button; text preview is a dialog named "Preview of <filename>".

## Commands
- Run all: cd tests/e2e && npx playwright test
- One area: cd tests/e2e && npx playwright test vault
- One file: cd tests/e2e && npx playwright test vault/workspaces.spec.js
- Headed: cd tests/e2e && npm run test:headed
- Report: cd tests/e2e && npm run report
