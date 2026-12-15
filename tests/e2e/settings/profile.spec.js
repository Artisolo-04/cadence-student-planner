const { test, expect } = require('@playwright/test');
const { API, createUser, useSession } = require('../helpers/api');

const field = (page, label) => page.getByLabel(label, { exact: true });

async function openSettings(page, request) {
  const user = await createUser(request, { withProfile: true });
  await useSession(page, user.token);
  await page.goto('/settings');
  await expect(field(page, 'Full name')).toHaveValue('Test Student');
  return user;
}

test.describe('settings: profile', () => {
  test('shows the saved profile in the form', async ({ page, request }) => {
    await openSettings(page, request);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(field(page, 'Faculty')).toHaveValue('Engineering');
    await expect(field(page, 'Class / Year')).toHaveValue('Year 2');
  });

  test('saves changes and keeps them after reload', async ({ page, request }) => {
    const user = await openSettings(page, request);
    await field(page, 'Full name').fill('Grace Hopper');
    await field(page, 'Faculty').fill('Faculty of Science');
    await field(page, 'Class / Year').fill('Year 4');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Profile saved')).toBeVisible();

    await page.reload();
    await expect(field(page, 'Full name')).toHaveValue('Grace Hopper');
    await expect(field(page, 'Faculty')).toHaveValue('Faculty of Science');
    await expect(field(page, 'Class / Year')).toHaveValue('Year 4');

    const res = await request.get(`${API}/profile`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect((await res.json()).profile.full_name).toBe('Grace Hopper');
  });

  test('shows required errors and does not save empty fields', async ({ page, request }) => {
    const user = await openSettings(page, request);
    await field(page, 'Full name').fill('');
    await field(page, 'Faculty').fill('');
    await field(page, 'Class / Year').fill('');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Full name is required')).toBeVisible();
    await expect(page.getByText('Faculty is required')).toBeVisible();
    await expect(page.getByText('Class/year is required')).toBeVisible();

    const res = await request.get(`${API}/profile`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect((await res.json()).profile.full_name).toBe('Test Student');
  });

  test('group card tells a new user to create a timetable first', async ({ page, request }) => {
    await openSettings(page, request);
    await expect(page.getByRole('heading', { name: 'My group' })).toBeVisible();
    await expect(page.getByText(/don't have any timetables yet/)).toBeVisible();
  });
});
