const { test, expect } = require('@playwright/test');
const { API, createUser, useSession } = require('../helpers/api');

const SENTINEL = '.vault_sentinel';

async function seedFolder(request, token, folderName, titles) {
  for (const title of titles) {
    const res = await request.post(`${API}/vault/items`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        folderName,
        resourceType: 'link',
        title,
        urlPath: title === SENTINEL ? '#' : 'https://example.com',
      },
    });
    expect(res.status()).toBe(201);
  }
}

async function openCustomTab(page) {
  await expect(page.getByRole('heading', { name: 'Vault Workspace' })).toBeVisible();
  await page.getByRole('tab', { name: 'Custom Workspaces', exact: true }).click();
}

async function listFolders(request, token) {
  const res = await request.get(`${API}/vault`, { headers: { Authorization: `Bearer ${token}` } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  return Object.fromEntries(
    body.byFolder.map((g) => [g.folderName, g.items.map((i) => i.title).sort()])
  );
}

async function renameInUi(page, oldName, newName) {
  const card = page.locator('article[role="button"]').filter({ hasText: oldName });
  await expect(card).toBeVisible();
  await card.click();
  const heading = page.getByRole('heading', { name: oldName, exact: true, level: 3 });
  await expect(heading).toBeVisible();
  await heading.click();
  const input = page.getByLabel('Rename workspace');
  await input.fill(newName);
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/vault/folders/')
  );
  await input.press('Enter');
  expect((await saved).status()).toBe(200);
}

test.describe('vault workspace rename', () => {
  test('renames an empty custom workspace, keeps it after reload, and can delete it', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);
    const stamp = Date.now();
    const oldName = `E2E Rename Old ${stamp}`;
    const newName = `E2E Rename New ${stamp}`;
    await seedFolder(request, user.token, oldName, [SENTINEL]);

    await page.goto('/vault');
    await openCustomTab(page);
    await renameInUi(page, oldName, newName);
    expect(await listFolders(request, user.token)).toEqual({ [newName]: [SENTINEL] });

    await page.reload();
    await openCustomTab(page);
    const renamed = page.locator('article[role="button"]').filter({ hasText: newName });
    await expect(renamed).toBeVisible();
    await expect(page.locator('article[role="button"]').filter({ hasText: oldName })).toHaveCount(0);

    await renamed.getByRole('button', { name: `Delete ${newName}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Delete this folder?', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete folder', exact: true }).click();
    await expect(renamed).toHaveCount(0);
    expect(await listFolders(request, user.token)).toEqual({});
  });

  test('renaming a workspace that has a resource moves the resource too', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);
    const stamp = Date.now();
    const oldName = `E2E Rename Items Old ${stamp}`;
    const newName = `E2E Rename Items New ${stamp}`;
    await seedFolder(request, user.token, oldName, [SENTINEL, 'Resource A']);

    await page.goto('/vault');
    await openCustomTab(page);
    await renameInUi(page, oldName, newName);
    expect(await listFolders(request, user.token)).toEqual({
      [newName]: [SENTINEL, 'Resource A'].sort(),
    });

    await page.reload();
    await openCustomTab(page);
    await expect(page.locator('article[role="button"]').filter({ hasText: newName })).toBeVisible();
  });
});
