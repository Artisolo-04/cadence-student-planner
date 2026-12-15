const { test, expect } = require('@playwright/test');
const {
  API,
  createUser,
  createSubject,
  createWorkspace,
  useSession,
} = require('../helpers/api');

test.describe('timetable drag and drop', () => {
  test('drags a subject from the drawer into an empty cell', async ({ page, request }) => {
    const user = await createUser(request, { withProfile: true });
    const subject = await createSubject(request, user.token, {
      name: 'E2E Drag Physics',
    });
    const timetable = await createWorkspace(request, user.token, 'E2E Drag Plan');
    const headers = { Authorization: `Bearer ${user.token}` };

    const days = await request.put(`${API}/timetables/${timetable.id}/days`, {
      headers,
      data: { days: [1] },
    });
    if (!days.ok()) throw new Error(`create timetable days failed: ${days.status()} ${await days.text()}`);

    const slot = await request.post(`${API}/timetables/${timetable.id}/slots`, {
      headers,
      data: { label: 'S1', startTime: '08:30', endTime: '09:30' },
    });
    if (!slot.ok()) throw new Error(`create timetable slot failed: ${slot.status()} ${await slot.text()}`);

    await useSession(page, user.token);
    await page.goto('/timetable');
    await page.getByRole('button', { name: 'Open E2E Drag Plan', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit timetable setup' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const subjectChip = page.getByRole('button', { name: subject.name, exact: true });
    const emptyCell = page.locator('[data-cell-key]').first().locator(':scope > div');
    await expect(subjectChip).toBeVisible();
    const dragHandle = subjectChip.locator('svg');
    await expect(dragHandle).toBeVisible();
    await dragHandle.dragTo(emptyCell, { steps: 12 });
    await expect(
      page.locator(`[data-entry-card][data-subject-id="${subject.id}"]`)
    ).toBeVisible();
  });
});
