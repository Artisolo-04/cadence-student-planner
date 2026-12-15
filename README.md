# Cadence

Cadence is a student planner for building a weekly timetable, tracking homework, and keeping study resources in one place.
Built with React, Express, and PostgreSQL, with dedicated backend and browser test suites.

**V1 test suites:** 129 backend tests · 61 Playwright end-to-end tests

## 📸 Screenshots

| Dashboard | Timetable |
| --- | --- |
| ![Cadence dashboard](docs/screenshots/dashboard.png) | ![Weekly timetable grid](docs/screenshots/timetable-grid.png) |

| Homework board | Subject details |
| --- | --- |
| ![Homework board](docs/screenshots/homework-board.png) | ![Subject detail drawer](docs/screenshots/subjects-detail.png) |

| Analytics | Vault |
| --- | --- |
| ![Analytics overview](docs/screenshots/analytics.png) | ![Vault TXT preview](docs/screenshots/vault-preview.png) |

## ✨ Features

- **Plan your week:** Create timetable workspaces, choose days and time slots, then assign subjects, groups, and rooms.
- **Edit with confidence:** Move timetable entries in the grid and undo or redo changes.
- **Track homework:** Add due dates, priorities, notes, and statuses. Use list and board views, filters, search, and sorting.
- **Manage subjects:** Add, edit, and organize subjects, then open their schedule and homework details.
- **See the week at a glance:** Check today’s next class, weekly schedule, homework progress, upcoming work, and saved resources on the dashboard.
- **Review your progress:** Explore class time, homework status, deadlines, activity, and vault summaries over 7, 30, or 90 days.
- **Keep study resources together:** Organize links and PDF, DOCX, XLSX, and TXT files by subject or custom workspace. TXT upload and preview are covered by an E2E test.
- **Make it yours:** Edit your profile, choose a timetable group, and switch themes.

## 🧰 Tech stack

| Area | Tools |
| --- | --- |
| Frontend | React, Vite, React Router, Tailwind CSS |
| Backend | Node.js, Express |
| Database | PostgreSQL |
| Authentication | JSON Web Tokens, bcrypt |
| API protection and uploads | Helmet, CORS, express-rate-limit, Multer |
| Tests | Node.js test runner, Supertest, Playwright |

## 🏗️ Architecture

```text
Browser (React + Vite, localhost:5173)
              |
              | JSON requests with a bearer token
              v
Express API (127.0.0.1:4000)
       |              |
       v              v
PostgreSQL       Local uploads
                 avatars + vault files
```

The frontend talks to the API. The API stores application data in PostgreSQL and uploaded files on disk.

## ⚡ Quick start

### Prerequisites

- Node.js and npm
- PostgreSQL, with a database and user ready for Cadence

### 1. Set up the database

From the repository root, apply the schema to your database. Replace the placeholders with the database user and database name you configured locally:

```bash
psql -U YOUR_DB_USER -d YOUR_DB_NAME -f backend/sql/schema.sql
```

### 2. Configure and start the backend

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` with your local database details and a generated `JWT_SECRET`. Then start the API:

```bash
npm run dev
```

The local API defaults to `http://127.0.0.1:4000`.

### 3. Start the frontend

In a second terminal, from the repository root:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### Environment variable names

Copy `.env.example` as a starting point. Keep your actual credentials and secrets in your local `.env` file.

| Name | Requirement |
| --- | --- |
| `PORT` | Optional |
| `HOST` | Optional |
| `DB_HOST` | Optional |
| `DB_PORT` | Optional |
| `DB_USER` | Required |
| `DB_PASSWORD` | Required |
| `DB_NAME` | Required |
| `JWT_SECRET` | Required |
| `CORS_ORIGINS` | Optional |

## 🧪 Tests

The backend suite has **129 tests** and uses Node’s built-in test runner with Supertest. It needs PostgreSQL running with the schema applied. It reads its settings from `backend/.env.test`, which is git-ignored, so create it first. Use the same variable names as `.env.example`. A separate test database is a good idea, so the tests never mix with your everyday data.

```bash
cd backend
cp .env.example .env.test   # then edit the values
npm test
```

The Playwright end-to-end suite has **61 tests**. Start both servers first. In the first terminal, start the backend with the test-only flag that turns off the auth rate limits:

```bash
cd backend
E2E_NO_RATE_LIMIT=1 npm run dev
```

In a second terminal, start the frontend:

```bash
cd frontend
npm run dev
```

In a third terminal, run the tests:

```bash
cd tests/e2e
npm install
npx playwright install chromium   # first time only
npm test
```

Use `E2E_NO_RATE_LIMIT=1` only for test runs. It switches off the login and signup rate limits.

## 📂 Project structure

```text
backend/
  sql/                 PostgreSQL schema and migrations
  src/
    controllers/        API request handlers
    middleware/         Authentication, rate limits, and uploads
    models/             Database access
    routes/             API routes
frontend/
  src/
    components/         Shared interface components
    context/            Shared app state
    hooks/              Reusable React hooks
    layouts/            Protected app layout
    pages/              Dashboard and feature pages
tests/
  backend/              Node.js and Supertest tests
  e2e/                  Playwright tests
```

## 🛠️ How I work

- I use `dev` for development and `main` for releases.
- I run the backend and E2E suites before merging.
- Over 90% of my commits use conventional prefixes such as `feat:`, `fix:`, and `docs:`.

## 🔐 Security notes

- Protected API routes require a bearer token. Passwords are stored as bcrypt hashes; JWTs expire after 7 days.
- Helmet adds security headers. CORS uses explicit allowed origins and rejects a wildcard origin.
- Login and signup have rate limits. The E2E-only `E2E_NO_RATE_LIMIT` setting skips those limits, so use it only for test runs.
- Avatar uploads accept JPG, PNG, and WEBP files up to 2 MB. Vault uploads accept PDF, DOCX, XLSX, and TXT files up to 5 MB, with file type and content checks.
- Uploaded avatars and vault files are stored on the server’s local disk.
- Keep `.env` credentials and secrets local. The repository provides `.env.example` for variable names.

## ⚠️ Known limitations

- The UserMenu’s Profile link points to `/profile`, which is not an app route. The catch-all route redirects to `/`.
- Homework reorder calls `/homework/:id/position`, but the backend has no matching route.
- The E2E progress notes report that renaming an empty custom vault workspace is not persisted.
- The E2E suite does not yet cover some interactions, including avatar upload, richer analytics and timetable actions, and PDF, DOCX, and XLSX previews. These are test gaps; they do not by themselves prove those features are absent.

## 🗺️ Roadmap / ideas

Possible next steps based on the current issue notes and E2E test gaps:

- Fix the Profile link and homework reorder route mismatch.
- Fix renaming an empty custom vault workspace.
- Expand E2E coverage for avatar upload, analytics interactions, timetable editing, and document previews.

## 👤 Author

Built by [Artisolo-04](https://github.com/Artisolo-04).
