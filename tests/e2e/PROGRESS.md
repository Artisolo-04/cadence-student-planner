# E2E progress (Playwright, tests/e2e)

## Areas
1. setup + auth: DONE (12 tests: signup, login, logout, route guards, profile setup)
2. settings + subjects: DONE (22 tests: profile form, group per workspace, theme, sidebar workspace switcher, subjects CRUD, detail drawer basics)
3. homework: TODO (next)
4. dashboard + analytics (smoke): TODO
5. timetable (wizard, grid, drag and drop): TODO
6. vault (workspaces/folders, then upload/preview): TODO
7. full run on dev, fix remaining failures: TODO

## Not covered yet (candidates for later)
- Avatar upload modal in settings (needs a real image file, AvatarUploadModal.jsx not read yet)
- Subject drawer: homework checkbox toggle (Checkbox.jsx not read), "Toggle Timetable Grid View" (belongs with timetable area), schedule list with real entries
- Subject colour picker (ColorSwatchPicker)

## Known app issues
- UserMenu "Profile" item navigates to /profile, but App.jsx has no such route (the catch-all redirects to /). Not tested.

## Setup notes
- Playwright lives in tests/e2e (own package.json). Config: playwright.config.js, baseURL http://localhost:5173, 1 worker, testMatch **/*.spec.js.
- Specs: auth/, settings/, subjects/ (one folder per area). Helpers: helpers/api.js.
- Servers must be running: backend (cd backend && npm run dev), frontend (cd frontend && npm run dev -- --host).
- helpers/api.js exports: API, PASSWORD, uniqueEmail, createUser(request, { withProfile }), createSubject(request, token, {name, teacher, color}), createWorkspace(request, token, name), setMyGroup(request, token, id, group), listWorkspaces(request, token), setLastWorkspace(page, id), useSession(page, token), getToken(page).
- createUser signs up through the API and never calls /auth/login. useSession seeds localStorage cadence_token with addInitScript (runs on every page load, including reloads).
- Login is rate limited to 10 per 15 min per IP (in memory). Only 2 UI logins per run. If you see "Too many login attempts", restart the backend.
- The active workspace is the id in localStorage cadence_last_workspace (else the first timetable). setLastWorkspace makes it deterministic. Because it is an init script, it also resets the active workspace on reload.
- API profile fields are snake_case (full_name). Timetables expose my_group (null, "g1", "g2").
- data-testid added: user-menu-button (UserMenu.jsx).
- Every run leaves e2e_*@example.com users and their data in the DB.

## Selector gotchas learned
- Subject cards are <article role="button">: their accessible name contains "Edit X"/"Delete X". Use exact: true for the icon buttons and page.locator('article').filter({ hasText }) for cards.
- Toasts repeat names (e.g. "Subject added" + subject name). Never use a bare getByText(name); scope to a card or section.
- Dropdown (components/ui/Dropdown.jsx): trigger is a <button id> labelled by <label for>, so getByLabel('Workspace', { exact: true }) works. Options are role="option" in a portal on document.body.
- Sidebar workspace switcher: page.locator('aside').getByRole('button', { name: <workspace name> }); options are role="option".
- Modal has role="dialog"; the subject detail drawer does NOT (use its h3 heading, close with Escape).
- Theme: toggle is getByRole('main').getByRole('button', { name: 'Toggle theme' }); state is the "dark" class on <html> and localStorage cadence-theme.

## Commands
- Run all: cd tests/e2e && npx playwright test
- One area: npx playwright test settings subjects
- One file: npx playwright test auth/signup.spec.js
- Headed: npm run test:headed
- Report: npm run report
