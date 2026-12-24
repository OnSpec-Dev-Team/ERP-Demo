'use strict';
// Rule tests for the purchase orders (Stages 5–9): one PO per package and vendor. See docs/stage-05-po.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');

const LINES = [
  { item_no: '1', description: 'GRP pipe DN300', discipline: 'piping', unit: 'm', qty: 10 },
  { item_no: '2', description: 'MCC panel', discipline: 'electrical', unit: 'nos', qty: 1 },
  { item_no: '3', description: 'LV cable', discipline: 'electrical', unit: 'm', qty: 100 },
];
const PAY = { plan: [{ pct: 100, trigger: 'delivery', days: 30, method: 'transfer' }], guarantee: 'none' };
const V = (ref) => ({ offer_ref: ref, offer_date: '2026-11-30', delivery: { qty: 8, unit: 'weeks', from: 'po_ack' }, payment_terms: PAY, incoterm: 'DAP', origin: 'Egypt', validity: '2027-01-31' });
const FIELDS = { type: 'po', site: 'SITE-WTP', care_of: 'SITE_MGR', client_contract_no: 'NWA-C-2026-77', vat: 'VAT14' };

// One package quoted and approved. items: { lineId: [vendor, price] }.
async function approve(c, id, code, items) {
  const its = {}; const vs = {};
  for (const [lid, [vendor_id, unit_price]] of Object.entries(items)) { its[lid] = { vendor_id, unit_price, currency: 'USD' }; vs[vendor_id] = V(code + '-' + vendor_id); }
  await c.projects.saveCbe(c.PROC, id, { code, items: its, vendors: vs, fx: [] });
  for (const vid of Object.keys(vs)) await c.projects.uploadOffer(c.PROC, id, { code, vendor_id: vid }, file(code + '.pdf'));
  await c.projects.submitCbe(c.PROC, id, { code });
  await c.projects.tbe(c.TECH, id, { code, result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code, result: 'approved' });
}
// GRP (item 1) and ELP (items 2, 3) packaged; only the packages named in `go` are approved.
async function project(c, go = ['GRP', 'ELP']) {
  const p = await c.projects.open(c.PM, await awarded(c, { lines: LINES }));
  const L = c.projects.load(p.id).items.map((l) => l.line_id);
  await c.projects.savePackages(c.PM, p.id, { assign: { [L[0]]: 'GRP', [L[1]]: 'ELP', [L[2]]: 'ELP' } });
  await c.projects.releasePackages(c.PM, p.id);
  await c.projects.acknowledge(c.PROC, p.id);
  if (go.includes('GRP')) await approve(c, p.id, 'GRP', { [L[0]]: ['CMP-0101', 4] });
  // ELP split between two vendors: one PO each.
  if (go.includes('ELP')) await approve(c, p.id, 'ELP', { [L[1]]: ['CMP-0105', 100], [L[2]]: ['CMP-0104', 2] });
  return { id: p.id, L, no: p.id.replace('PRJ-', '') };
}
const view = (c, id) => c.projects.posView(c.projects.load(id));
const po = (c, id, number) => view(c, id).find((x) => x.number === number);
const pdf = async (c, id, number, rev) => ({ originalname: number + '.pdf', buffer: await c.projects.poPdf(id, number, rev) });
const rev = (c, id, number) => po(c, id, number).revisions.length - 1;
async function send(c, id, number, extra = {}) {
  await c.projects.savePoDraft(c.PROC, id, { number, fields: FIELDS });
  return c.projects.sendPo(c.PROC, id, { number, sent_date: '2026-12-01', expected_by: '2026-12-04', ...extra }, await pdf(c, id, number, rev(c, id, number)));
}
const vendor = (c, id, number, d = {}) => c.projects.poVendorAnswer(c.PROC, id, { number, result: 'accepted', date: '2026-12-01', ...d }, d.result === 'refused' ? null : file('vendor.pdf'));
async function approvedAll(c, id, number) {
  await send(c, id, number);
  await vendor(c, id, number);
  await c.projects.poReview(c.PC, id, { number, result: 'approved' });
  await c.projects.poReview(c.CPO, id, { number, result: 'approved' });
}
async function binding(c, id, number, receive = true) {
  await approvedAll(c, id, number);
  await c.projects.poClientNotNeeded(c.PM, id, { number, reason_code: 'NOT_IN_CONTRACT' });
  await c.projects.poSendForAck(c.PROC, id, { number, sent_date: '2026-12-01', expected_by: '2026-12-05' }, await pdf(c, id, number, rev(c, id, number)));
  await c.projects.poAck(c.PROC, id, { number, result: 'acknowledged', date: '2026-12-01' }, file('signed.pdf'));
  if (receive) await c.projects.poReceive(c.PM, id, { number });
}

