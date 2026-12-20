'use strict';
// Rule tests for Stage 9 (handover to the Project Manager). See docs/stage-09-handover.md.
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


async function allBinding(c) {
  const r = await released(c);
  const FRP = 'PO-' + r.no + '-FRP-GRP'; const VPS = 'PO-' + r.no + '-VPS-ELP+CBL';
  await issue(c, r.id, FRP); await issue(c, r.id, VPS);
  await ack(c, r.id, FRP, { result: 'accepted' });
  return { ...r, FRP, VPS };
}

test('Handover is automatic: the Project Manager has it as work only once every vendor PO is binding', async () => {
  const c = setup();
  const { id, VPS } = await allBinding(c);
  let p = c.projects.load(id);
  assert.equal(p.step, 'ready_for_issue');
  assert.ok(!c.projects.allowedActions(p, c.PM).includes('ack_handover'));
  await assert.rejects(c.projects.ackHandover(c.PM, id, {}), /not waiting for a handover/);
  await ack(c, id, VPS, { result: 'deviations', deviations: ['delivery'], comment: '10 weeks' });
  await c.projects.vendorPm(c.PM, id, { number: VPS, rev: 0, result: 'accepted' });
  p = c.projects.load(id);
  assert.equal(p.step, 'handover');
  assert.deepEqual(p.action_by, ['PM']);
  assert.ok(c.projects.allowedActions(p, c.PM).includes('ack_handover'));
  for (const u of [c.PROC, c.TECH, c.PC, c.CPO]) assert.ok(!c.projects.allowedActions(p, u).includes('ack_handover'));
});

test('Only the Project Manager acknowledges, once; the binding POs and deviations are kept; then ready for shipping', async () => {
  const c = setup();
  const { id, VPS, FRP } = await allBinding(c);
  await ack(c, id, VPS, { result: 'deviations', deviations: ['delivery'], comment: '10 weeks' });
  await c.projects.vendorPm(c.PM, id, { number: VPS, rev: 0, result: 'accepted' });
  await assert.rejects(c.projects.ackHandover(c.PROC, id, {}), /Only/);
  await assert.rejects(c.projects.ackHandover(c.TECH, id, {}), /Only/);
  const h = await c.projects.ackHandover(c.PM, id, { note: '  Received.  ' });
  assert.equal(h.note, 'Received.');
  assert.equal(h.by, c.PM.id);
  assert.deepEqual(h.vendor_pos.map((x) => x.label).sort(), [FRP + ' Rev 00', VPS + ' Rev 00'].sort());
  assert.deepEqual(h.vendor_pos.find((x) => x.number === VPS).deviations, ['delivery']);
  const p = c.projects.load(id);
  assert.equal(p.step, 'shipping');
  assert.deepEqual(p.action_by, []);
  assert.ok(p.visible_to.includes('PROC') && p.visible_to.includes('TECH'));
  await assert.rejects(c.projects.ackHandover(c.PM, id, {}), /not waiting for a handover/);
  const ev = c.projects.history(id).find((e) => e.action === 'handover_acknowledged');
  assert.equal(ev.count, 2);
});

test('The note is optional', async () => {
  const c = setup();
  const { id, VPS } = await allBinding(c);
  await ack(c, id, VPS, { result: 'accepted' });
  const h = await c.projects.ackHandover(c.PM, id);
  assert.equal(h.note, '');
});
