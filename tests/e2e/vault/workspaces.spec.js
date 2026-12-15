const { test, expect } = require('@playwright/test');
const { API, createUser, useSession } = require('../helpers/api');

async function openVault(page, request) {
  const user = await createUser(request, { withProfile: true });
  await useSession(page, user.token);
  await page.goto('/vault');
  await expect(page.getByRole('heading', { name: 'Vault Workspace' })).toBeVisible();
  await page.getByRole('tab', { name: 'Custom Workspaces', exact: true }).click();
  return user;
}

test.describe('vault custom workspaces', () => {
  test('creates and opens an empty custom workspace', async ({ page, request }) => {
    await openVault(page, request);
    const name = `E2E Workspace ${Date.now()}`;

    await page.getByRole('button', { name: 'New workspace', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'New custom workspace' })).toBeVisible();
    await page.getByPlaceholder('Workspace name').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    await expect(page.getByRole('heading', { name, exact: true, level: 3 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add resource', exact: true })).toBeVisible();
  });

  test('rejects a duplicate custom workspace name', async ({ page, request }) => {
    const user = await openVault(page, request);
    const name = `E2E Duplicate ${Date.now()}`;
    const seeded = await request.post(`${API}/vault/items`, {
      headers: { Authorization: `Bearer ${user.token}` },
      data: {
        folderName: name,
        resourceType: 'link',
        title: '.vault_sentinel',
        urlPath: '#',
      },
    });
    expect(seeded.status()).toBe(201);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Vault Workspace' })).toBeVisible();
    await page.getByRole('tab', { name: 'Custom Workspaces', exact: true }).click();
    await page.getByRole('button', { name: 'New workspace', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'New custom workspace' })).toBeVisible();
    await page.getByPlaceholder('Workspace name').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    await expect(page.getByText('A folder with this name already exists.')).toBeVisible();
  });

  test('deletes a custom workspace', async ({ page, request }) => {
    const user = await openVault(page, request);
    const name = `E2E Delete ${Date.now()}`;
    const seeded = await request.post(`${API}/vault/items`, {
      headers: { Authorization: `Bearer ${user.token}` },
      data: {
        folderName: name,
        resourceType: 'link',
        title: '.vault_sentinel',
        urlPath: '#',
      },
    });
    expect(seeded.status()).toBe(201);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Vault Workspace' })).toBeVisible();
    await page.getByRole('tab', { name: 'Custom Workspaces', exact: true }).click();
    const card = page.locator('article[role="button"]').filter({ hasText: name });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Delete this folder?', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete folder', exact: true }).click();
    await expect(card).toHaveCount(0);
  });
});
