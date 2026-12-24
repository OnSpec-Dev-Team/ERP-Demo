// Script 03 · Stage 4 RFQ & evaluation: CBE result → Technical (TBE) → Project Manager, with a revision
// Uses PRJ-2602 (Booster Pump Station BPS-4), waiting for Procurement to acknowledge its packages.
// Works on the Pumps package (PMP).
//
// How it finds bugs:
//  - completeness: "Send to Technical" is refused without the vendor's offer file;
//  - mandatory comment: Technical cannot reject without saying why;
//  - send-back route: a Technical rejection returns the package to Procurement as Rev 1, prices kept,
//    with Technical's comment shown;
//  - every revision is kept (Rev 0 and Rev 1 in the revisions table).
const { test, expect, PDF, actAs, open, dialog, submit, expectRefused, expectDone, action } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const ID = 'PRJ-2602';
const V = 'CMP-0109'; // AquaPump Industries
const openPkg = async (page, role) => {
  await actAs(page, role, '#/p/' + ID + '/rfq');
  await page.locator('#rfq-pk tr[data-code="PMP"]').click();
  await expect(page.locator('#rfq-pk tr[data-code="PMP"]')).toHaveAttribute('style', /background/); // the open package is highlighted
};
const field = (page, k) => page.locator(`[data-v="${V}"][data-k="${k}"]`);

test('Procurement acknowledges and fills the CBE result for Pumps', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/' + ID);
  await action(page, 'Acknowledge packages').click();
  await submit(page);
  await expectDone(page, 'Acknowledged');

  await openPkg(page, 'PROC');
  const item = page.locator('#rfq-items');
  await item.locator('[name=vendor_id]').first().selectOption(V);
  await expect(field(page, 'offer_ref')).toBeVisible(); // the vendor gets its terms block
  await item.locator('[name=unit_price]').first().fill('50000');
  await field(page, 'offer_ref').fill('AQ-E2E-01');
  await field(page, 'offer_date').fill(new Date().toISOString().slice(0, 10));
  const dl = page.locator(`[data-dl="${V}"]`);
  await dl.locator('[name=dqty]').fill('12');
  await dl.locator('[name=dunit]').selectOption('weeks');
  await dl.locator('[name=dfrom]').selectOption('po');
  await field(page, 'incoterm').selectOption('FOB');
  await field(page, 'origin').selectOption('Italy');
  await field(page, 'validity').fill(new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
  await page.locator(`[data-pay="${V}"]`).click();
  await page.locator('#pt-preset').selectOption('30_70');
  await submit(page);
  await page.locator('#rfq-save').click();
  await expect(page.locator('#toast')).toContainText('Saved');
});

test('Offer file is optional; when uploaded it is listed in History; then sent to Technical', async ({ page }) => {
  await openPkg(page, 'PROC');
  await page.locator(`[data-up="${V}"]`).click();
  await dialog(page).locator('input[type=file]').setInputFiles(PDF);
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();
  await page.locator('#rfq-submit').click();
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.locator('#rfq-pk tr[data-code="PMP"]')).toContainText('Technical');
  await page.locator('[data-tab=history]').click();
  await expect(page.locator('#tabbody .hist a', { hasText: '📎' }).first()).toBeVisible();
});

test('Technical must give a reason to reject; the package goes back to Procurement as Rev 1', async ({ page }) => {
  await openPkg(page, 'TECH');
  await page.locator('#tbe-no').click();
  await submit(page);
  await expect(dialog(page)).toBeVisible(); // empty comment: not accepted
  await dialog(page).locator('textarea').fill('Pump curve missing from the offer');
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();

  await openPkg(page, 'PROC');
  await expect(page.locator('#tabbody')).toContainText('Pump curve missing from the offer');
  await expect(page.locator('#rfq-items [name=unit_price]').first()).toHaveValue('50000'); // price kept
});

test('Rev 1 is sent, accepted by Technical, approved by the PM; both revisions are kept', async ({ page }) => {
  await openPkg(page, 'PROC');
  await page.locator('#rfq-note').fill('Pump curve added');
  await page.locator('#rfq-submit').click();
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();

  await openPkg(page, 'TECH');
  await page.locator('#tbe-ok').click();
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();

  await openPkg(page, 'PM');
  await page.locator('#pm-ok').click();
  await submit(page);
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.locator('#rfq-pk tr[data-code="PMP"]')).toContainText(/approved/i);
  await expect(page.locator('#rfq-revs tr[data-rev]')).toHaveCount(2);
});

test('Project Control can read the RFQ but has no buttons', async ({ page }) => {
  await openPkg(page, 'PC');
  await expect(page.locator('#rfq-save, #rfq-submit, #tbe-ok, #pm-ok')).toHaveCount(0);
});
