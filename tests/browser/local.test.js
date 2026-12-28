import { expect, test } from '@playwright/test';

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('focused-writing')));
const START = new Date('2026-03-10T09:00:00-05:00');

async function open(page, data) {
  await page.clock.install({ time: START });
  if (data) {
    await page.addInitScript((value) => {
      if (!localStorage.getItem('focused-writing')) localStorage.setItem('focused-writing', JSON.stringify(value));
    }, data);
  }
  await page.goto('/');
  await expect(page.locator('#body')).toBeEnabled();
  // From here time moves only when a test moves it.
  await page.clock.pauseAt(new Date(START.getTime() + 60_000));
}
async function leave(page) {
  await page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
  });
}
async function comeBack(page) {
  await page.evaluate(() => {
    delete document.hasFocus;
    window.dispatchEvent(new Event('focus'));
  });
}

test('tracks words and time, and stops when the writer leaves', async ({ page }) => {
  await open(page);
  await page.locator('#goal-minutes').fill('1');
  await page.locator('#goal-words').fill('4');
  await page.getByRole('button', { name: 'Set goal' }).click();
  await page.locator('#body').pressSequentially('one two three');
  await page.clock.runFor(30_000);
  await expect(page.locator('#word-gauge strong')).toHaveText('3');
  await expect(page.locator('#time-gauge strong')).toHaveText('0:30');

  await leave(page);
  await page.clock.runFor(60_000);
  await expect(page.locator('#clock-state')).toContainText('You left the page');
  await expect(page.locator('#time-gauge strong')).toHaveText('0:30');

  await comeBack(page);
  await page.locator('#body').pressSequentially(' four');
  await page.clock.runFor(31_000);
  await expect(page.locator('#time-gauge strong')).toHaveText('1:01');
  await expect(page.locator('#clock-state')).toContainText('Today’s goal met. Unbroken for 0:31');

  const { days } = await saved(page);
  expect(days['2026-03-10']).toMatchObject({ words: 4, goalMinutes: 1, goalWords: 4 });

  await page.reload();
  await expect(page.locator('#body')).toHaveValue('one two three four');
  await expect(page.locator('#word-gauge strong')).toHaveText('4');
  await expect(page.locator('#goal-form')).toBeHidden();
});

test('typing accepts the goal in the form, and a new day asks again', async ({ page }) => {
  await open(page);
  await page.locator('#goal-minutes').fill('45');
  await page.locator('#body').pressSequentially('hello');
  await expect(page.locator('#goal-form')).toBeHidden();
  await expect(page.locator('#time-gauge')).toContainText('of 45 min');
  await page.clock.runFor(20_000);
  await page.clock.setSystemTime(new Date('2026-03-11T00:00:30-05:00'));
  await page.clock.runFor(2000);
  await expect(page.locator('#goal-form')).toBeVisible();
  await expect(page.locator('#goal-minutes')).toHaveValue('45');
  await expect(page.locator('#word-gauge strong')).toHaveText('0');
  expect((await saved(page)).days['2026-03-10'].words).toBe(1);
});

test('documents can be added, switched, trashed and restored', async ({ page }) => {
  await open(page);
  await page.locator('#title').fill('First');
  await page.locator('#body').pressSequentially('alpha');
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'New document' }).click();
  await page.locator('#title').fill('Second');
  await page.locator('#body').pressSequentially('beta');
  await page.clock.runFor(3000);
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: /^First/ }).click();
  await expect(page.locator('#body')).toHaveValue('alpha');
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'Delete First' }).click();
  await expect(page.locator('#body')).toHaveValue('beta');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: /^First/ }).click();
  await expect(page.locator('#body')).toHaveValue('alpha');
});

function history() {
  const days = {};
  for (let back = 1; back <= 120; back += 1) {
    if (back % 9 === 5) continue;
    const date = new Date(START.getTime() - back * 86_400_000).toISOString().slice(0, 10);
    const goalMinutes = back > 12 ? 25 : 30;
    days[date] = {
      seconds: Math.round((18 + ((back * 7) % 23)) * 60),
      words: 280 + ((back * 131) % 520),
      longestStretch: 600 + ((back * 97) % 900),
      goalMinutes,
      goalWords: 400,
    };
  }
  return { days, settings: { goalMinutes: 30, goalWords: 400 } };
}

test('shows progress over time', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page, history());
  await page.locator('#title').fill('Morning pages');
  await page.locator('#body').fill('The harbor was still dark when the first boats went out, and nobody on the quay said much.\n\nShe had meant to write about the summer. '.repeat(3));
  await page.locator('#body').press('End');
  await page.locator('#body').pressSequentially(' It came out as winter instead.');
  await page.clock.runFor(100_000);
  await page.mouse.move(5, 300);
  await page.screenshot({ path: info.outputPath('write.png') });
  await page.getByRole('button', { name: 'Progress' }).click();
  await expect(page.locator('#time-chart .bar-mark')).toHaveCount(27);
  await page.locator('#time-chart .hit').nth(20).hover();
  await expect(page.locator('#tooltip')).toContainText('of 30 min');
  await page.screenshot({ path: info.outputPath('progress.png') });
  await page.locator('#range').selectOption('year');
  await expect(page.locator('#time-chart .hit')).toHaveCount(12);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.clock.runFor(1000);
  await page.screenshot({ path: info.outputPath('progress-phone.png') });
  await page.getByRole('button', { name: 'Write' , exact: true }).click();
  await page.screenshot({ path: info.outputPath('write-phone.png') });
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: info.outputPath('documents.png') });
  expect(errors).toEqual([]);
});
