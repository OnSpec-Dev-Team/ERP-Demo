// Script 04 · Stages 5–7 PO, approvals and client approval
// Uses PRJ-2604 (Sludge Dewatering Unit SDU-1): every package approved, waiting for the PM to release the PO.
//
// How it finds bugs:
//  - completeness: Procurement cannot send the PO with its data missing;
//  - send-back route: a CPO rejection with a package reason must tick the package(s), and only those go back
//    to RFQ; the others stay approved;
//  - revisions: the next release is Rev 01 and keeps the PO data;
//  - file check: the PO sent to the client must be the PDF of this revision (Rev 00's file is refused);
//  - the client's file is required when it approves; then one vendor PO per vendor is made (Stage 8).
const fs = require('fs');
const path = require('path');
const { test, expect, actAs, open, dialog, submit, expectRefused, expectDone, action, day } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const ID = 'PRJ-2604';
const ok = async (page) => { await submit(page); await expect(dialog(page)).not.toBeVisible(); };
const savePdf = async (page, rev) => {
  const r = await page.request.get('/api/projects/' + ID + '/po.pdf?rev=' + rev, { headers: { 'X-User-Id': 'PM' } });
  const f = path.join(__dirname, 'files', 'PO-' + ID + '-Rev' + rev + '.pdf');
  fs.writeFileSync(f, await r.body());
  return f;
};

test('PM releases the PO; Procurement cannot send it with the PO data missing', async ({ page }) => {
  await actAs(page, 'PM', '#/p/' + ID);
  await action(page, 'Release PO').click();
  await ok(page);
  await actAs(page, 'PROC', '#/p/' + ID + '/po');
  await page.locator('#po-submit').click();
  await submit(page);
  await expectRefused(page, 'missing');
  await dialog(page).locator('[data-x]').click();

  const f = page.locator('#po-fields');
  await f.locator('[name=type]').selectOption('po');
  await f.locator('[name=site]').selectOption('SITE-WTP');
  await f.locator('[name=care_of]').selectOption('STORE');
  await f.locator('[name=client_contract_no]').fill('NWA-C-2026-061');
  await f.locator('[name=vat]').selectOption('VAT14');
  await page.locator('#po-submit').click();
  await ok(page);
});

test('Project Control approves; the CPO rejects Chemical Dosing (a package must be ticked)', async ({ page }) => {
  await actAs(page, 'PC', '#/p/' + ID + '/po');
  await page.locator('#po-ok').click();
  await ok(page);

  await actAs(page, 'CPO', '#/p/' + ID + '/po');
  await page.locator('#po-no').click();
  await dialog(page).locator('[name=reason_code]').selectOption('PRICE');
  await dialog(page).locator('[name=comment]').fill('Dosing unit too expensive');
  await submit(page);
  await expectRefused(page, 'Tick the package');
  await dialog(page).locator('input[name=packages][value=DOS]').check();
  await ok(page);

  // Only Chemical Dosing went back; Pumps and Electrical Panels stay approved
  await open(page, '#/p/' + ID + '/rfq');
  await expect(page.locator('#rfq-pk tr[data-code="DOS"]')).toContainText(/Procurement/i);
  await expect(page.locator('#rfq-pk tr[data-code="PMP"]')).toContainText(/approved/i);
  await expect(page.locator('#rfq-pk tr[data-code="ELP"]')).toContainText(/approved/i);
});

test('Dosing re-quoted → TBE → PM; PO Rev 01 keeps the PO data and goes through PC and CPO', async ({ page }) => {
  const pkg = async (role) => { await actAs(page, role, '#/p/' + ID + '/rfq'); await page.locator('#rfq-pk tr[data-code="DOS"]').click(); };
  await pkg('PROC');
  await expect(page.locator('#tabbody')).toContainText('Dosing unit too expensive'); // the CPO's reason is shown
  await page.locator('#rfq-items [name=unit_price]').first().fill('21000');
  await page.locator('#rfq-save').click();
  await page.locator('#rfq-submit').click();
  await ok(page);
  await pkg('TECH'); await page.locator('#tbe-ok').click(); await ok(page);
  await pkg('PM'); await page.locator('#pm-ok').click(); await ok(page);

  await open(page, '#/p/' + ID);
  await action(page, 'Release PO').click();
  await ok(page);
  await actAs(page, 'PROC', '#/p/' + ID + '/po');
  await expect(page.locator('#po-fields [name=client_contract_no]')).toHaveValue('NWA-C-2026-061'); // carried over
  await page.locator('#po-submit').click(); await ok(page);
  await actAs(page, 'PC', '#/p/' + ID + '/po'); await page.locator('#po-ok').click(); await ok(page);
  await actAs(page, 'CPO', '#/p/' + ID + '/po'); await page.locator('#po-ok').click(); await ok(page);
  await expect(page.locator('#po-revs tr[data-rev]')).toHaveCount(2);
});

test('PM sends Rev 01 to the client: the Rev 00 file is refused, the Rev 01 file is accepted', async ({ page }) => {
  const rev0 = await savePdf(page, 0);
  const rev1 = await savePdf(page, 1);
  await actAs(page, 'PM', '#/p/' + ID + '/po');
  await page.locator('#cl-send').click();
  const f = dialog(page);
  await f.locator('[name=file]').setInputFiles(rev0);
  await f.locator('[name=expected_by]').fill(day(7));
  await submit(page);
  await expectRefused(page, 'Rev 00, not');
  await f.locator('[name=file]').setInputFiles(rev1);
  await ok(page);
  await expect(page.locator('#po-client')).toContainText('Rev 01');
});

test('Client approval needs the client\'s file; approved → vendor POs are made (Stage 8)', async ({ page }) => {
  await actAs(page, 'PM', '#/p/' + ID + '/po');
  await page.locator('#cl-answer').click();
  const f = dialog(page);
  await f.locator('[name=result]').selectOption('approved');
  await submit(page);
  await expectRefused(page, 'Attach the client');
  await f.locator('[name=file]').setInputFiles(path.join(__dirname, '..', 'test-data', 'po', 'CLIENT-01-Approved.pdf'));
  await ok(page);
  await open(page, '#/p/' + ID + '/vpo');
  await expect(page.locator('#vpo-list tr[data-k]')).toHaveCount(3); // 3 vendors → 3 vendor POs
});
