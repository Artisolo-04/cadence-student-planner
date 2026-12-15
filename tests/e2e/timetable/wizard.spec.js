const { test, expect } = require('@playwright/test');
const { createUser, listWorkspaces, useSession } = require('../helpers/api');

test.describe('timetable wizard', () => {
  test('validates each setup step and creates a timetable', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    await useSession(page, user.token);

    await page.goto('/timetable');
    await page.getByRole('button', { name: 'Add timetable', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Name your workspace' })).toBeVisible();
    await page.getByLabel('Workspace name').fill('E2E Weekly Plan');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Choose your active days' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByText('Select at least one day', { exact: true })).toBeVisible();

    await page.getByRole('checkbox', { name: 'Monday', exact: true }).check({ force: true });
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Build your time slots' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByText('Add at least one slot before continuing.', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Add slot', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Review your timetable' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'E2E Weekly Plan', exact: true })).toBeVisible();
    await expect(page.getByText('Monday', { exact: true })).toBeVisible();
    await expect(page.getByText('1', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Generate timetable', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit timetable setup' })).toBeVisible();

    const timetables = await listWorkspaces(request, user.token);
    expect(timetables.map((timetable) => timetable.name)).toContain('E2E Weekly Plan');
  });
});
