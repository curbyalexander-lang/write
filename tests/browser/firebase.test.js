// Runs against the Firebase emulators: npm run test:firebase
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { expect, test } from '@playwright/test';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { wordText } from './word.js';

async function signIn(page) {
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.locator('#body')).toBeEnabled();
}

test('signs in, saves to Firestore, and loads it all back', async ({ page }) => {
  await page.goto('/');
  await signIn(page);
  await page.locator('#goal-minutes').fill('20');
  await page.locator('#goal-words').fill('3');
  await page.getByRole('button', { name: 'Set goal' }).click();
  await page.locator('#title').fill('Cloud');
  await page.locator('#body').pressSequentially('kept in the cloud', { delay: 80 });
  await expect(page.locator('#save-state')).toHaveText('Saved');
  await page.waitForTimeout(1500);

  // Signing out clears this browser, so what comes back is from the server.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#welcome')).toBeVisible();
  await signIn(page);
  await expect(page.locator('#body')).toHaveValue('kept in the cloud');
  await expect(page.locator('#title')).toHaveValue('Cloud');
  await expect(page.locator('#word-gauge strong')).toHaveText('4');
  await expect(page.locator('#time-gauge strong')).not.toHaveText('0:00');
  await expect(page.locator('#goal-form')).toBeHidden();
});

test('keeps projects in Firestore and exports them', async ({ page }) => {
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#body')).toHaveValue('kept in the cloud');
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Name').fill('Journal');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Add document to Journal' }).click();
  await page.locator('#title').fill('Monday');
  await page.locator('#body').pressSequentially('Rain.');
  await page.waitForTimeout(1500);
  await expect(page.locator('#save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Documents' }).click();
  await page.getByRole('button', { name: 'Options for Cloud' }).click();
  await page.getByLabel('Project for Cloud').selectOption({ label: 'Journal' });
  await expect(page.locator('.project .open span')).toHaveText(['Monday', 'Cloud']);
  await page.waitForTimeout(1500);

  await page.reload();
  await expect(page.locator('#body')).toBeEnabled();
  await page.getByRole('button', { name: 'Progress' }).click();
  await expect(page.locator('#project-table tr', { hasText: 'Journal' }).locator('td').nth(2)).toHaveText('1');
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByRole('button', { name: 'Documents' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Journal to Word' }).click();
  expect(await wordText(await download)).toEqual(['Journal', 'Monday', 'Rain.', 'Cloud', 'kept in the cloud']);

  // Leaves the first document open for the next test.
  await page.getByRole('button', { name: 'Options for Monday' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForTimeout(1500);
});

test('keeps both versions when two devices edit the same document', async ({ browser }) => {
  const devices = [];
  for (let index = 0; index < 2; index += 1) {
    const page = await (await browser.newContext()).newPage();
    await page.goto('/');
    await signIn(page);
    devices.push(page);
  }
  const [first, second] = devices;
  for (const page of devices) await expect(page.locator('#body')).toHaveValue('kept in the cloud');

  await first.locator('#body').press('Control+End');
  await first.locator('#body').pressSequentially(' today');
  await expect(second.locator('#body')).toHaveValue('kept in the cloud today');

  await second.context().setOffline(true);
  await second.locator('#body').press('Control+End');
  await second.locator('#body').pressSequentially(' and offline');
  await expect(second.locator('#save-state')).toContainText('Offline');
  await second.context().setOffline(false);
  await expect(first.locator('#body')).toHaveValue('kept in the cloud today and offline', { timeout: 15_000 });

  // Both type within the same moment, before either has saved.
  await Promise.all(devices.map((page) => page.locator('#body').press('Control+End')));
  await Promise.all([
    first.locator('#body').pressSequentially(' ONE'),
    second.locator('#body').pressSequentially(' TWO and a longer thought', { delay: 120 }),
  ]);
  await expect(second.locator('#notice')).toContainText('also edited somewhere else');
  await second.getByRole('button', { name: 'Documents' }).click();
  await expect(second.locator('.project li')).toHaveCount(2);
});

test('the rules keep each person to their own writing', async () => {
  const environment = await initializeTestEnvironment({
    projectId: 'demo-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  const google = { firebase: { sign_in_provider: 'google.com' } };
  const mine = environment.authenticatedContext('me', google).firestore();
  const theirs = environment.authenticatedContext('them', google).firestore();
  const password = environment.authenticatedContext('me', { firebase: { sign_in_provider: 'password' } }).firestore();
  const nobody = environment.unauthenticatedContext().firestore();
  await assertSucceeds(setDoc(doc(mine, 'users/me/texts/a'), { body: 'x' }));
  await assertSucceeds(getDoc(doc(mine, 'users/me/texts/a')));
  for (const other of [theirs, password, nobody]) {
    await assertFails(getDoc(doc(other, 'users/me/texts/a')));
    await assertFails(setDoc(doc(other, 'users/me/texts/a'), { body: 'y' }));
  }
  await assertFails(setDoc(doc(mine, 'elsewhere/a'), { body: 'x' }));
  await environment.cleanup();
});
