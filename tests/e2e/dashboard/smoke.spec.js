const { test, expect } = require('@playwright/test');
const { createUser, useSession } = require('../helpers/api');

test.describe('dashboard and analytics smoke', () => {
  test('dashboard loads the student card for a fresh user', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);

    await page.goto('/');
    await expect(page.getByText('Student ID', { exact: true })).toBeVisible();
    await expect(page.getByText('Test Student', { exact: true })).toBeVisible();
  });

  test('analytics loads the overview and summary tiles for a fresh user', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);

    await page.goto('/analytics');
    await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
    await expect(page.getByText('Completed', { exact: true })).toBeVisible();
    await expect(page.getByText('Overdue', { exact: true })).toBeVisible();
    await expect(page.getByText('Due in 7 days', { exact: true })).toBeVisible();
    await expect(page.getByText('Class time', { exact: true })).toBeVisible();
  });
});
