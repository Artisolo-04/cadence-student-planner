const { test, expect } = require('@playwright/test');
const { createUser, useSession } = require('../helpers/api');

test('uploads and previews a text file in a custom workspace', async ({ page, request }) => {
  const user = await createUser(request, { withProfile: true });
  await useSession(page, user.token);
  await page.goto('/vault');
  await expect(page.getByRole('heading', { name: 'Vault Workspace' })).toBeVisible();
  await page.getByRole('tab', { name: 'Custom Workspaces', exact: true }).click();

  const workspace = `E2E Upload ${Date.now()}`;
  const fileName = 'e2e-vault-note.txt';
  const content = 'Playwright vault preview content';

  await page.getByRole('button', { name: 'New workspace', exact: true }).first().click();
  await page.getByPlaceholder('Workspace name').fill(workspace);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: workspace, exact: true, level: 3 })).toBeVisible();

  await page.getByRole('button', { name: 'Add resource', exact: true }).click();
  const addHeading = page.getByRole('heading', {
    name: `Add resource · ${workspace}`,
    exact: true,
  });
  await expect(addHeading).toBeVisible();
  const addDialog = page.getByRole('dialog').filter({ has: addHeading });
  await addDialog.locator('input[type="file"]').setInputFiles({
    name: fileName,
    mimeType: 'text/plain',
    buffer: Buffer.from(content, 'utf8'),
  });
  await expect(addDialog.getByRole('paragraph').filter({ hasText: fileName })).toBeVisible();
  await addDialog.getByRole('button', { name: 'Add resource', exact: true }).click();
  await expect(addDialog).toBeHidden();

  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const preview = page.getByRole('dialog', { name: `Preview of ${fileName}`, exact: true });
  await expect(preview).toBeVisible();
  await expect(preview.locator('pre')).toHaveText(content);
});
