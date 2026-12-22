// Script 04 · Stages 5–6 Draft PO and approvals (vendor, Project Control, CPO in parallel)
// Uses PRJ-2604 (three draft POs, nothing sent) and PRJ-2605 (POs with the vendor, PC and CPO).
//
// How it finds bugs:
//  - completeness: a draft cannot be sent with its PO data missing;
//  - file check: the PDF uploaded must be this PO revision's (another PO's PDF is refused);
//  - a make / model change waits for Technical before it can be sent;
//  - parallel: the revision is approved only when the vendor, PC and CPO all approved it;
//  - any change = new revision: a CPO rejection for price closes R00 and opens R01 for Procurement.
const { test, expect, actAs, dialog, submit, expectRefused, day } = require('./helpers');
const { row, pick, poPdf, LETTER, ok } = require('./po-helpers');

test.describe.configure({ mode: 'serial' });

const DOS = 'PO-2604-DOS-CDS';
const PMP = 'PO-2604-PMP-AQP';

test('PRJ-2604: Procurement cannot send a draft with its PO data missing, nor with another PO\'s PDF', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2604/pos');
  await pick(page, DOS);
  await page.locator('#po-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, 'PRJ-2604', DOS, 0));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await submit(page);
  await expectRefused(page, 'missing');
  await dialog(page).locator('[data-x]').click();
  // Complete the PO data, then try another PO's PDF.
  await page.locator('[data-f=type]').selectOption('po');
  await page.locator('[data-f=site]').selectOption({ index: 1 });
  await page.locator('[data-f=care_of]').selectOption({ index: 1 });
  await page.locator('[data-f=vat]').selectOption({ index: 1 });
  await page.locator('[data-f=client_contract_no]').fill('NWA-C-2026-061');
  await page.locator('#po-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, 'PRJ-2604', PMP, 0));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await submit(page);
  await expectRefused(page, 'not ' + DOS + '-R00');
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, 'PRJ-2604', DOS, 0));
  await ok(page);
  await expect(row(page, DOS)).toContainText(/with the vendor, project control and the cpo/i);
});

test('PRJ-2604: a make / model change waits for Technical before sending', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2604/pos');
  await pick(page, PMP);
  await page.locator('[data-md]').first().fill('AquaPump AQ-D300');
  await page.locator('#po-save').click();
  await expect(row(page, PMP)).toContainText(/technical checks/i);
  await expect(page.locator('#po-tech')).toContainText('waiting');
  await actAs(page, 'TECH', '#/p/PRJ-2604/pos');
  await pick(page, PMP);
  await page.locator('#po-tno').click();
  await submit(page);
  await expectRefused(page, 'comment');
  await dialog(page).locator('[name=comment]').fill('Same duty point, acceptable');
  await dialog(page).locator('[data-x]').click();
  await page.locator('#po-tok').click();
  await ok(page);
  await expect(page.locator('#po-tech')).toContainText('acceptable');
});

test('PRJ-2604: PC approves, the CPO rejects for price: R00 closed, R01 for Procurement', async ({ page }) => {
  await actAs(page, 'PC', '#/p/PRJ-2604/pos');
  await pick(page, DOS);
  await page.locator('#po-ok').click();
  await ok(page);
  await expect(page.locator('#po-approvals')).toContainText('approved');
  await actAs(page, 'CPO', '#/p/PRJ-2604/pos');
  await pick(page, DOS);
  await page.locator('#po-no').click();
  await dialog(page).locator('[name=reason_code]').selectOption('PRICE');
  await submit(page);
  await expectRefused(page, 'mandatory');
  await dialog(page).locator('[name=comment]').fill('Negotiate 3% down');
  await ok(page);
  await expect(page.locator('#po-label')).toContainText(DOS + '-R01');
  await expect(page.locator('#po-revs')).toContainText('R00 · Rejected');
  await expect(row(page, DOS)).toContainText(/draft/i);
});

test('PRJ-2605: vendor accepts (letter), then the CPO approves: approved by all three, PM decides on the client', async ({ page }) => {
  const INS = 'PO-2605-INS-PIL';
  await actAs(page, 'PROC', '#/p/PRJ-2605/pos');
  await pick(page, INS);
  await page.locator('#po-van').click();
  await dialog(page).locator('[name=result]').selectOption('accepted');
  await submit(page);
  await expectRefused(page, 'Attach the vendor');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-01-PRJ-2605-PIL-Accepted.pdf'));
  await ok(page);
  await expect(row(page, INS)).toContainText(/with the vendor/i); // CPO still to approve
  await actAs(page, 'CPO', '#/p/PRJ-2605/pos');
  await pick(page, INS);
  await page.locator('#po-ok').click();
  await ok(page);
  await expect(row(page, INS)).toContainText(/client decision/i);
});

test('PRJ-2605: vendor comments on the overdue Cables PO make R01; nothing carries over', async ({ page }) => {
  const CBL = 'PO-2605-CBL-CCS';
  await actAs(page, 'PROC', '#/p/PRJ-2605/pos');
  await expect(row(page, CBL)).toContainText(/overdue/i);
  await pick(page, CBL);
  await page.locator('#po-van').click();
  await dialog(page).locator('[name=result]').selectOption('comments');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-02-PRJ-2605-CCS-Comments-price-delivery.pdf'));
  await dialog(page).locator('input[name=deviations][value=price]').check();
  await dialog(page).locator('input[name=deviations][value=delivery]').check();
  await dialog(page).locator('[name=comment]').fill('Cable +4% (copper); 3 weeks, not ex-stock');
  await ok(page);
  await expect(page.locator('#po-label')).toContainText(CBL + '-R01');
  await expect(page.locator('#po-revs')).toContainText('R00 · Superseded');
  await expect(page.locator('#po-send')).toBeVisible();
});
