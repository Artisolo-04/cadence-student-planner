const { test, expect } = require('@playwright/test');
const { createUser, uniqueEmail, PASSWORD, getToken } = require('../helpers/api');

async function fillSignup(page, email, password, confirm = password) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(confirm);
  await page.getByRole('button', { name: 'Sign up' }).click();
}

test.describe('signup', () => {
  test('creates an account and lands on profile setup', async ({ page }) => {
    await page.goto('/signup');
    await fillSignup(page, uniqueEmail(), PASSWORD);
    await expect(page).toHaveURL(/\/onboarding\/profile$/);
    await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible();
    expect(await getToken(page)).toBeTruthy();
  });

  test('rejects mismatched passwords', async ({ page }) => {
    await page.goto('/signup');
    await fillSignup(page, uniqueEmail(), PASSWORD, 'Different1!');
    await expect(page.getByText('Passwords do not match')).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test('rejects a password shorter than 8 characters', async ({ page }) => {
    await page.goto('/signup');
    await fillSignup(page, uniqueEmail(), 'short');
    await expect(page.getByText('Password must be at least 8 characters')).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test('rejects an email that already exists', async ({ page, request }) => {
    const user = await createUser(request);
    await page.goto('/signup');
    await fillSignup(page, user.email, PASSWORD);
    await expect(page.getByText('An account with this email already exists')).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test('links to the login page', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('link', { name: 'Log in' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
