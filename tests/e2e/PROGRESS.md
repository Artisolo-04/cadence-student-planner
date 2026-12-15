# E2E progress (Playwright, tests/e2e)

## Areas
1. setup + auth: DONE (12 tests: signup, login, logout, route guards, profile setup)
2. settings + subjects: DONE (22 tests: profile form, group per workspace, theme, sidebar workspace switcher, subjects CRUD, detail drawer basics)
3. homework: DONE (18 tests: crud.spec, status.spec, filters.spec, board.spec)
4. dashboard + analytics (smoke): TODO (next)
5. timetable (wizard, grid, drag and drop): TODO
6. vault (workspaces/folders, then upload/preview): TODO
7. full run on dev, fix remaining failures: TODO

Total today: 52 tests, all green (about 1.1 min).

## Not covered yet (candidates for later)
- Avatar upload modal in settings (needs a real image file, AvatarUploadModal.jsx not read yet)
- Subject drawer: homework checkbox toggle, "Toggle Timetable Grid View" (belongs with timetable area), schedule list with real entries
- Subject colour picker (ColorSwatchPicker)
- Homework: toasts and the Undo action (lib/toast not read), due filters Today/Next 7 days/Later, notes/title search on notes, phone layout (cards, bottom-sheet date picker)

## Known app issues
- UserMenu "Profile" item navigates to /profile, but App.jsx has no such route (the catch-all redirects to /). Not tested.
- HomeworkPage.handleReorder calls PATCH /homework/:id/position, which does not exist in backend routes. It is dead code today (HomeworkBoard never passes onReorder to the columns), so nothing breaks. Would fail if drag reorder is added.

## Setup notes
- Playwright lives in tests/e2e (own package.json). Config: playwright.config.js, baseURL http://localhost:5173, 1 worker, testMatch **/*.spec.js.
- Specs: auth/, settings/, subjects/, homework/ (one folder per area). Helpers: helpers/api.js, helpers/homework-ui.js.
- Servers must be running: backend (cd backend && E2E_NO_RATE_LIMIT=1 npm run dev), frontend (cd frontend && npm run dev -- --host).
- E2E_NO_RATE_LIMIT=1 turns off the auth rate limits (backend/src/middleware/authRateLimit.js, skip option). Off by default. Without it signup is limited to 100/hour/IP and login to 10 per 15 min (in memory, restart the backend to reset). If you see 429, restart the backend with the flag.
- Right after a backend restart the first full run can show timeouts on the first tests (cold start). Rerun before debugging.
- helpers/api.js exports: API, PASSWORD, uniqueEmail, createUser(request, { withProfile }), createSubject(request, token, {name, teacher, color}), createWorkspace(request, token, name), setMyGroup(request, token, id, group), listWorkspaces(request, token), setLastWorkspace(page, id), useSession(page, token), getToken(page), isoDay(offsetDays), createHomework(request, token, {title, dueDate, subjectId, notes, status, priority}).
- helpers/homework-ui.js exports: hwTitle, dialog, rows, rowOf, fmtDue, openHomework(page, request, { subjects, homework }), choose(page, label, optionName), pickDate(page, iso).
- createUser signs up through the API and never calls /auth/login. useSession seeds localStorage cadence_token with addInitScript (runs on every page load, including reloads).
- The active workspace is the id in localStorage cadence_last_workspace (else the first timetable). setLastWorkspace makes it deterministic.
- API profile fields are snake_case (full_name). Timetables expose my_group (null, "g1", "g2"). POST /homework returns the homework object directly.
- data-testid added: user-menu-button (UserMenu.jsx), homework-row (desktop row in HomeworkRow.jsx), board-column-<status> (BoardColumn.jsx).
- Homework tests run at the desktop viewport (rows appear at 640px and up, inline calendar at 768px and up). Chromium Desktop Chrome is 1280 wide.
- Every run leaves e2e_*@example.com users and their data in the DB.

## Selector gotchas learned
- Subject cards are <article role="button">: their accessible name contains "Edit X"/"Delete X". Use exact: true for the icon buttons and page.locator('article').filter({ hasText }) for cards.
- Toasts repeat names (e.g. "Subject added" + subject name). Never use a bare getByText(name); scope to a card or section.
- Dropdown (components/ui/Dropdown.jsx): trigger is a <button id> labelled by <label for>, so getByLabel('Workspace', { exact: true }) works. Options are role="option" in a portal on document.body. The trigger text is the selected label, so a row status dropdown is getByRole('button', { name: 'To do', exact: true }).
- Modal has role="dialog"; the subject detail drawer does NOT (use its h3 heading, close with Escape).
- Theme: toggle is getByRole('main').getByRole('button', { name: 'Toggle theme' }); state is the "dark" class on <html> and localStorage cadence-theme.
- Homework form: DatePicker is an always-open calendar on desktop; every day cell has data-iso="YYYY-MM-DD" and aria-pressed. Checkbox input is sr-only, so click it with { force: true }.
- Homework view switch is role="tab" (List / Board). Filters drawer is role="dialog" named "Homework filters"; due and sort selects are role="listbox" options.
- Homework due text uses toLocaleDateString (en-US in Playwright), see fmtDue.

## Commands
- Run all: cd tests/e2e && npx playwright test
- One area: npx playwright test homework
- One file: npx playwright test auth/signup.spec.js
- Headed: npm run test:headed
- Report: npm run report
