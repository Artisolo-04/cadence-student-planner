const { test, expect } = require('@playwright/test');
const { hwTitle, rows, rowOf, openHomework } = require('../helpers/homework-ui');

const column = (page, key) => page.getByTestId(`board-column-${key}`);
const cardIn = (page, key, title) => column(page, key).locator('article').filter({ hasText: title });

async function seedBoard(page, request) {
  const t = { todo: hwTitle('Todo'), doing: hwTitle('Doing'), done: hwTitle('Finished') };
  await openHomework(page, request, {
    homework: [
      { title: t.todo, status: 'todo' },
      { title: t.doing, status: 'in_progress' },
      { title: t.done, status: 'done' },
    ],
  });
  await page.getByRole('tab', { name: 'Board' }).click();
  return t;
}

test.describe('homework board', () => {
  test('cards appear in the column that matches their status', async ({ page, request }) => {
    const t = await seedBoard(page, request);
    await expect(cardIn(page, 'todo', t.todo)).toBeVisible();
    await expect(cardIn(page, 'in_progress', t.doing)).toBeVisible();
    await expect(cardIn(page, 'done', t.done)).toBeVisible();
    await expect(cardIn(page, 'todo', t.doing)).toHaveCount(0);
  });

  test('changing the status on a card moves it to the other column and persists', async ({ page, request }) => {
    const t = await seedBoard(page, request);
    await cardIn(page, 'todo', t.todo).getByRole('button', { name: 'To do', exact: true }).click();
    await page.getByRole('option', { name: 'Done', exact: true }).click();
    await expect(cardIn(page, 'done', t.todo)).toBeVisible();
    await expect(cardIn(page, 'todo', t.todo)).toHaveCount(0);
    await page.reload();
    await page.getByRole('tab', { name: 'Board' }).click();
    await expect(cardIn(page, 'done', t.todo)).toBeVisible();
  });

  test('switching back to List shows the rows again', async ({ page, request }) => {
    const t = await seedBoard(page, request);
    await page.getByRole('tab', { name: 'List' }).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(rowOf(page, t.doing)).toBeVisible();
  });
});
