'use strict';
// Rule tests for Stage 8 (PO issue & vendor acknowledgement). See docs/stage-08-issue.md.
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

async function quote(c, id, code, lid, vendor, price) {
  await c.projects.saveCbe(c.PROC, id, { code, items: { [lid]: { vendor_id: vendor, unit_price: price, currency: 'USD' } }, vendors: { [vendor]: V(code + '-' + vendor) }, fx: [] });
  await c.projects.uploadOffer(c.PROC, id, { code, vendor_id: vendor }, file(code + '.pdf'));
  await c.projects.submitCbe(c.PROC, id, { code });
  await c.projects.tbe(c.TECH, id, { code, result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code, result: 'approved' });
}
// PM releases the PO, it goes through Project Control and the CPO, client approval not needed.
async function release(c, id) {
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  await c.projects.poDecision(c.PC, id, { result: 'approved' });
  await c.projects.poDecision(c.CPO, id, { result: 'approved' });
  await c.projects.clientNotNeeded(c.PM, id, { reason_code: 'NOT_IN_CONTRACT' });
}
// GRP (item 1) from FRP Pipes; ELP (item 2) and CBL (item 3) both from Volt Power Systems.
async function released(c) {
  const p = await c.projects.open(c.PM, await awarded(c, { lines: LINES }));
  const L = c.projects.load(p.id).items.map((l) => l.line_id);
  await c.projects.savePackages(c.PM, p.id, { assign: { [L[0]]: 'GRP', [L[1]]: 'ELP', [L[2]]: 'CBL' } });
  await c.projects.releasePackages(c.PM, p.id);
  await c.projects.acknowledge(c.PROC, p.id);
  await quote(c, p.id, 'GRP', L[0], 'CMP-0101', 4);
  await quote(c, p.id, 'ELP', L[1], 'CMP-0105', 100);
  await quote(c, p.id, 'CBL', L[2], 'CMP-0105', 2);
  await release(c, p.id);
  return { id: p.id, L, no: p.id.replace('PRJ-', '') };
}
const vpos = (c, id) => c.projects.vpoView(c.projects.load(id));
const find = (c, id, label) => vpos(c, id).find((x) => x.label === label);
const pdf = async (c, id, number, rev = 0) => ({ originalname: number + '.pdf', buffer: await c.projects.vendorPoPdf(id, number, rev) });
async function issue(c, id, number, rev = 0, extra = {}) {
  return c.projects.issueVendorPo(c.PROC, id, { number, rev, issue_date: '2026-12-01', expected_by: '2026-12-05', ...extra }, await pdf(c, id, number, rev));
}
const ack = (c, id, number, d, rev = 0) => c.projects.vendorAck(c.PROC, id, { number, rev, date: '2026-12-01', ...d }, file('vendor-answer.pdf'));

test('Release makes one PO per vendor: only its items, numbered by vendor code and packages', async () => {
  const c = setup();
  const { id, L, no } = await released(c);
  const v = vpos(c, id);
  assert.deepEqual(v.map((x) => x.label).sort(), ['PO-' + no + '-FRP-GRP Rev 00', 'PO-' + no + '-VPS-ELP+CBL Rev 00'].sort());
  const vps = v.find((x) => x.vendor_id === 'CMP-0105');
  assert.deepEqual(vps.lines.map((l) => l.line_id).sort(), [L[1], L[2]].sort());
  assert.deepEqual(vps.totals, { USD: 300 });
  assert.equal(vps.status, 'to_issue');
  const p = c.projects.load(id);
  assert.equal(p.step, 'ready_for_issue');
  assert.deepEqual(p.action_by, ['PROC']);
  assert.ok(c.projects.allowedActions(p, c.PROC).includes('issue_vendor_po'));
});

