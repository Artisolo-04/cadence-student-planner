const { test, expect } = require('@playwright/test');
const { hwTitle, rowOf, openHomework } = require('../helpers/homework-ui');

const statusBtn = (row, label) => row.getByRole('button', { name: label, exact: true });

test.describe('homework status', () => {
  test('the checkbox marks homework done and back to to-do, and it persists', async ({ page, request }) => {
    const title = hwTitle();
    await openHomework(page, request, { homework: [{ title }] });
    const row = rowOf(page, title);
    await row.getByRole('checkbox', { name: 'Mark as done' }).click({ force: true });
    await expect(row.getByRole('checkbox', { name: 'Mark as not done' })).toBeChecked();
    await expect(statusBtn(row, 'Done')).toBeVisible();
    await page.reload();
    await expect(rowOf(page, title).getByRole('checkbox', { name: 'Mark as not done' })).toBeChecked();
    await rowOf(page, title).getByRole('checkbox', { name: 'Mark as not done' }).click({ force: true });
    await expect(statusBtn(rowOf(page, title), 'To do')).toBeVisible();
  });

  test('the row status dropdown changes the status and it persists', async ({ page, request }) => {
    const title = hwTitle();
    await openHomework(page, request, { homework: [{ title }] });
    await statusBtn(rowOf(page, title), 'To do').click();
    await page.getByRole('option', { name: 'In progress', exact: true }).click();
    await expect(statusBtn(rowOf(page, title), 'In progress')).toBeVisible();
    await page.reload();
    await expect(statusBtn(rowOf(page, title), 'In progress')).toBeVisible();
  });
});
