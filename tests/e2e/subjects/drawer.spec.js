const { test, expect } = require('@playwright/test');
const { createUser, createSubject, createWorkspace, useSession } = require('../helpers/api');

let n = 0;
const subjName = () => `Drawer-${Date.now()}-${n++}`;
const card = (page, name) => page.locator('article').filter({ hasText: name });
const drawerTitle = (page, name) => page.getByRole('heading', { name });
const hwSection = (page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Homework', exact: true }) });

async function open(page, request, { workspace = true } = {}) {
  const user = await createUser(request, { withProfile: true });
  if (workspace) await createWorkspace(request, user.token, `WS-${Date.now()}-${n++}`);
  const name = subjName();
  await createSubject(request, user.token, { name, teacher: 'Mr. Smith' });
  await useSession(page, user.token);
  await page.goto('/subjects');
  await card(page, name).click();
  await expect(drawerTitle(page, name)).toBeVisible();
  return { user, name };
}

test.describe('subject detail drawer', () => {
  test('opens from a card and shows the empty states', async ({ page, request }) => {
    await open(page, request);
    await expect(page.getByText('Not scheduled here')).toBeVisible();
    await expect(page.getByText('No homework yet')).toBeVisible();
  });

  test('asks for a workspace when the user has none', async ({ page, request }) => {
    await open(page, request, { workspace: false });
    await expect(page.getByText('No workspace selected')).toBeVisible();
  });

  test('closes with Escape', async ({ page, request }) => {
    const { name } = await open(page, request);
    await page.keyboard.press('Escape');
    await expect(drawerTitle(page, name)).toBeHidden();
    await expect(card(page, name)).toBeVisible();
  });

  test('adds a task from the drawer and keeps it after reload', async ({ page, request }) => {
    const { name } = await open(page, request);
    const input = page.getByPlaceholder('Add a task…');
    const addBtn = page.getByRole('button', { name: 'Add task', exact: true });
    await expect(addBtn).toBeDisabled();

    const title = `Read chapter ${Date.now()}`;
    await input.fill(title);
    await addBtn.click();
    await expect(hwSection(page).getByText(title)).toBeVisible();
    await expect(page.getByText('No homework yet')).toBeHidden();
    await expect(input).toHaveValue('');

    await page.reload();
    await card(page, name).click();
    await expect(hwSection(page).getByText(title)).toBeVisible();
  });
});