test('PM approval of a package makes one draft PO per vendor at once, named by project, package and vendor', async () => {
  const c = setup();
  const { id, L, no } = await project(c, ['GRP']);
  let p = c.projects.load(id);
  assert.equal(p.step, 'rfq'); // ELP still in RFQ
  assert.deepEqual(view(c, id).map((x) => x.label), ['PO-' + no + '-GRP-FRP-R00']);
  assert.deepEqual(p.action_by.sort(), ['PROC']);
  await approve(c, id, 'ELP', { [L[1]]: ['CMP-0105', 100], [L[2]]: ['CMP-0104', 2] });
  p = c.projects.load(id);
  assert.equal(p.step, 'po');
  const v = view(c, id);
  assert.deepEqual(v.map((x) => x.label).sort(), ['PO-' + no + '-ELP-CCS-R00', 'PO-' + no + '-ELP-VPS-R00', 'PO-' + no + '-GRP-FRP-R00']);
  const vps = po(c, id, 'PO-' + no + '-ELP-VPS');
  assert.deepEqual(vps.revisions[0].lines.map((l) => l.line_id), [L[1]]);
  assert.deepEqual(vps.revisions[0].totals.by_currency, { USD: 100 });
  assert.equal(vps.status, 'draft');
  assert.ok(c.projects.allowedActions(p, c.PROC).includes('send_po'));
  assert.ok(!c.projects.allowedActions(p, c.PM).includes('send_po'));
});

