const { createUser, createSubject, createHomework, useSession } = require('./api');

let n = 0;
const hwTitle = (p = 'HW') => `${p}-${Date.now()}-${n++}`;
const dialog = (page) => page.getByRole('dialog');
const rows = (page) => page.getByTestId('homework-row');
const rowOf = (page, title) => rows(page).filter({ hasText: title });

// Same format the app uses for due dates (browser locale is en-US in Playwright).
function fmtDue(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
  });
}

// Creates a user, subjects and homework through the API, then opens /homework.
// A homework item may use subjectIndex (index into `subjects`) instead of subjectId.
async function openHomework(page, request, { subjects = [], homework = [] } = {}) {
  const user = await createUser(request, { withProfile: true });
  const subs = [];
  for (const s of subjects) subs.push(await createSubject(request, user.token, s));
  for (const h of homework) {
    const { subjectIndex, ...rest } = h;
    const subjectId = subjectIndex != null ? subs[subjectIndex].id : null;
    await createHomework(request, user.token, { ...rest, subjectId });
  }
  await useSession(page, user.token);
  await page.goto('/homework');
  return { user, subjects: subs };
}

// Opens a Dropdown inside the form dialog and picks an option (options live in a portal).
async function choose(page, label, optionName) {
  await dialog(page).getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: optionName, exact: true }).click();
}

// Desktop inline calendar: every day cell has data-iso. Moves forward if the month is not shown.
async function pickDate(page, iso) {
  const cell = dialog(page).locator(`[data-iso="${iso}"]`);
  for (let i = 0; i < 3 && (await cell.count()) === 0; i++) {
    await dialog(page).getByRole('button', { name: 'Next month' }).click();
  }
  await cell.click();
}

module.exports = { hwTitle, dialog, rows, rowOf, fmtDue, openHomework, choose, pickDate };
