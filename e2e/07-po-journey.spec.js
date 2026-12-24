// Script 07 · Full PO journeys, start to end, on one project: PRJ-2612 Lift Station LS-2
// (seed: Pumps and Valves acknowledged, both CBE results still to enter).
//
// Follows each PO through every department, checking at each step who must act (their dashboard),
// the PO's status, and the automatic (fake) signatures:
//   Pumps  PO-2612-PMP-AQP: CBE → TBE → PM approves → draft → sent → CPO signs, PC rejects (price) → R01
//          → vendor + PC + CPO sign → client signs → sent for acknowledgement → vendor acknowledges
//          → handed over: PM acknowledges receipt → Request for Variation → addendum -A01.
//   Valves PO-2612-VLV-EVG: CBE → TBE → PM approves → approvals → client not needed → vendor asks an edit
//          before acknowledging → R01, full round → acknowledged → PM receives → project ready for shipping.
//
// Watch it step by step:  npx playwright test e2e/07-po-journey.spec.js --headed
const path = require('path');
const { test, expect, actAs, open, dialog, submit, expectRefused, day } = require('./helpers');
const { row, pick, poPdf, ok } = require('./po-helpers');

test.describe.configure({ mode: 'serial' });

const ID = 'PRJ-2612';
const PMP = 'PO-2612-PMP-AQP';
const VLV = 'PO-2612-VLV-EVG';
const OFFER = (f) => path.join(__dirname, '..', 'test-data', 'offers', f);
const LETTER = path.join(__dirname, '..', 'test-data', 'vendor-answers', 'VENDOR-01-PRJ-2605-PIL-Accepted.pdf');
const sigs = (page) => page.locator('#po-sigs');
const signed = (page, side) => sigs(page).locator('div', { hasText: side }).filter({ hasText: 'Signed' });
const unsigned = (page, side) => sigs(page).locator('div', { hasText: side }).filter({ hasText: 'Not signed yet' });

// The department's dashboard lists this project with this to-do.
async function work(page, role, text) {
  await actAs(page, role, '#/dashboard');
  await expect(page.locator('main')).toContainText(ID);
  await expect(page.locator('main')).toContainText(text);
}
async function pos(page, role, number) {
  await actAs(page, role, '#/p/' + ID + '/pos');
  if (number) await pick(page, number);
}

// Stage 4: Procurement enters the CBE result of one package and sends it; Technical accepts; the PM approves.
async function rfqToApproval(page, code, V, price, offer) {
  const openPkg = async (role) => {
    await actAs(page, role, '#/p/' + ID + '/rfq');
    await page.locator(`#rfq-pk tr[data-code="${code}"]`).click();
    await expect(page.locator(`#rfq-pk tr[data-code="${code}"]`)).toHaveAttribute('style', /background/);
  };
  const field = (k) => page.locator(`[data-v="${V}"][data-k="${k}"]`);
  await openPkg('PROC');
  await page.locator('#rfq-items [name=vendor_id]').first().selectOption(V);
  await expect(field('offer_ref')).toBeVisible();
  await page.locator('#rfq-items [name=unit_price]').first().fill(String(price));
  await field('offer_ref').fill(code + '-E2E-OFFER');
  await field('offer_date').fill(day(-1));
  const dl = page.locator(`[data-dl="${V}"]`);
  await dl.locator('[name=dqty]').fill('10');
  await dl.locator('[name=dunit]').selectOption('weeks');
  await dl.locator('[name=dfrom]').selectOption('po');
  await field('incoterm').selectOption('FOB');
  await field('origin').selectOption({ index: 1 });
  await field('validity').fill(day(60));
  await page.locator(`[data-pay="${V}"]`).click();
  await page.locator('#pt-preset').selectOption('30_70');
  await submit(page);
  await page.locator('#rfq-save').click();
  await expect(page.locator('#toast')).toContainText('Saved');
  await page.locator(`[data-up="${V}"]`).click();
  await dialog(page).locator('input[type=file]').setInputFiles(OFFER(offer));
  await ok(page);
  await page.locator('#rfq-submit').click();
  await ok(page);

  await work(page, 'TECH', 'TBE');
  await openPkg('TECH');
  await page.locator('#tbe-ok').click();
  await ok(page);

  await openPkg('PM');
  await page.locator('#pm-ok').click();
  await ok(page);
}

