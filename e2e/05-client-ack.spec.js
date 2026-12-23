// Script 05 · Stages 7–8 Client approval (PM, per PO) and vendor acknowledgement (Procurement, mandatory)
// Uses PRJ-2606 (client step), PRJ-2608 (acknowledgement overdue) and PRJ-2609 (re-quoted Valves).
//
// How it finds bugs:
//  - a client rejection for PO data is the PM's request to Procurement: a new revision (R01);
//  - the acknowledgement needs the vendor's signed PO; then the PO is binding;
//  - a vendor that refuses cancels the PO and sends its package back to RFQ.
const { test, expect, actAs, dialog, submit, expectRefused, day } = require('./helpers');
const { row, pick, poPdf, LETTER, ok } = require('./po-helpers');

test.describe.configure({ mode: 'serial' });

test('PRJ-2606: the client rejects the Dosing PO for the delivery site: R01 for Procurement', async ({ page }) => {
  const DOS = 'PO-2606-DOS-CDS';
  await actAs(page, 'PM', '#/p/PRJ-2606/pos');
  await expect(row(page, DOS)).toContainText(/overdue/i);
  await pick(page, DOS);
  await page.locator('#cl-answer').click();
  await dialog(page).locator('[name=result]').selectOption('rejected');
  await dialog(page).locator('[name=reason_code]').selectOption('SITE');
  await dialog(page).locator('[name=comment]').fill('Deliver to the new chemical store');
  await ok(page);
  await expect(page.locator('#po-label')).toContainText(DOS + '-R01');
  await expect(row(page, DOS)).toContainText(/draft/i);
});

test('PRJ-2606: client not needed → Procurement signs (signatory required) and sends for acknowledgement → signed PO required → binding', async ({ page }) => {
  const INS = 'PO-2606-INS-PIL';
  await actAs(page, 'PM', '#/p/PRJ-2606/pos');
  await pick(page, INS);
  await page.locator('#cl-skip').click();
  await dialog(page).locator('[name=reason_code]').selectOption('BELOW_THRESHOLD');
  await ok(page);
  await actAs(page, 'PROC', '#/p/PRJ-2606/pos');
  await pick(page, INS);
  await page.locator('#ack-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, 'PRJ-2606', INS, 0));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await submit(page);
  await expectRefused(page, 'signed the PO for us');
  await dialog(page).locator('[name=signed_by]').selectOption('CPO');
  await ok(page);
  await expect(page.locator('#po-record')).toContainText('Signed by us');
  await page.locator('#ack-rec').click();
  await dialog(page).locator('[name=result]').selectOption('acknowledged');
  await submit(page);
  await expectRefused(page, 'acknowledgement');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-01-PRJ-2605-PIL-Accepted.pdf'));
  await ok(page);
  await expect(row(page, INS)).toContainText(/binding/i);
});

test('PRJ-2608: the overdue acknowledgement is recorded with the vendor\'s letter: binding', async ({ page }) => {
  const CBL = 'PO-2608-CBL-CCS';
  await actAs(page, 'PROC', '#/p/PRJ-2608/pos');
  await expect(row(page, CBL)).toContainText(/overdue/i);
  await pick(page, CBL);
  await page.locator('#ack-rec').click();
  await dialog(page).locator('[name=result]').selectOption('acknowledged');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-03-PRJ-2608-CCS-Acknowledged.pdf'));
  await ok(page);
  await expect(row(page, CBL)).toContainText(/binding/i);
});

test('PRJ-2609: the new Valves vendor refuses: PO cancelled, Valves back to RFQ', async ({ page }) => {
  const SLP = 'PO-2609-VLV-SLP';
  await actAs(page, 'PROC', '#/p/PRJ-2609/pos');
  await pick(page, SLP);
  await page.locator('[data-f=type]').selectOption('po');
  await page.locator('#po-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, 'PRJ-2609', SLP, 0));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await ok(page);
  await page.locator('#po-van').click();
  await dialog(page).locator('[name=result]').selectOption('refused');
  await dialog(page).locator('[name=reason_code]').selectOption('CAPACITY');
  await dialog(page).locator('[name=comment]').fill('Foundry booked until Q2');
  await ok(page);
  await expect(row(page, SLP)).toContainText(/cancelled/i);
  await expect(page.locator('.alert, .banner').filter({ hasText: SLP + '-R00 cancelled' })).toBeVisible();
  await page.locator('.tab', { hasText: 'RFQ' }).click();
  await expect(page.locator('#tabbody')).toContainText('Back from ' + SLP + '-R00');
});
