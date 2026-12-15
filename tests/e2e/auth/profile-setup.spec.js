const { test, expect } = require('@playwright/test');
const { API, createUser, useSession } = require('../helpers/api');

test.describe('profile setup', () => {
  test('saves the profile and continues to the dashboard', async ({ page, request }) => {
    const user = await createUser(request);
    await useSession(page, user.token);
    await page.goto('/onboarding/profile');
    await page.getByLabel('Full name').fill('Ada Lovelace');
    await page.getByLabel('Faculty / School').fill('Faculty of Science');
    await page.getByLabel('Class / Year').fill('Year 3');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL('/');

    await page.getByTestId('user-menu-button').click();
    await expect(page.getByRole('menu').getByText('Ada Lovelace')).toBeVisible();

    const res = await request.get(`${API}/profile`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    const { profile } = await res.json();
    expect(profile.full_name).toBe('Ada Lovelace');
  });

  test('does not submit an empty form', async ({ page, request }) => {
    const user = await createUser(request);
    await useSession(page, user.token);
    await page.goto('/onboarding/profile');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/\/onboarding\/profile$/);
  });
});