test('Draft: Procurement edits data, unit price and terms; a model change needs Technical; sending needs the PDF of this revision', async () => {
  const c = setup();
  const { id, L, no } = await project(c);
  const N = 'PO-' + no + '-GRP-FRP';
  await assert.rejects(c.projects.savePoDraft(c.PM, id, { number: N, fields: FIELDS }), /Only Procurement/);
  await assert.rejects(c.projects.sendPo(c.PROC, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-04' }, await pdf(c, id, N, 0)), /missing/);
  await c.projects.savePoDraft(c.PROC, id, { number: N, fields: FIELDS, lines: { [L[0]]: { unit_price: 3.5 } }, terms: { incoterm: 'FCA' } });
  let r = po(c, id, N).revisions[0];
  assert.equal(r.lines[0].total, 35);
  assert.equal(r.terms.incoterm, 'FCA');
  await assert.rejects(c.projects.savePoDraft(c.PROC, id, { number: N, terms: { incoterm: 'XYZ' } }), /incoterm/);
  // Model change: Technical first.
  await c.projects.savePoDraft(c.PROC, id, { number: N, lines: { [L[0]]: { model: 'Brand X GRP-300' } } });
  assert.deepEqual(c.projects.load(id).action_by.sort(), ['PROC', 'TECH']); // TECH for GRP, PROC for the ELP drafts
  await assert.rejects(c.projects.sendPo(c.PROC, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-04' }, await pdf(c, id, N, 0)), /waits for Technical/);
  await assert.rejects(c.projects.poTechCheck(c.TECH, id, { number: N, result: 'not_accepted' }), /comment is mandatory/);
  await c.projects.poTechCheck(c.TECH, id, { number: N, result: 'accepted' });
  // Wrong file, future date, then sent.
  await assert.rejects(c.projects.sendPo(c.PROC, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-04' }, await pdf(c, id, 'PO-' + no + '-ELP-VPS', 0)), /not PO-.*GRP-FRP-R00/);
  await assert.rejects(c.projects.sendPo(c.PROC, id, { number: N, sent_date: '2026-12-09', expected_by: '2026-12-10' }, await pdf(c, id, N, 0)), /future/);
  await c.projects.sendPo(c.PROC, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-04' }, await pdf(c, id, N, 0));
  r = po(c, id, N);
  assert.equal(r.status, 'review');
  assert.equal(r.revisions[0].sent.ref_check, 'matched');
});

test('Vendor, Project Control and CPO approve in parallel; the revision is approved only when all three did', async () => {
  const c = setup();
  const { id, no } = await project(c);
  const N = 'PO-' + no + '-GRP-FRP';
  await send(c, id, N);
  assert.ok(['PC', 'CPO', 'PROC'].every((d) => c.projects.load(id).action_by.includes(d)));
  await c.projects.poReview(c.CPO, id, { number: N, result: 'approved' }); // CPO first: no order
  await assert.rejects(c.projects.poReview(c.CPO, id, { number: N, result: 'approved' }), /already decided/);
  await c.projects.poReview(c.PC, id, { number: N, result: 'approved' });
  assert.equal(po(c, id, N).status, 'review');
  await assert.rejects(c.projects.poVendorAnswer(c.PROC, id, { number: N, result: 'accepted', date: '2026-12-01' }, null), /Attach the vendor/);
  await vendor(c, id, N);
  assert.equal(po(c, id, N).status, 'approved');
  assert.ok(c.projects.allowedActions(c.projects.load(id), c.PM).includes('po_send_to_client'));
});

test('Any change before acknowledgement is a new revision to all three; the open one is closed (superseded)', async () => {
  const c = setup();
  const { id, no } = await project(c);
  const N = 'PO-' + no + '-GRP-FRP';
  await send(c, id, N);
  await c.projects.poReview(c.PC, id, { number: N, result: 'approved' });
  await assert.rejects(c.projects.poVendorAnswer(c.PROC, id, { number: N, result: 'comments', date: '2026-12-01' }, file()), /Tick what/);
  await vendor(c, id, N, { result: 'comments', deviations: ['price'], comment: 'Price +3%' });
  let s = po(c, id, N);
  assert.equal(s.label, N + '-R01');
  assert.deepEqual(s.revisions.map((r) => r.status), ['superseded', 'draft']);
  assert.equal(s.revisions[1].pc, null); // PC's approval of R00 does not carry over
  // Project Control rejects R01 for payment terms: R02 for Procurement.
  await send(c, id, N);
  await assert.rejects(c.projects.poReview(c.PC, id, { number: N, result: 'rejected', reason_code: 'PAYMENT' }), /comment is mandatory/);
  await c.projects.poReview(c.PC, id, { number: N, result: 'rejected', reason_code: 'PAYMENT', comment: '30/70 not 100% on delivery' });
  s = po(c, id, N);
  assert.deepEqual(s.revisions.map((r) => r.status), ['superseded', 'rejected', 'draft']);
  await assert.rejects(c.projects.poReview(c.CPO, id, { number: N, result: 'approved' }), /Draft/);
});

test('Vendor refusal, or a "vendor" / "technical" rejection, cancels the PO and sends the package back to RFQ; re-approval continues the same number', async () => {
  const c = setup();
  const { id, L, no } = await project(c);
  const N = 'PO-' + no + '-ELP-VPS';
  await send(c, id, N);
  await assert.rejects(vendor(c, id, N, { result: 'refused', reason_code: 'CAPACITY' }), /comment is mandatory/);
  await vendor(c, id, N, { result: 'refused', reason_code: 'CAPACITY', comment: 'No capacity this quarter' });
  const v = view(c, id);
  assert.equal(po(c, id, N).status, 'cancelled');
  assert.equal(po(c, id, 'PO-' + no + '-ELP-CCS').status, 'cancelled'); // same package: quoted again
  assert.equal(po(c, id, 'PO-' + no + '-GRP-FRP').status, 'draft');
  const q = c.projects.rfqFile(id).packages.ELP;
  assert.equal(q.status, 'cbe');
  assert.equal(q.draft.reopen.by, 'VENDOR');
  assert.equal(c.projects.load(id).step, 'rfq');
  assert.ok(v.length === 3);
  // Re-quoted: item 2 to Evergreen, item 3 stays with CCS (its PO continues as R01).
  await c.projects.saveCbe(c.PROC, id, { code: 'ELP', items: { [L[1]]: { vendor_id: 'CMP-0103', unit_price: 110, currency: 'USD' } }, vendors: { 'CMP-0103': V('EV-1') } });
  await c.projects.uploadOffer(c.PROC, id, { code: 'ELP', vendor_id: 'CMP-0103' }, file());
  await c.projects.submitCbe(c.PROC, id, { code: 'ELP' });
  await c.projects.tbe(c.TECH, id, { code: 'ELP', result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code: 'ELP', result: 'approved' });
  assert.equal(po(c, id, 'PO-' + no + '-ELP-EVG').label, 'PO-' + no + '-ELP-EVG-R00');
  assert.equal(po(c, id, 'PO-' + no + '-ELP-CCS').label, 'PO-' + no + '-ELP-CCS-R01');
  assert.equal(po(c, id, N).status, 'cancelled');
  // Technical reason from the CPO: back to RFQ too.
  const G = 'PO-' + no + '-GRP-FRP';
  await send(c, id, G);
  await c.projects.poReview(c.CPO, id, { number: G, result: 'rejected', reason_code: 'TECHNICAL', comment: 'Wrong pressure class' });
  assert.equal(po(c, id, G).status, 'cancelled');
  assert.equal(c.projects.rfqFile(id).packages.GRP.status, 'cbe');
});

test('Client (PM, per PO): not needed or sent; rejection routed by reason (PO data = new rev, client vendor list = RFQ)', async () => {
  const c = setup();
  const { id, no } = await project(c);
  const N = 'PO-' + no + '-GRP-FRP';
  await approvedAll(c, id, N);
  await assert.rejects(c.projects.poSendToClient(c.PROC, id, { number: N }, null), /Only Project Manager/);
  await c.projects.poSendToClient(c.PM, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-11-30' }, await pdf(c, id, N, 0)).catch((e) => assert.match(e.message, /cannot be before/));
  await c.projects.poSendToClient(c.PM, id, { number: N, sent_date: '2026-11-25', expected_by: '2026-11-30' }, await pdf(c, id, N, 0));
  assert.deepEqual(c.projects.poOverdue(id), [{ po: N + '-R00', kind: 'client', date: '2026-11-30', who: 'PM' }]);
  await assert.rejects(c.projects.poClientAnswer(c.PM, id, { number: N, result: 'approved', date: '2026-12-01' }, null), /Attach the client/);
  await c.projects.poClientAnswer(c.PM, id, { number: N, result: 'rejected', reason_code: 'SITE', date: '2026-12-01', comment: 'Deliver to the new store' });
  let s = po(c, id, N);
  assert.equal(s.label, N + '-R01');
  assert.equal(s.revisions[1].status, 'draft');
  // Full round again, then the client rejects the vendor: package back to RFQ.
  await approvedAll(c, id, N);
  await c.projects.poSendToClient(c.PM, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-05' }, await pdf(c, id, N, 1));
  await c.projects.poClientAnswer(c.PM, id, { number: N, result: 'rejected', reason_code: 'CLIENT_VENDOR_LIST', date: '2026-12-01', comment: 'Not on our list' });
  s = po(c, id, N);
  assert.equal(s.status, 'cancelled');
  assert.equal(s.cancel.by, 'CLIENT');
  // Not needed on another PO: goes to Procurement for the acknowledgement.
  const E = 'PO-' + no + '-ELP-VPS';
  await approvedAll(c, id, E);
  await c.projects.poClientNotNeeded(c.PM, id, { number: E, reason_code: 'BELOW_THRESHOLD' });
  assert.equal(po(c, id, E).status, 'to_ack');
});

test('Signatures with each approval; acknowledgement mandatory -> binding; edit request -> new revision; PM receives each PO; all received -> shipping', async () => {
  const c = setup();
  const { id, no } = await project(c);
  const N = 'PO-' + no + '-GRP-FRP';
  await approvedAll(c, id, N);
  await c.projects.poClientNotNeeded(c.PM, id, { number: N, reason_code: 'NOT_IN_CONTRACT' });
  // Every approval signed the revision automatically (demo signatures); the acknowledgement is still to sign.
  const sig = po(c, id, N).revisions[0].signatures;
  assert.deepEqual(sig.map((g) => [g.side, !!g.date]), [['Vendor (draft accepted)', true], ['Project Control', true], ['CPO', true], ['Vendor acknowledgement', false]]);
  await c.projects.poSendForAck(c.PROC, id, { number: N, sent_date: '2026-12-01', expected_by: '2026-12-05' }, await pdf(c, id, N, 0));
  await assert.rejects(c.projects.poAck(c.PROC, id, { number: N, result: 'acknowledged', date: '2026-12-01' }, null), /Attach the vendor's acknowledgement/);
  await c.projects.poAck(c.PROC, id, { number: N, result: 'edit', date: '2026-12-01', comment: 'Change delivery to 10 weeks' });
  assert.equal(po(c, id, N).label, N + '-R01');
  assert.equal(po(c, id, N).status, 'draft');
  await binding(c, id, N, false);
  assert.equal(po(c, id, N).status, 'binding');
  assert.equal(po(c, id, N).status_label, 'Binding: PM to acknowledge receipt');
  assert.ok(po(c, id, N).revisions[1].signatures.every((g) => g.date), 'all sides signed once acknowledged');
  assert.ok(c.projects.load(id).action_by.includes('PM'));
  // Handover: the PM receives it from Procurement before dealing with the vendor.
  await assert.rejects(c.projects.logRfv(c.PM, id, { number: N, changes: ['price'], date: '2026-12-01', comment: 'x' }, file()), /Acknowledge receipt/);
  await assert.rejects(c.projects.poReceive(c.PROC, id, { number: N }), /Only Project Manager/);
  await c.projects.poReceive(c.PM, id, { number: N, note: 'Received.' });
  await assert.rejects(c.projects.poReceive(c.PM, id, { number: N }), /already received/);
  assert.equal(po(c, id, N).status_label, 'Binding');
  assert.equal(c.projects.load(id).step, 'po');
  await binding(c, id, 'PO-' + no + '-ELP-VPS');
  await binding(c, id, 'PO-' + no + '-ELP-CCS');
  const p = c.projects.load(id);
  assert.equal(p.step, 'shipping');
  assert.deepEqual(p.action_by, []);
  assert.ok(c.projects.history(id).some((e) => e.action === 'pos_all_binding'));
});

test('Request for Variation: PM logs and decides; Procurement drafts the addendum with the signed file; PM approves; attached as -A01', async () => {
  const c = setup();
  const { id, L, no } = await project(c);
  const N = 'PO-' + no + '-ELP-CCS';
  await assert.rejects(c.projects.logRfv(c.PM, id, { number: N, changes: ['price'], date: '2026-12-01', comment: 'x' }, file()), /is "Draft/);
  await binding(c, id, N);
  await assert.rejects(c.projects.logRfv(c.PROC, id, { number: N }, file()), /Only Project Manager/);
  await assert.rejects(c.projects.logRfv(c.PM, id, { number: N, changes: ['item'], date: '2026-12-01', comment: 'x' }, file()), /new PO through RFQ/);
  await assert.rejects(c.projects.logRfv(c.PM, id, { number: N, changes: ['price'], date: '2026-12-01', comment: 'x' }, null), /Attach the vendor's request/);
  await c.projects.logRfv(c.PM, id, { number: N, changes: ['price'], date: '2026-12-01', comment: 'Copper price up' }, file('rfv.pdf'));
  await assert.rejects(c.projects.logRfv(c.PM, id, { number: N, changes: ['price'], date: '2026-12-01', comment: 'again' }, file()), /already open/);
  await c.projects.rfvDecision(c.PM, id, { number: N, rfv: 1, result: 'refused', reason_code: 'NOT_JUSTIFIED', comment: 'Fixed price PO' });
  await c.projects.logRfv(c.PM, id, { number: N, changes: ['price', 'quantity'], date: '2026-12-01', comment: 'Copper and +20 m' }, file('rfv2.pdf'));
  await c.projects.rfvDecision(c.PM, id, { number: N, rfv: 2, result: 'to_procurement' });
  assert.deepEqual(c.projects.load(id).action_by.includes('PROC'), true);
  await assert.rejects(c.projects.saveAddendum(c.PROC, id, { number: N, rfv: 2, terms: { incoterm: 'FCA' } }), /not about incoterm/);
  await c.projects.saveAddendum(c.PROC, id, { number: N, rfv: 2, lines: { [L[2]]: { unit_price: 2.2, qty: 120 } } });
  await assert.rejects(c.projects.submitAddendum(c.PROC, id, { number: N, rfv: 2 }, null), /signed by the vendor/);
  await c.projects.submitAddendum(c.PROC, id, { number: N, rfv: 2 }, file('addendum.pdf'));
  await c.projects.addendumDecision(c.PM, id, { number: N, rfv: 2, result: 'returned', comment: 'Qty is 110 m' });
  await c.projects.saveAddendum(c.PROC, id, { number: N, rfv: 2, lines: { [L[2]]: { qty: 110 } } });
  await c.projects.submitAddendum(c.PROC, id, { number: N, rfv: 2 }, file('addendum2.pdf'));
  const a = await c.projects.addendumDecision(c.PM, id, { number: N, rfv: 2, result: 'approved' });
  assert.equal(a.label, N + '-R00-A01');
  assert.deepEqual(a.value_before, { USD: 200 });
  assert.deepEqual(a.value_after, { USD: 242 });
  const s = po(c, id, N);
  assert.equal(s.effective.lines[0].qty, 110);
  assert.equal(s.revisions[0].lines[0].qty, 100); // the binding revision itself is unchanged
});
