const { test, expect } = require('@playwright/test');
const { createUser, createSubject, useSession } = require('../helpers/api');

let n = 0;
const subjName = (p = 'Math') => `${p}-${Date.now()}-${n++}`;
const card = (page, name) => page.locator('article').filter({ hasText: name });
const dialog = (page) => page.getByRole('dialog');

async function openSubjects(page, request, subjects = []) {
  const user = await createUser(request, { withProfile: true });
  for (const s of subjects) await createSubject(request, user.token, s);
  await useSession(page, user.token);
  await page.goto('/subjects');
  return user;
}

test.describe('subjects', () => {
  test('new user sees the empty state', async ({ page, request }) => {
    await openSubjects(page, request);
    await expect(page.getByText('No subjects yet')).toBeVisible();
  });

  test('creates the first subject from the empty state', async ({ page, request }) => {
    await openSubjects(page, request);
    const name = subjName();
    await page.getByRole('button', { name: 'Add subject', exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'New subject' })).toBeVisible();
    await dialog(page).getByLabel('Subject name').fill(name);
    await dialog(page).getByLabel('Teacher (optional)').fill('Mr. Smith');
    await dialog(page).getByRole('button', { name: 'Add subject', exact: true }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(card(page, name)).toBeVisible();
    await expect(card(page, name)).toContainText('Mr. Smith');
  });

  test('adds another subject with the New subject button and keeps it after reload', async ({ page, request }) => {
    await openSubjects(page, request, [{ name: subjName('First') }]);
    const name = subjName('Second');
    await page.getByRole('button', { name: 'New subject' }).click();
    await dialog(page).getByLabel('Subject name').fill(name);
    await dialog(page).getByRole('button', { name: 'Add subject', exact: true }).click();
    await expect(card(page, name)).toBeVisible();
    await page.reload();
    await expect(card(page, name)).toBeVisible();
  });

  test('requires a subject name', async ({ page, request }) => {
    await openSubjects(page, request, [{ name: subjName() }]);
    await page.getByRole('button', { name: 'New subject' }).click();
    await dialog(page).getByRole('button', { name: 'Add subject', exact: true }).click();
    await expect(dialog(page).getByText('Subject name is required.')).toBeVisible();
    await expect(page.locator('article')).toHaveCount(1);
  });

  test('cancel closes the form without creating anything', async ({ page, request }) => {
    await openSubjects(page, request, [{ name: subjName() }]);
    const name = subjName('Cancelled');
    await page.getByRole('button', { name: 'New subject' }).click();
    await dialog(page).getByLabel('Subject name').fill(name);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(card(page, name)).toHaveCount(0);
  });

  test('edits a subject', async ({ page, request }) => {
    const oldName = subjName('Old');
    const newName = subjName('New');
    await openSubjects(page, request, [{ name: oldName, teacher: 'Mr. Smith' }]);
    await page.getByRole('button', { name: `Edit ${oldName}`, exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Edit subject' })).toBeVisible();
    await expect(dialog(page).getByLabel('Subject name')).toHaveValue(oldName);
    await expect(dialog(page).getByLabel('Teacher (optional)')).toHaveValue('Mr. Smith');
    await dialog(page).getByLabel('Subject name').fill(newName);
    await dialog(page).getByLabel('Teacher (optional)').fill('Ms. Jones');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(card(page, newName)).toContainText('Ms. Jones');
    await expect(card(page, oldName)).toHaveCount(0);
  });

  test('deletes a subject after confirming', async ({ page, request }) => {
    const name = subjName();
    await openSubjects(page, request, [{ name }]);
    await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Delete subject?' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Delete subject', exact: true }).click();
    await expect(card(page, name)).toHaveCount(0);
    await expect(page.getByText('No subjects yet')).toBeVisible();
  });

  test('keeping a subject closes the delete dialog and changes nothing', async ({ page, request }) => {
    const name = subjName();
    await openSubjects(page, request, [{ name }]);
    await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Keep subject' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(card(page, name)).toBeVisible();
  });
});
