// Script 02 · Stages 2–3 Award and Package: open project → packages → release → Procurement acknowledges
// Uses the sample tender TND-2026-0018 (Ground Storage Tanks GST-2), awarded and waiting for the PM.
//
// How it finds bugs:
//  - who sees what: Procurement and Technical must NOT see the project before the packages are released;
//    BD never sees it after the award;
//  - completeness: release is refused while an item has no package (the refusal names the item);
//  - hand-over: after release Procurement must acknowledge; then one RFQ per package opens.
const { test, expect, actAs, open, dialog, submit, expectRefused, expectDone, action, currentStep } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const TENDER = 'TND-2026-0018';
let id; // PRJ-26xx, set by the first test

test('PM opens the awarded tender as a project (one click)', async ({ page }) => {
  await actAs(page, 'PM', '#/handoffs');
  await page.locator(`[data-open="${TENDER}"]`).click();
  await submit(page);
  await expect(page).toHaveURL(/#\/p\/PRJ-\d{4}/);
  id = page.url().match(/PRJ-\d{4}/)[0];
  await expect(currentStep(page)).toContainText('Packaging');
});

test('nobody else sees it yet: BD, Procurement and Technical are refused', async ({ page }) => {
  for (const role of ['BD', 'PROC', 'TECH']) {
    const r = await page.request.get('/api/projects/' + id, { headers: { 'X-User-Id': role } });
    expect(r.status(), role + ' must not open ' + id).toBe(403);
  }
});

test('release is refused while an item has no package, then accepted', async ({ page }) => {
  await actAs(page, 'PM', '#/p/' + id + '/packages');
  const sels = page.locator('select[data-line]');
  await expect(sels).toHaveCount(3);
  // Take the first item out of its package
  await sels.first().selectOption('');
  await page.locator('#pksave').click();
  await expect(page.locator('#toast')).toContainText('Packages saved');
  await action(page, 'Release packages as RFQ').click();
  await submit(page);
  await expectRefused(page, 'C1'); // the item without a package is named
  await dialog(page).locator('[data-x]').click();

  // Put it in Civil Works, save, release
  await page.locator('select[data-line]').first().selectOption('CIV');
  await page.locator('#pksave').click();
  await expect(page.locator('#toast')).toContainText('Packages saved');
  await action(page, 'Release packages as RFQ').click();
  await submit(page);
  await expectDone(page, '');
  await expect(currentStep(page)).toContainText('Procurement ack');
});

test('Procurement now sees it, acknowledges, and one RFQ per package opens', async ({ page }) => {
  await actAs(page, 'PROC', '#/projects');
  await expect(page.locator('.card.rule')).toContainText(id); // in "Your work"
  await open(page, '#/p/' + id);
  await action(page, 'Acknowledge packages').click();
  await submit(page);
  await expectDone(page, 'Acknowledged');
  await expect(currentStep(page)).toContainText('RFQ & evaluation');
  await open(page, '#/p/' + id + '/rfq');
  // One RFQ per released package: compare with what the server says was released
  const D = await (await page.request.get('/api/projects/' + id, { headers: { 'X-User-Id': 'PROC' } })).json();
  await expect(page.locator('#rfq-pk tr[data-code]')).toHaveCount(D.packages.current.length);
});

test('Technical sees it too; BD still does not', async ({ page }) => {
  expect((await page.request.get('/api/projects/' + id, { headers: { 'X-User-Id': 'TECH' } })).status()).toBe(200);
  expect((await page.request.get('/api/projects/' + id, { headers: { 'X-User-Id': 'BD' } })).status()).toBe(403);
});
