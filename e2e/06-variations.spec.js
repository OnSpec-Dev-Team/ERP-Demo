// Script 06 · Stage 9 Variations: Request for Variation → addendum (after the acknowledgement)
// Uses PRJ-2610 (a request logged, PM to decide) and PRJ-2611 (an addendum waiting for the PM).
//
// How it finds bugs:
//  - only price, quantity, delivery, payment and incoterm can be asked: no item;
//  - the addendum needs the vendor's signed file; the PM approves or returns it;
//  - approved, it is attached as -A01 and the PO value with addenda changes.
const { test, expect, actAs, dialog, submit, expectRefused } = require('./helpers');
const { pick, LETTER, ok } = require('./po-helpers');

test.describe.configure({ mode: 'serial' });

test('PRJ-2610: the PM sends the logged request to Procurement; Procurement drafts the addendum with the signed file', async ({ page }) => {
  const VLV = 'PO-2610-VLV-SLP';
  await actAs(page, 'PM', '#/p/PRJ-2610/pos');
  await pick(page, VLV);
  await page.locator('#rfv-go').click();
  await ok(page);
  await actAs(page, 'PROC', '#/p/PRJ-2610/pos');
  await pick(page, VLV);
  await expect(page.locator('#add-form [name=aincoterm]')).toHaveCount(0); // the request is about delivery only
  await page.locator('[name=adqty]').fill('10');
  await page.locator('[name=adunit]').selectOption('weeks');
  await page.locator('[name=adfrom]').selectOption('po_ack');
  await page.locator('#add-submit').click();
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-06-PRJ-2610-PIL-Request-for-variation.pdf'));
  await ok(page);
  await page.locator('[data-tab=history]').click();
  await expect(page.locator('#tabbody .hist li', { hasText: 'Addendum for RFV' }).locator('a', { hasText: '📎' }).first()).toBeVisible(); // the uploaded file is in History
  await page.locator('[data-tab=pos]').click();
  await pick(page, VLV);
  await expect(page.locator('#po-rfv')).toContainText('Addendum: PM approves');
});

test('PRJ-2610: the PM approves: attached as -A01', async ({ page }) => {
  const VLV = 'PO-2610-VLV-SLP';
  await actAs(page, 'PM', '#/p/PRJ-2610/pos');
  await pick(page, VLV);
  await page.locator('#add-ok').click();
  await ok(page);
  await expect(page.locator('#po-rfv')).toContainText(VLV + '-R00-A01');
});

test('PRJ-2610: a request for another item cannot be logged (not offered); a request without a file is logged', async ({ page }) => {
  const INS = 'PO-2610-INS-PIL';
  await actAs(page, 'PM', '#/p/PRJ-2610/pos');
  await pick(page, INS);
  await page.locator('#rfv-log').click();
  await expect(dialog(page).locator('input[name=changes][value=item]')).toHaveCount(0);
  await dialog(page).locator('input[name=changes][value=quantity]').check();
  await dialog(page).locator('[name=comment]').fill('4 instead of 3');
  await ok(page); // the vendor's letter is optional
  await expect(page.locator('#po-rfv')).toContainText('4 instead of 3');
});

test('PRJ-2611: the PM returns the Cables addendum; it goes back to Procurement', async ({ page }) => {
  const CBL = 'PO-2611-CBL-CCS';
  await actAs(page, 'PM', '#/p/PRJ-2611/pos');
  await pick(page, CBL);
  await page.locator('#add-ret').click();
  await dialog(page).locator('[name=comment]').fill('Quantity is 330 m, not 340');
  await ok(page);
  await actAs(page, 'PROC', '#/p/PRJ-2611/pos');
  await pick(page, CBL);
  await expect(page.locator('#add-form')).toContainText('Quantity is 330 m');
});