// Procurement sends the current revision (its own PDF) to the vendor, Project Control and the CPO.
async function sendPo(page, number, rev) {
  await page.locator('#po-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, ID, number, rev));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await ok(page);
}
async function vendorAccepts(page) {
  await page.locator('#po-van').click();
  await dialog(page).locator('[name=result]').selectOption('accepted');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER);
  await ok(page);
}
async function approve(page, role, number) {
  await pos(page, role, number);
  await page.locator('#po-ok').click();
  await ok(page);
}
async function sendForAck(page, number, rev) {
  await page.locator('#ack-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, ID, number, rev));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await ok(page);
}
async function ack(page, result, comment) {
  await page.locator('#ack-rec').click();
  await dialog(page).locator('[name=result]').selectOption(result);
  if (result === 'acknowledged') await dialog(page).locator('[name=file]').setInputFiles(LETTER);
  if (comment) await dialog(page).locator('[name=comment]').fill(comment);
  await ok(page);
}

// ---------------- Pumps: PO-2612-PMP-AQP ----------------

test('Pumps: CBE → TBE → PM approves: one draft PO goes straight to Procurement; Valves stays in RFQ', async ({ page }) => {
  await work(page, 'PROC', 'CBE');
  await rfqToApproval(page, 'PMP', 'CMP-0109', 49000, 'OFFER-01-AquaPump-Pumps-PRJ-2602.pdf');
  await work(page, 'PROC', 'draft PO');
  await pos(page, 'PROC');
  await expect(row(page, PMP)).toContainText(/draft/i);
  await expect(row(page, VLV)).toHaveCount(0); // Valves is not approved yet: no PO
});

test('Pumps: Procurement completes the draft and sends it: vendor, Project Control and the CPO at the same time', async ({ page }) => {
  await pos(page, 'PROC', PMP);
  await page.locator('[data-f=type]').selectOption('po');
  await page.locator('[data-f=site]').selectOption({ index: 1 });
  await page.locator('[data-f=care_of]').selectOption({ index: 1 });
  await page.locator('[data-f=vat]').selectOption({ index: 1 });
  await page.locator('[data-f=client_contract_no]').fill('RSP-C-2026-LS2');
  await sendPo(page, PMP, 0);
  await expect(row(page, PMP)).toContainText(/with the vendor, project control and the cpo/i);
  await expect(unsigned(page, 'Project Control')).toBeVisible();
  await work(page, 'PC', ID); // Project Control has it in its work…
  await work(page, 'CPO', ID); // …and so does the CPO, at the same time
});

test('Pumps: the CPO approves (signs); Project Control rejects for price: R00 closed, R01 for Procurement, no signature carried over', async ({ page }) => {
  await approve(page, 'CPO', PMP);
  await expect(signed(page, 'CPO')).toBeVisible();
  await pos(page, 'PC', PMP);
  await page.locator('#po-no').click();
  await dialog(page).locator('[name=reason_code]').selectOption('PRICE');
  await dialog(page).locator('[name=comment]').fill('Negotiate 2% down');
  await ok(page);
  await expect(page.locator('#po-label')).toContainText(PMP + '-R01');
  await expect(page.locator('#po-revs')).toContainText('R00 · Rejected');
  await work(page, 'PROC', 'draft PO');
});

test('Pumps R01: lower price → vendor accepts, PC and CPO approve: all three signed, PM decides on the client', async ({ page }) => {
  await pos(page, 'PROC', PMP);
  await page.locator('[data-up]').first().fill('48020');
  await page.locator('#po-save').click();
  await expect(page.locator('#toast')).toContainText(/saved/i);
  await sendPo(page, PMP, 1);
  await expect(unsigned(page, 'CPO')).toBeVisible(); // R01 starts with no signature
  await vendorAccepts(page);
  await expect(signed(page, 'Vendor (draft accepted)')).toBeVisible();
  await approve(page, 'PC', PMP);
  await approve(page, 'CPO', PMP);
  await expect(row(page, PMP)).toContainText(/client decision/i);
  for (const side of ['Vendor (draft accepted)', 'Project Control', 'CPO']) await expect(signed(page, side)).toBeVisible();
  await work(page, 'PM', 'Client');
});

test('Pumps: PM sends it to the client and records the approval: the client signs; back to Procurement', async ({ page }) => {
  await pos(page, 'PM', PMP);
  await page.locator('#cl-send').click();
  await dialog(page).locator('[name=file]').setInputFiles(await poPdf(page, ID, PMP, 1));
  await dialog(page).locator('[name=expected_by]').fill(day(5));
  await ok(page);
  await expect(unsigned(page, 'Client')).toBeVisible();
  await page.locator('#cl-answer').click();
  await dialog(page).locator('[name=result]').selectOption('approved');
  await dialog(page).locator('[name=file]').setInputFiles(LETTER);
  await ok(page);
  await expect(signed(page, 'Client')).toBeVisible();
  await expect(row(page, PMP)).toContainText(/send for the vendor's acknowledgement/i);
  await work(page, 'PROC', 'acknowledgement');
});

test('Pumps: Procurement sends it for acknowledgement; the vendor acknowledges: binding, handed over to the PM', async ({ page }) => {
  await pos(page, 'PROC', PMP);
  await sendForAck(page, PMP, 1);
  await expect(unsigned(page, 'Vendor acknowledgement')).toBeVisible();
  await ack(page, 'acknowledged');
  await expect(signed(page, 'Vendor acknowledgement')).toBeVisible();
  await expect(row(page, PMP)).toContainText(/PM to acknowledge receipt/i);
  await expect(page.locator('#po-recv')).toHaveCount(0); // not Procurement's button
  await work(page, 'PM', 'Acknowledge receipt');
});

test('Pumps: the PM acknowledges receipt; only then can a Request for Variation be logged', async ({ page }) => {
  await pos(page, 'PM', PMP);
  await expect(page.locator('#rfv-log')).toHaveCount(0); // not before the receipt
  await page.locator('#po-recv').click();
  await dialog(page).locator('[name=note]').fill('Received with the vendor\'s acknowledgement.');
  await ok(page);
  await expect(row(page, PMP)).toContainText(/binding/i);
  await expect(page.locator('#po-record')).toContainText('Received by the PM');
  await expect(page.locator('#rfv-log')).toBeVisible();
});

test('Pumps: vendor asks a price change → PM logs it → Procurement drafts the addendum → PM approves: -A01, R01 unchanged', async ({ page }) => {
  await pos(page, 'PM', PMP);
  await page.locator('#rfv-log').click();
  await dialog(page).locator('input[name=changes][value=price]').check();
  await dialog(page).locator('[name=file]').setInputFiles(LETTER);
  await dialog(page).locator('[name=comment]').fill('Steel surcharge +3%');
  await ok(page);
  await page.locator('#rfv-go').click();
  await ok(page);
  await work(page, 'PROC', 'ddend');

  await pos(page, 'PROC', PMP);
  await page.locator('[data-ap]').first().fill('49460');
  await page.locator('#add-submit').click();
  await dialog(page).locator('[name=file]').setInputFiles(LETTER);
  await ok(page);

  await pos(page, 'PM', PMP);
  await page.locator('#add-ok').click();
  await ok(page);
  await expect(page.locator('#po-rfv')).toContainText(PMP + '-R01-A01');
  await expect(page.locator('#po-label')).toContainText(PMP + '-R01'); // no new revision after the acknowledgement
});

// ---------------- Valves: PO-2612-VLV-EVG ----------------

test('Valves: CBE → TBE → PM approves: its own draft PO; approvals; client not needed', async ({ page }) => {
  await rfqToApproval(page, 'VLV', 'CMP-0103', 3700, 'OFFER-02-EuroValve-Valves-PRJ-2602.pdf');
  await pos(page, 'PROC', VLV);
  await expect(row(page, VLV)).toContainText(/draft/i);
  await sendPo(page, VLV, 0); // PO data carried over from the Pumps PO
  await vendorAccepts(page);
  await approve(page, 'PC', VLV);
  await approve(page, 'CPO', VLV);
  await pos(page, 'PM', VLV);
  await page.locator('#cl-skip').click();
  await dialog(page).locator('[name=reason_code]').selectOption('PREAPPROVED');
  await ok(page);
  await expect(sigs(page)).not.toContainText('Client'); // no client signature when not needed
});

test('Valves: the vendor asks an edit before acknowledging → R01, full round again → acknowledged', async ({ page }) => {
  await pos(page, 'PROC', VLV);
  await sendForAck(page, VLV, 0);
  await ack(page, 'edit', 'Payment 30% advance against a guarantee');
  await expect(page.locator('#po-label')).toContainText(VLV + '-R01');
  await expect(page.locator('#po-revs')).toContainText('R00 · Superseded');
  await sendPo(page, VLV, 1);
  await vendorAccepts(page);
  await approve(page, 'PC', VLV);
  await approve(page, 'CPO', VLV);
  await pos(page, 'PM', VLV);
  await page.locator('#cl-skip').click();
  await dialog(page).locator('[name=reason_code]').selectOption('PREAPPROVED');
  await ok(page);
  await pos(page, 'PROC', VLV);
  await sendForAck(page, VLV, 1);
  await ack(page, 'acknowledged');
  await expect(row(page, VLV)).toContainText(/PM to acknowledge receipt/i);
});

test('Valves: the PM receives it: every PO binding and received → project ready for shipping', async ({ page }) => {
  await pos(page, 'PM', VLV);
  await page.locator('#po-recv').click();
  await ok(page);
  await open(page, '#/p/' + ID);
  await expect(page.locator('main')).toContainText('Ready for shipping');
  await expect(page.locator('main')).toContainText('binding 2 / 2');
});
