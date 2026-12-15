const { test, expect } = require('@playwright/test');
const { isoDay } = require('../helpers/api');
const { hwTitle, dialog, rows, rowOf, fmtDue, openHomework, choose, pickDate } = require('../helpers/homework-ui');

const addBtn = (page) => dialog(page).getByRole('button', { name: 'Add homework', exact: true });

test.describe('homework create, edit, delete', () => {
  test('new user sees the empty state', async ({ page, request }) => {
    await openHomework(page, request);
    await expect(page.getByText('No homework yet')).toBeVisible();
  });

  test('creates the first homework from the empty state with all fields', async ({ page, request }) => {
    const subject = `Sci-${Date.now()}`;
    const title = hwTitle('Essay');
    const due = isoDay(2);
    await openHomework(page, request, { subjects: [{ name: subject }] });
    await page.getByRole('button', { name: 'Add homework', exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'New homework' })).toBeVisible();
    await dialog(page).getByLabel('Title', { exact: true }).fill(title);
    await dialog(page).getByLabel('Notes (optional)').fill('Read chapter 4');
    await choose(page, 'Subject', subject);
    await choose(page, 'Priority', 'High priority');
    await pickDate(page, due);
    await addBtn(page).click();
    await expect(dialog(page)).toBeHidden();
    const row = rowOf(page, title);
    await expect(row).toBeVisible();
    await expect(row).toContainText(subject);
    await expect(row).toContainText('Read chapter 4');
    await expect(row).toContainText('High');
    await expect(row).toContainText(fmtDue(due));
    await expect(row.getByRole('button', { name: 'To do', exact: true })).toBeVisible();
  });

  test('adds another homework with the New homework button and keeps it after reload', async ({ page, request }) => {
    await openHomework(page, request, { homework: [{ title: hwTitle('First') }] });
    const title = hwTitle('Second');
    await page.getByRole('button', { name: 'New homework', exact: true }).click();
    await dialog(page).getByLabel('Title', { exact: true }).fill(title);
    await pickDate(page, isoDay(1));
    await addBtn(page).click();
    await expect(rowOf(page, title)).toBeVisible();
    await page.reload();
    await expect(rowOf(page, title)).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
  });

  test('requires a title, then a due date', async ({ page, request }) => {
    await openHomework(page, request, { homework: [{ title: hwTitle() }] });
    await page.getByRole('button', { name: 'New homework', exact: true }).click();
    await addBtn(page).click();
    await expect(dialog(page).getByText('Title is required.')).toBeVisible();
    await dialog(page).getByLabel('Title', { exact: true }).fill(hwTitle('NoDate'));
    await addBtn(page).click();
    await expect(dialog(page).getByText('Due date is required.')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
  });

  test('cancel closes the form without creating anything', async ({ page, request }) => {
    await openHomework(page, request, { homework: [{ title: hwTitle() }] });
    const title = hwTitle('Cancelled');
    await page.getByRole('button', { name: 'New homework', exact: true }).click();
    await dialog(page).getByLabel('Title', { exact: true }).fill(title);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(rowOf(page, title)).toHaveCount(0);
  });

  test('edits a homework (prefilled form, new values saved)', async ({ page, request }) => {
    const subject = `Hist-${Date.now()}`;
    const oldTitle = hwTitle('Original');
    const newTitle = hwTitle('Renamed');
    const oldDue = isoDay(3);
    const newDue = isoDay(5);
    await openHomework(page, request, {
      subjects: [{ name: subject }],
      homework: [{ title: oldTitle, notes: 'Old notes', dueDate: oldDue, subjectIndex: 0 }],
    });
    await page.getByRole('button', { name: `Edit ${oldTitle}`, exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Edit homework' })).toBeVisible();
    await expect(dialog(page).getByLabel('Title', { exact: true })).toHaveValue(oldTitle);
    await expect(dialog(page).getByLabel('Notes (optional)')).toHaveValue('Old notes');
    await expect(dialog(page).getByLabel('Subject', { exact: true })).toHaveText(subject);
    await expect(dialog(page).getByLabel('Priority', { exact: true })).toHaveText('Normal priority');
    await expect(dialog(page).locator(`[data-iso="${oldDue}"]`)).toHaveAttribute('aria-pressed', 'true');
    await dialog(page).getByLabel('Title', { exact: true }).fill(newTitle);
    await choose(page, 'Priority', 'High priority');
    await pickDate(page, newDue);
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog(page)).toBeHidden();
    const row = rowOf(page, newTitle);
    await expect(row).toContainText('High');
    await expect(row).toContainText(fmtDue(newDue));
    await expect(rowOf(page, oldTitle)).toHaveCount(0);
  });

  test('deletes a homework after confirming', async ({ page, request }) => {
    const title = hwTitle();
    await openHomework(page, request, { homework: [{ title }] });
    await page.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Delete homework?' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Delete homework', exact: true }).click();
    await expect(rowOf(page, title)).toHaveCount(0);
    await expect(page.getByText('No homework yet')).toBeVisible();
  });

  test('keeping a homework closes the delete dialog and changes nothing', async ({ page, request }) => {
    const title = hwTitle();
    await openHomework(page, request, { homework: [{ title }] });
    await page.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Keep it' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(rowOf(page, title)).toBeVisible();
  });
});
