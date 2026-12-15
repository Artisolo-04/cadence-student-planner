const { test, expect } = require('@playwright/test');
const {
  createUser, createWorkspace, setMyGroup, listWorkspaces, useSession, setLastWorkspace,
} = require('../helpers/api');

let n = 0;
const wsName = (p) => `${p}-${Date.now()}-${n++}`;
const wsTrigger = (page) => page.getByLabel('Workspace', { exact: true });
const groupTrigger = (page) => page.getByLabel('Group', { exact: true });
const wsOption = (page, name) =>
  page.getByRole('option', { name: new RegExp(`^${name}( · Active)?$`) });

async function setup(request, page, active = 'a') {
  const user = await createUser(request, { withProfile: true });
  const a = await createWorkspace(request, user.token, wsName('WS-A'));
  const b = await createWorkspace(request, user.token, wsName('WS-B'));
  await useSession(page, user.token);
  await setLastWorkspace(page, active === 'a' ? a.id : b.id);
  return { user, a, b };
}
async function pickWorkspace(page, ws) {
  await wsTrigger(page).click();
  await wsOption(page, ws.name).click();
}
async function pickGroup(page, label) {
  await groupTrigger(page).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

test.describe('settings: group', () => {
  test('marks the active workspace', async ({ page, request }) => {
    const { b } = await setup(request, page, 'b');
    await page.goto('/settings');
    await expect(wsTrigger(page)).toContainText(b.name);
    await expect(wsTrigger(page)).toContainText('Active');
    await expect(page.getByText('Currently active workspace')).toBeVisible();
  });

  test('changes the group and saves it', async ({ page, request }) => {
    const { user, a, b } = await setup(request, page);
    await page.goto('/settings');
    await expect(wsTrigger(page)).toContainText(a.name);
    await expect(groupTrigger(page)).toContainText('No group (see everything)');
    await pickGroup(page, 'Group 1');
    await expect(page.getByText('Group updated')).toBeVisible();
    await expect(groupTrigger(page)).toContainText('Group 1');

    const list = await listWorkspaces(request, user.token);
    expect(list.find((w) => w.id === a.id).my_group).toBe('g1');
    expect(list.find((w) => w.id === b.id).my_group ?? null).toBeNull();
  });

  test('group is remembered per workspace', async ({ page, request }) => {
    const { user, a, b } = await setup(request, page);
    await setMyGroup(request, user.token, a.id, 'g1');
    await page.goto('/settings');
    await expect(groupTrigger(page)).toContainText('Group 1');
    await pickWorkspace(page, b);
    await expect(groupTrigger(page)).toContainText('No group (see everything)');
    await pickWorkspace(page, a);
    await expect(groupTrigger(page)).toContainText('Group 1');
  });

  test('resets the group to "No group"', async ({ page, request }) => {
    const { user, a } = await setup(request, page);
    await setMyGroup(request, user.token, a.id, 'g2');
    await page.goto('/settings');
    await expect(groupTrigger(page)).toContainText('Group 2');
    await pickGroup(page, 'No group (see everything)');
    await expect(page.getByText('Group updated')).toBeVisible();
    const list = await listWorkspaces(request, user.token);
    expect(list.find((w) => w.id === a.id).my_group ?? null).toBeNull();
  });
});

test.describe('sidebar workspace switcher', () => {
  test('switches the active workspace and remembers it', async ({ page, request }) => {
    const { a, b } = await setup(request, page);
    await page.goto('/subjects');
    const aside = page.locator('aside');
    await aside.getByRole('button', { name: a.name }).click();
    await wsOption(page, b.name).click();
    await expect(aside.getByRole('button', { name: b.name })).toBeVisible();
    const saved = await page.evaluate(() => localStorage.getItem('cadence_last_workspace'));
    expect(saved).toBe(String(b.id));
  });
});

test.describe('settings: theme', () => {
  test.use({ colorScheme: 'light' });

  test('toggles dark mode and remembers it after reload', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);
    await page.goto('/settings');
    const toggle = () => page.getByRole('main').getByRole('button', { name: 'Toggle theme' });
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/dark/);
    await toggle().click();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('cadence-theme'))).toBe('dark');
    await page.reload();
    await expect(html).toHaveClass(/dark/);
    await toggle().click();
    await expect(html).not.toHaveClass(/dark/);
  });
});
