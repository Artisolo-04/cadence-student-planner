const { test, expect } = require('@playwright/test');
const { createUser, useSession } = require('../helpers/api');

test.describe('user menu', () => {
  test('Profile item opens the settings page', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);
    await page.goto('/');
    await page.getByTestId('user-menu-button').click();
    await page.getByRole('menuitem', { name: 'Profile', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
  });
});
