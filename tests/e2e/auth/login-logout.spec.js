const { test, expect } = require('@playwright/test');
const { createUser, useSession, getToken } = require('../helpers/api');

test.describe('login', () => {
  test('logs in with valid credentials', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await page.goto('/login');
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('user-menu-button')).toBeVisible();
    expect(await getToken(page)).toBeTruthy();
  });

  test('shows an error for a wrong password', async ({ page, request }) => {
    const user = await createUser(request);
    await page.goto('/login');
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('WrongPass123!');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    expect(await getToken(page)).toBeNull();
  });

  test('links to the signup page', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Sign up' }).click();
    await expect(page).toHaveURL(/\/signup$/);
  });
});

test.describe('logout and route guards', () => {
  test('logs out from the user menu', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);
    await page.goto('/');
    await page.getByTestId('user-menu-button').click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await getToken(page)).toBeNull();
  });

  test('redirects to login when logged out', async ({ page }) => {
    for (const route of ['/', '/settings', '/onboarding/profile']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login$/);
    }
  });
});
