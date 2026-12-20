// Script 05 · Stage 8 PO issue & vendor acknowledgement
// Uses the sample vendor POs of PRJ-2607, PRJ-2608 and PRJ-2609, and the vendor letters in test-data/vendor-answers/.
//
// How it finds bugs:
//  - file check: the PDF uploaded at issue must be this vendor PO's (another vendor's PDF is refused);
//  - the vendor's file is required when it accepts, optional when it rejects;
//  - deviation route: item / model → Technical first, then the PM; others → PM directly;
//  - the PM cannot accept an item Technical refused without a comment;
//  - send-back route: a cancelled vendor PO sends only its own packages back to RFQ; the other vendor POs stay;
//  - when every vendor PO is binding the project moves on (handover, Stage 9).
const fs = require('fs');
const path = require('path');
const { test, expect, actAs, open, dialog, submit, expectRefused, day } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const LETTER = (f) => path.join(__dirname, '..', 'test-data', 'vendor-answers', f);
const ok = async (page) => { await submit(page); await expect(dialog(page)).not.toBeVisible(); };
// The row of one vendor PO, by its exact key (a cancelled PO's row also names the PO that replaced it)
const row = (page, number, rev = 0) => page.locator(`#vpo-list tr[data-k="${number}/${rev}"]`);
const pick = async (page, number) => { await row(page, number).click(); await expect(page.locator('.rec h1.mono')).toContainText(number); };
async function vendorPdf(page, prj, number) {
  const r = await page.request.get('/api/projects/' + prj + '/vendor-po.pdf?number=' + encodeURIComponent(number) + '&rev=0', { headers: { 'X-User-Id': 'PROC' } });
  const f = path.join(__dirname, 'files', number + '.pdf');
  fs.writeFileSync(f, await r.body());
  return f;
}
async function issue(page, prj, number) {
  await pick(page, number);
  await page.locator('#vpo-issue').click();
  await dialog(page).locator('[name=file]').setInputFiles(await vendorPdf(page, prj, number));
  await dialog(page).locator('[name=expected_by]').fill(day(7));
  await ok(page);
  await expect(row(page, number)).toContainText(/issued/i);
}
async function answer(page, number, { result, file, devs = [], reason, comment }) {
  await pick(page, number);
  await page.locator('#vpo-ack').click();
  const f = dialog(page);
  await f.locator('[name=result]').selectOption(result);
  if (file) await f.locator('[name=file]').setInputFiles(LETTER(file));
  for (const d of devs) await f.locator(`input[name=deviations][value=${d}]`).check();
  if (reason) await f.locator('[name=reason_code]').selectOption(reason);
  if (comment) await f.locator('[name=comment]').fill(comment);
  await submit(page);
}

test('PRJ-2607: issuing with another vendor\'s PDF is refused; with its own PDF it is issued', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2607/vpo');
  await pick(page, 'PO-2607-EVG-VLV');
  await page.locator('#vpo-issue').click();
  await dialog(page).locator('[name=file]').setInputFiles(await vendorPdf(page, 'PRJ-2607', 'PO-2607-CCS-CBL'));
  await dialog(page).locator('[name=expected_by]').fill(day(7));
  await submit(page);
  await expectRefused(page, 'not PO-2607-EVG-VLV Rev 00');
  await dialog(page).locator('[data-x]').click();
  await issue(page, 'PRJ-2607', 'PO-2607-EVG-VLV');
  await issue(page, 'PRJ-2607', 'PO-2607-CCS-CBL');
});

test('PRJ-2607: accepted needs the vendor\'s file; then binding', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2607/vpo');
  await answer(page, 'PO-2607-EVG-VLV', { result: 'accepted' });
  await expectRefused(page, 'required when the vendor accepts');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER('VENDOR-01-PRJ-2607-EVG-Accepted.pdf'));
  await ok(page);
  await expect(row(page, 'PO-2607-EVG-VLV')).toContainText(/binding/i);
});

test('PRJ-2607: a delivery deviation goes straight to the PM; accepted → all binding → handover', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2607/vpo');
  await answer(page, 'PO-2607-CCS-CBL', { result: 'deviations', file: 'VENDOR-02-PRJ-2607-CCS-Deviation-delivery.pdf', comment: '200 m in 1 week, 200 m in 5 weeks' });
  await expectRefused(page, 'Tick what deviates');
  await dialog(page).locator('input[name=deviations][value=delivery]').check();
  await ok(page);
  await expect(row(page, 'PO-2607-CCS-CBL')).toContainText(/Project Manager decides/i); // no Technical step

  await actAs(page, 'PM', '#/p/PRJ-2607/vpo');
  await pick(page, 'PO-2607-CCS-CBL');
  await page.locator('#vpo-pok').click();
  await ok(page);
  await expect(page.locator('#view')).toContainText('binding 2 / 2');
  await expect(page.locator('.steps').first().locator('.step.on')).toContainText('Handover'); // Stage 9: now with the PM
});

test('PRJ-2608: item / model deviation: Technical first (comment to refuse), PM needs a comment to overrule', async ({ page }) => {
  await actAs(page, 'TECH', '#/p/PRJ-2608/vpo');
  await expect(page.locator('.rec h1.mono')).toContainText('AQP-PMP'); // opens on the PO waiting for Technical
  await page.locator('#vpo-tno').click();
  await submit(page);
  await expect(dialog(page)).toBeVisible(); // comment required
  await dialog(page).locator('[name=comment]').fill('AQ-B125 not on the approved model list');
  await ok(page);

  await actAs(page, 'PM', '#/p/PRJ-2608/vpo');
  await pick(page, 'PO-2608-AQP-PMP');
  await page.locator('#vpo-pok').click();
  await submit(page);
  await expect(dialog(page)).toBeVisible(); // Technical refused: comment required to accept anyway
  await dialog(page).locator('[data-x]').click();
  await page.locator('#vpo-pno').click();
  await dialog(page).locator('[name=comment]').fill('Model change not accepted');
  await ok(page);
  await expect(row(page, 'PO-2608-AQP-PMP')).toContainText(/cancelled/i);
  await expect(row(page, 'PO-2608-EVG-VLV')).toContainText(/binding/i); // the others stay
  await open(page, '#/p/PRJ-2608/rfq');
  await expect(page.locator('#rfq-pk tr[data-code="PMP"]')).toContainText(/Procurement/i);
  await expect(page.locator('#rfq-pk tr[data-code="VLV"]')).toContainText(/approved/i);
});

test('PRJ-2609: a rejection can be recorded without a file; only Valves go back to RFQ', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/PRJ-2609/vpo');
  await issue(page, 'PRJ-2609', 'PO-2609-SLP-VLV');
  await answer(page, 'PO-2609-SLP-VLV', { result: 'rejected', reason: 'DELIVERY', comment: 'Told by phone: cannot deliver in time' });
  await expect(dialog(page)).not.toBeVisible();
  await expect(row(page, 'PO-2609-SLP-VLV')).toContainText(/cancelled/i);
  await expect(row(page, 'PO-2609-CCS-CBL')).toContainText(/binding/i);
  await open(page, '#/p/PRJ-2609/rfq');
  await page.locator('#rfq-pk tr[data-code="VLV"]').click();
  await expect(page.locator('#tabbody')).toContainText('Back from the vendor PO');
});
