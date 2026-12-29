import { expect, test } from '@playwright/test';
import { wordText } from './word.js';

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
  await page.getByRole('button', { name: 'Options for First' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#body')).toHaveValue('beta');
  await page.getByRole('button', { name: 'Undo' }).click();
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

test('projects hold documents in order and export as one file', async ({ page }, info) => {
  await open(page);
  const openDrawer = () => page.getByRole('button', { name: 'Documents' }).click();
  await page.locator('#title').fill('Loose note');
  await page.locator('#body').pressSequentially('unrelated');
  await page.clock.runFor(3000);

  await openDrawer();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Name').fill('Thesis');
  await page.getByRole('button', { name: 'Save' }).click();
  for (const [title, text] of [['Methods', 'We measured.\n\nTwice & <carefully>.'], ['Introduction', 'It begins.']]) {
    if (!(await page.locator('#documents').isVisible())) await openDrawer();
    await page.getByRole('button', { name: 'Add document to Thesis' }).click();
    await expect(page.locator('#project-name')).toContainText('Thesis: ');
    await page.locator('#title').fill(title);
    await page.locator('#body').fill(text);
    await page.clock.runFor(3000);
  }

  await openDrawer();
  const titles = page.locator('.project .open span');
  await expect(titles).toHaveText(['Methods', 'Introduction']);
  await page.getByRole('button', { name: 'Options for Introduction' }).click();
  await page.getByRole('button', { name: 'Move up' }).click();
  await expect(titles).toHaveText(['Introduction', 'Methods']);
  await page.screenshot({ path: info.outputPath('projects.png') });

  // Words typed a moment ago, not saved yet, still reach the file.
  await page.locator('#body').fill('It begins again.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Thesis to Word' }).click();
  expect((await download).suggestedFilename()).toBe('Thesis.docx');
  await (await download).saveAs(info.outputPath('Thesis.docx'));
  expect(await wordText(await download)).toEqual([
    'Thesis', 'Introduction', 'It begins again.', 'Methods', 'We measured.', '', 'Twice &amp; &lt;carefully&gt;.',
  ]);

  // Time and words count under the project they were written in.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.locator('#body').pressSequentially(' two more');
  await page.clock.runFor(70_000);
  await expect(page.locator('#project-name')).toContainText('Thesis: 1 min, 9 words today');
  await openDrawer();
  await page.getByRole('button', { name: /^Loose note/ }).click();
  await expect(page.locator('#project-name')).toHaveText('');
  await page.locator('#body').press('End');
  await page.locator('#body').pressSequentially(' x');
  await page.getByRole('button', { name: 'Progress' }).click();
  const row = (name) => page.locator('#project-table tr', { hasText: name });
  await expect(row('Thesis')).toHaveText(/^Thesis1 min9$/);
  await expect(row('Not in a project')).toHaveText(/2$/);
  await page.screenshot({ path: info.outputPath('by-project.png'), fullPage: true });
  await page.locator('#by-project').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('by-project-table.png') });
  await page.locator('#project-filter').selectOption({ label: 'Thesis' });
  await expect(page.locator('#tiles')).toContainText('Words typed9');
  await expect(page.locator('#by-project')).toBeHidden();
  await page.screenshot({ path: info.outputPath('one-project.png') });
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await openDrawer();

  // Moving a document in, then deleting the project, keeps every document.
  await page.getByRole('button', { name: 'Options for Loose note' }).click();
  await page.getByLabel('Project for Loose note').selectOption({ label: 'Thesis' });
  await expect(titles).toHaveText(['Introduction', 'Methods', 'Loose note']);
  await page.getByRole('button', { name: 'Delete project Thesis' }).click();
  await page.getByRole('button', { name: 'Delete project, keep documents?' }).click();
  await expect(page.locator('.project')).toHaveCount(0);
  await expect(page.locator('#document-list li')).toHaveCount(3);
});

test('writing done before a document joined a project counts there', async ({ page }, info) => {
  const createdAt = START.getTime();
  await open(page, {
    days: { '2026-03-10': { seconds: 2097, words: 1142, longestStretch: 900, goalMinutes: 30, goalWords: 500 } },
    projects: { n: { name: 'Novel', createdAt } },
    documents: { d: { title: 'Chapter', words: 1142, createdAt, updatedAt: createdAt, trashed: false } },
    texts: { d: { body: 'Text', rev: 'r' } },
  });
  await page.locator('#body').press('End');
  await page.locator('#body').pressSequentially(' and more');
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'Options for Chapter' }).click();
  await page.getByLabel('Project for Chapter').selectOption({ label: 'Novel' });
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#project-name')).toHaveText('Novel: 1 min, 2 words today');

  // Older progress names no document, so the writer places it.
  await page.getByRole('button', { name: 'Progress' }).click();
  await expect(page.locator('#untracked')).toContainText('Tue, Mar 10, 2026: 34 min, 1,142 words');
  await page.locator('#untracked').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('untracked.png') });
  await page.locator('#untracked select').selectOption({ label: 'Novel' });
  await expect(page.locator('#untracked')).toBeHidden();
  const row = page.locator('#project-table tr', { hasText: 'Novel' });
  await expect(row).toHaveText(/^Novel35 min1,144$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row).toHaveText(/^Novel1 min2$/);
  await expect(page.locator('#untracked')).toBeVisible();
});

test('finishing a session stops the clock and sums it up', async ({ page }, info) => {
  await open(page);
  const finish = page.getByRole('button', { name: 'Finish session' });
  await expect(finish).toBeDisabled();
  await page.locator('#body').pressSequentially('one two three');
  await page.clock.runFor(65_000);
  await page.reload();
  await expect(page.locator('#body')).toBeEnabled();
  await page.locator('#body').press('End');
  await page.locator('#body').pressSequentially(' four');
  await page.clock.runFor(10_000);

  await finish.click();
  const dialog = page.locator('#session-dialog');
  await expect(dialog).toContainText(/Time writing1:15\s+Words typed4/);
  await expect(dialog).toContainText('Today so far: 1 min and 4 words.');
  await page.screenshot({ path: info.outputPath('session.png') });
  await page.clock.runFor(60_000);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#time-gauge strong')).toHaveText('1:15');
  await expect(page.locator('#clock-state')).toContainText('Clock starts when you type');
  await expect(finish).toBeDisabled();
  expect((await saved(page)).days['2026-03-10']).toMatchObject({ seconds: 75, words: 4 });

  await page.locator('#body').press('End');
  await page.locator('#body').pressSequentially(' five');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.mouse.move(100, 300);
  await page.clock.runFor(1000);
  await page.screenshot({ path: info.outputPath('phone.png') });
  await finish.click();
  await expect(dialog).toContainText('Words typed1');
  await dialog.getByRole('button', { name: 'See progress' }).click();
  await expect(page.locator('#tiles')).toContainText('Words typed5');
});
