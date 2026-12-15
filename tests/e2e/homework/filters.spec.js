const { test, expect } = require('@playwright/test');
const { isoDay } = require('../helpers/api');
const { hwTitle, rows, rowOf, openHomework } = require('../helpers/homework-ui');

async function seed(page, request) {
  const t = { overdue: hwTitle('Essay'), soon: hwTitle('Lab'), later: hwTitle('Quiz') };
  await openHomework(page, request, {
    homework: [
      { title: t.overdue, dueDate: isoDay(-3), priority: 'low' },
      { title: t.soon, dueDate: isoDay(3), priority: 'high' },
      { title: t.later, dueDate: isoDay(20), priority: 'normal' },
    ],
  });
  await expect(rows(page)).toHaveCount(3);
  return t;
}

const drawer = (page) => page.getByRole('dialog', { name: 'Homework filters' });
const openDrawer = (page) => page.getByRole('button', { name: 'Filters', exact: true }).click();

test.describe('homework filters and sort', () => {
  test('search narrows the list, shows No results, and clears', async ({ page, request }) => {
    const t = await seed(page, request);
    const search = page.getByPlaceholder('Search homework...');
    await search.fill('Essay');
    await expect(rows(page)).toHaveCount(1);
    await expect(rowOf(page, t.overdue)).toBeVisible();
    await search.fill('zzzz-nothing');
    await expect(page.getByText('No results')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test('the due filter Overdue shows only overdue homework', async ({ page, request }) => {
    const t = await seed(page, request);
    await page.getByRole('button', { name: /^All dates/ }).click();
    await page.getByRole('option', { name: /^Overdue/ }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rowOf(page, t.overdue)).toBeVisible();
  });

  test('the priority chip filters, and Reset brings everything back', async ({ page, request }) => {
    const t = await seed(page, request);
    await openDrawer(page);
    await drawer(page).getByRole('button', { name: 'High', exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rowOf(page, t.soon)).toBeVisible();
    await drawer(page).getByRole('button', { name: 'Reset' }).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test('a subject chip shows only that subject', async ({ page, request }) => {
    const subject = `Geo-${Date.now()}`;
    const withSubject = hwTitle('Map');
    const without = hwTitle('Other');
    await openHomework(page, request, {
      subjects: [{ name: subject }],
      homework: [{ title: withSubject, subjectIndex: 0 }, { title: without }],
    });
    await expect(rows(page)).toHaveCount(2);
    await openDrawer(page);
    await drawer(page).getByRole('button', { name: subject, exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rowOf(page, withSubject)).toBeVisible();
  });

  test('sorting by priority puts high first', async ({ page, request }) => {
    const t = await seed(page, request);
    await expect(rows(page).nth(0)).toContainText(t.overdue);
    await page.getByRole('button', { name: /^Sort:/ }).click();
    await page.getByRole('option', { name: /^Priority/ }).click();
    await expect(rows(page).nth(0)).toContainText(t.soon);
    await expect(rows(page).nth(2)).toContainText(t.overdue);
  });
});