test('Issue: the signed PDF of this vendor PO is required, dates are checked, then overdue after the expected date', async () => {
  const c = setup();
  const { id, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await assert.rejects(c.projects.issueVendorPo(c.PROC, id, { number: FRP, rev: 0, issue_date: '2026-12-01', expected_by: '2026-12-05' }, null), /Upload the PO PDF/);
  await assert.rejects(c.projects.issueVendorPo(c.PROC, id, { number: FRP, rev: 0, issue_date: '2026-12-01', expected_by: '2026-12-05' }, await pdf(c, id, VPS)), /This file is PO-.*VPS-ELP\+CBL Rev 00, not PO-.*FRP-GRP Rev 00/);
  await assert.rejects(issue(c, id, FRP, 0, { issue_date: '2026-12-09' }), /future/);
  await assert.rejects(issue(c, id, FRP, 0, { expected_by: '2026-11-20' }), /cannot be before/);
  await assert.rejects(c.projects.issueVendorPo(c.PM, id, { number: FRP, rev: 0 }, null), /Only Procurement/);
  await issue(c, id, FRP);
  assert.equal(find(c, id, FRP + ' Rev 00').status, 'issued');
  assert.equal(find(c, id, FRP + ' Rev 00').issue.ref_check, 'matched');
  assert.equal(find(c, id, FRP + ' Rev 00').overdue, false);
  c.clock.now = new Date('2026-12-06T09:00:00Z');
  assert.equal(find(c, id, FRP + ' Rev 00').overdue, true);
  assert.equal(c.projects.summary(c.projects.load(id)).vpo.overdue, 1);
});

test('Accepted makes the vendor PO binding; when all are binding the project moves to handover', async () => {
  const c = setup();
  const { id, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await issue(c, id, FRP);
  await issue(c, id, VPS);
  await assert.rejects(c.projects.vendorAck(c.PROC, id, { number: FRP, rev: 0, result: 'accepted', date: '2026-12-01' }, null), /Attach the vendor's answer/);
  await assert.rejects(ack(c, id, FRP, { result: 'accepted', date: '2026-11-30' }), /before the PO was issued/);
  await ack(c, id, FRP, { result: 'accepted' });
  assert.equal(find(c, id, FRP + ' Rev 00').status, 'binding');
  assert.equal(c.projects.load(id).step, 'ready_for_issue');
  assert.deepEqual(c.projects.summary(c.projects.load(id)).vpo.binding, 1);
  await ack(c, id, VPS, { result: 'accepted' });
  assert.equal(c.projects.load(id).step, 'handover');
  assert.deepEqual(c.projects.load(id).action_by, ['PM']); // Stage 9: the Project Manager acknowledges
});

test('Deviations: item / model goes to Technical first, then the Project Manager decides on all', async () => {
  const c = setup();
  const { id, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await issue(c, id, FRP);
  await issue(c, id, VPS);
  await assert.rejects(ack(c, id, FRP, { result: 'deviations', comment: 'x' }), /Tick what deviates/);
  await assert.rejects(ack(c, id, FRP, { result: 'deviations', deviations: ['delivery'] }), /Describe the deviations/);
  // delivery only: straight to the Project Manager
  await ack(c, id, FRP, { result: 'deviations', deviations: ['delivery'], comment: '12 weeks instead of 8' });
  assert.equal(find(c, id, FRP + ' Rev 00').status, 'pm');
  // item / model: Technical first
  await ack(c, id, VPS, { result: 'deviations', deviations: ['item', 'price'], comment: 'Other cable brand, +3%' });
  assert.equal(find(c, id, VPS + ' Rev 00').status, 'tech');
  assert.deepEqual(c.projects.load(id).action_by.sort(), ['PM', 'TECH']);
  await assert.rejects(c.projects.vendorPm(c.PM, id, { number: VPS, rev: 0, result: 'accepted' }), /Deviations: Technical review/);
  await assert.rejects(c.projects.vendorTech(c.TECH, id, { number: VPS, rev: 0, result: 'not_accepted' }), /comment is mandatory/);
  await c.projects.vendorTech(c.TECH, id, { number: VPS, rev: 0, result: 'not_accepted', comment: 'Brand not on the approved list' });
  assert.equal(find(c, id, VPS + ' Rev 00').status, 'pm');
  await assert.rejects(c.projects.vendorPm(c.PM, id, { number: VPS, rev: 0, result: 'accepted' }), /Technical did not accept/);
  // PM accepts the delivery deviation: binding, deviations stay recorded
  await c.projects.vendorPm(c.PM, id, { number: FRP, rev: 0, result: 'accepted' });
  const f = find(c, id, FRP + ' Rev 00');
  assert.equal(f.status, 'binding');
  assert.deepEqual(f.ack.deviations, ['delivery']);
});

test('Vendor rejects: its PO is cancelled, only its packages go back to RFQ; the re-quoted vendor gets a new PO, the others stay', async () => {
  const c = setup();
  const { id, L, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await issue(c, id, FRP);
  await issue(c, id, VPS);
  await ack(c, id, FRP, { result: 'accepted' });
  await assert.rejects(ack(c, id, VPS, { result: 'rejected', reason_code: 'NOPE', comment: 'x' }), /reason/);
  await ack(c, id, VPS, { result: 'rejected', reason_code: 'CAPACITY', comment: 'No cable in stock before March' });
  assert.equal(find(c, id, VPS + ' Rev 00').status, 'cancelled');
  assert.equal(find(c, id, FRP + ' Rev 00').status, 'binding');
  let p = c.projects.load(id);
  assert.equal(p.step, 'rfq');
  const r = c.projects.rfqFile(id);
  assert.equal(r.packages.GRP.status, 'approved');
  for (const code of ['ELP', 'CBL']) {
    assert.equal(r.packages[code].status, 'cbe');
    assert.equal(r.packages[code].rev, 1);
    assert.equal(r.packages[code].draft.reopen.vendor_po, VPS + ' Rev 00');
  }
  // ELP stays with Volt Power Systems (new price), CBL goes to Cairo Cables & Switchgear
  const requote = async (code, lid, vendor, price) => {
    await c.projects.saveCbe(c.PROC, id, { code, items: { [lid]: { vendor_id: vendor, unit_price: price, currency: 'USD' } }, vendors: { [vendor]: V(code + '-R1') }, fx: [] });
    await c.projects.uploadOffer(c.PROC, id, { code, vendor_id: vendor }, file(code + '-r1.pdf'));
    await c.projects.submitCbe(c.PROC, id, { code });
    await c.projects.tbe(c.TECH, id, { code, result: 'accepted' });
    await c.projects.pmDecision(c.PM, id, { code, result: 'approved' });
  };
  await requote('ELP', L[1], 'CMP-0105', 104);
  await requote('CBL', L[2], 'CMP-0104', 2.1);
  // Project PO Rev 01: GRP is on a binding vendor PO, so it cannot be sent back to RFQ from here
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  await assert.rejects(c.projects.poDecision(c.PC, id, { result: 'rejected', reason_code: 'PRICE', comment: 'x', packages: ['GRP'] }), /already on vendor PO/);
  await c.projects.poDecision(c.PC, id, { result: 'approved' });
  await c.projects.poDecision(c.CPO, id, { result: 'approved' });
  await c.projects.clientNotNeeded(c.PM, id, { reason_code: 'NOT_IN_CONTRACT' });
  const labels = vpos(c, id).map((x) => x.label + ' ' + x.status);
  assert.deepEqual(labels, [FRP + ' Rev 00 binding', VPS + ' Rev 00 cancelled', 'PO-' + no + '-VPS-ELP Rev 00 to_issue', 'PO-' + no + '-CCS-CBL Rev 00 to_issue']);
  assert.equal(find(c, id, 'PO-' + no + '-CCS-CBL Rev 00').from_po.rev, 1);
  assert.deepEqual(find(c, id, 'PO-' + no + '-CCS-CBL Rev 00').replaces, [VPS + ' Rev 00']);
  p = c.projects.load(id);
  assert.equal(p.step, 'ready_for_issue');
});

test('Same vendor and packages again: same number, next revision; a project PO in approval is withdrawn', async () => {
  const c = setup();
  const { id, L, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await issue(c, id, FRP);
  await issue(c, id, VPS);
  await ack(c, id, FRP, { result: 'rejected', reason_code: 'PRICE', comment: 'Offer expired' });
  await quote(c, id, 'GRP', L[0], 'CMP-0101', 4.4);
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  // While PO Rev 01 is with Project Control, Volt Power Systems sends deviations; the PM does not accept them
  await ack(c, id, VPS, { result: 'deviations', deviations: ['payment'], comment: '50% advance' });
  await c.projects.vendorPm(c.PM, id, { number: VPS, rev: 0, result: 'not_accepted', comment: 'Advance not acceptable' });
  assert.equal(find(c, id, VPS + ' Rev 00').status, 'cancelled');
  const po = c.projects.poView(c.projects.load(id));
  assert.equal(po.current.status, 'withdrawn');
  assert.equal(c.projects.load(id).step, 'rfq');
  await quote(c, id, 'ELP', L[1], 'CMP-0105', 100);
  await quote(c, id, 'CBL', L[2], 'CMP-0105', 2);
  await release(c, id);
  assert.deepEqual(vpos(c, id).map((x) => x.label + ' ' + x.status), [FRP + ' Rev 00 cancelled', VPS + ' Rev 00 cancelled', FRP + ' Rev 01 to_issue', VPS + ' Rev 01 to_issue']);
  assert.equal(c.projects.poView(c.projects.load(id)).current.rev, 2);
});

test('The vendor\'s file is required when it accepts (with or without deviations), optional when it rejects', async () => {
  const c = setup();
  const { id, no } = await released(c);
  const FRP = 'PO-' + no + '-FRP-GRP';
  const VPS = 'PO-' + no + '-VPS-ELP+CBL';
  await issue(c, id, FRP);
  await issue(c, id, VPS);
  await assert.rejects(c.projects.vendorAck(c.PROC, id, { number: VPS, rev: 0, result: 'deviations', deviations: ['delivery'], comment: 'x', date: '2026-12-01' }, null), /required when the vendor accepts/);
  await c.projects.vendorAck(c.PROC, id, { number: FRP, rev: 0, result: 'rejected', reason_code: 'PRICE', comment: 'Rejected by phone', date: '2026-12-01' }, null);
  const f = find(c, id, FRP + ' Rev 00');
  assert.equal(f.status, 'cancelled');
  assert.equal(f.ack.doc_id, null);
});
