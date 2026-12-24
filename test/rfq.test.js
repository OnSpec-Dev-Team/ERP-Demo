'use strict';
// Rule tests for Stage 4 (RFQ & evaluation). See docs/stage-04-rfq.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');

const LINES = [
  { item_no: '1', description: 'GRP pipe', discipline: 'piping', unit: 'm', qty: 10 },
  { item_no: '2', description: 'Valve', discipline: 'piping', unit: 'nos', qty: 2 },
];
const PAY_30_70 = { plan: [{ pct: 30, trigger: 'order', days: 0, method: 'transfer' }, { pct: 70, trigger: 'delivery', days: 30, method: 'transfer' }], guarantee: 'apg' };
const VENDOR = (ref) => ({ offer_ref: ref, offer_date: '2026-11-30', delivery: { qty: 8, unit: 'weeks', from: 'po_ack' }, payment_terms: PAY_30_70, incoterm: 'DAP', origin: 'Egypt', validity: '2027-01-31' });

// Awarded → project → one package (GRP, both items) released → Procurement acknowledges.
async function atRfq(c) {
  const p = await c.projects.open(c.PM, await awarded(c, { lines: LINES }));
  await c.projects.releasePackages(c.PM, p.id);
  await c.projects.acknowledge(c.PROC, p.id);
  const L = c.projects.load(p.id).items.map((l) => l.line_id);
  return { id: p.id, L };
}
// Fill the CBE result: item 1 → vendor A (USD), item 2 → vendor B (EUR), offers, rate.
async function fill(c, id, L, price = 4) {
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', items: { [L[0]]: { vendor_id: 'CMP-0101', unit_price: price, currency: 'USD' }, [L[1]]: { vendor_id: 'CMP-0103', unit_price: 10, currency: 'EUR' } },
    vendors: { 'CMP-0101': VENDOR('A-1'), 'CMP-0103': VENDOR('B-7') }, fx: [{ from: 'EUR', rate: 1.1 }] });
  await c.projects.uploadOffer(c.PROC, id, { code: 'GRP', vendor_id: 'CMP-0101' }, file('offerA.pdf'));
  await c.projects.uploadOffer(c.PROC, id, { code: 'GRP', vendor_id: 'CMP-0103' }, file('offerB.pdf'));
}

test('Acknowledging the packages opens one RFQ per package at Rev 0, with Procurement', async () => {
  const c = setup();
  const { id } = await atRfq(c);
  const p = c.projects.load(id);
  assert.equal(p.step, 'rfq');
  assert.deepEqual(p.action_by, ['PROC']);
  const q = c.projects.rfqFile(id).packages.GRP;
  assert.equal(q.status, 'cbe');
  assert.equal(q.rev, 0);
  assert.equal(Object.values(q.draft.items)[0].vendor_id, 'CMP-0101'); // starts from the tender estimate's vendor
});

test('CBE result: items can be split across vendors; send needs every commercial field, rate (offer file optional)', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  await assert.rejects(c.projects.submitCbe(c.PROC, id, { code: 'GRP' }), /no unit price/);
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', items: { [L[1]]: { vendor_id: 'CMP-0103', unit_price: 10, currency: 'EUR' } } });
  await assert.rejects(c.projects.submitCbe(c.PROC, id, { code: 'GRP' }), /offer reference/);
  await assert.rejects(c.projects.saveCbe(c.PROC, id, { code: 'GRP', vendors: { 'CMP-0103': { incoterm: 'XYZ' } } }), /incoterm/);
  await fill(c, id, L);
  await assert.rejects(c.projects.submitCbe(c.TECH, id, { code: 'GRP' }), /Only Procurement/);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  const q = c.projects.rfqView(c.projects.load(id))[0];
  assert.equal(q.status, 'tbe');
  assert.deepEqual(Object.keys(q.revisions[0].vendors).sort(), ['CMP-0101', 'CMP-0103']);
  assert.equal(q.totals.cost, 4 * 10 + 10 * 2 * 1.1); // 62 in the project currency
  assert.deepEqual(c.projects.load(id).action_by, ['TECH']);
});

test('Technical rejects → Rev 1 for Procurement (starts from Rev 0); accepts → PM; PM returns → Rev 2; PM approves → draft POs', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  await fill(c, id, L);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  await assert.rejects(c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'rejected' }), /comment is mandatory/);
  await c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'rejected', comment: 'Valve class must be PN16' });
  let q = c.projects.rfqFile(id).packages.GRP;
  assert.equal(q.status, 'cbe');
  assert.equal(q.rev, 1);
  assert.equal(q.draft.items[L[0]].unit_price, 4); // starts from the last revision
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', items: { [L[1]]: { unit_price: 12 } }, note: 'PN16 valve' });
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  await c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'accepted' }, file('tbe.pdf'));
  assert.deepEqual(c.projects.load(id).action_by, ['PM']);
  await assert.rejects(c.projects.pmDecision(c.PM, id, { code: 'GRP', result: 'returned' }), /comment is mandatory/);
  await c.projects.pmDecision(c.PM, id, { code: 'GRP', result: 'returned', comment: 'Ask vendor A for a shorter delivery' });
  q = c.projects.rfqFile(id).packages.GRP;
  assert.equal(q.rev, 2);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  await c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code: 'GRP', result: 'approved' });
  q = c.projects.rfqFile(id).packages.GRP;
  assert.equal(q.status, 'approved');
  assert.equal(q.revisions.length, 3);
  assert.deepEqual(q.revisions.map((r) => r.tbe.result + '/' + (r.pm ? r.pm.result : '-')), ['rejected/-', 'accepted/returned', 'accepted/approved']);
  const p = c.projects.load(id);
  assert.equal(p.step, 'po');
  assert.deepEqual(p.action_by, ['PROC']); // its draft PO(s) are with Procurement at once
  assert.equal(c.projects.posFile(id).pos.length, new Set(Object.values(q.revisions[2].items).map((x) => x.vendor_id)).size); // one PO per vendor
});

test('PM can reopen packaging at RFQ only until Procurement sends its first CBE result', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  assert.ok(c.projects.allowedActions(c.projects.load(id), c.PM).includes('reopen_packages'));
  await fill(c, id, L);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  assert.ok(!c.projects.allowedActions(c.projects.load(id), c.PM).includes('reopen_packages'));
  await assert.rejects(c.projects.reopenPackages(c.PM, id, { reason_code: 'OTHER', note: 'x' }), /no longer be reopened/);
});

test('Nothing moves while the project is on hold', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  await c.projects.hold(c.PM, id, { reason_code: c.projects.master.reasons.project_hold[0].code, note: 'wait' });
  await assert.rejects(c.projects.saveCbe(c.PROC, id, { code: 'GRP', items: { [L[0]]: { unit_price: 3 } } }), /on_hold/);
});

test('Delivery, payment terms and origin come from the system lists; payments must add up to 100%', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  await fill(c, id, L);
  await assert.rejects(c.projects.saveCbe(c.PROC, id, { code: 'GRP', vendors: { 'CMP-0101': { origin: 'Atlantis' } } }), /country of origin/);
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', vendors: { 'CMP-0101': { payment_terms: { plan: [{ pct: 30, trigger: 'order', days: 0, method: 'transfer' }, { pct: 60, trigger: 'delivery', days: 0, method: 'transfer' }], guarantee: 'apg' } } } });
  await assert.rejects(c.projects.submitCbe(c.PROC, id, { code: 'GRP' }), /add up to 90%/);
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', vendors: { 'CMP-0101': { payment_terms: PAY_30_70, delivery: { qty: 0, unit: 'weeks', from: 'po' } } } });
  await assert.rejects(c.projects.submitCbe(c.PROC, id, { code: 'GRP' }), /whole number/);
  await c.projects.saveCbe(c.PROC, id, { code: 'GRP', vendors: { 'CMP-0101': { delivery: { from: 'ex_stock' } } } });
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  const v = c.projects.rfqFile(id).packages.GRP.revisions[0].vendors['CMP-0101'];
  assert.deepEqual(v.delivery, { qty: null, unit: null, from: 'ex_stock' });
  const { paymentText, deliveryText } = require('../server/workflow/terms');
  assert.equal(paymentText(v.payment_terms), '30% on PO signing (advance) by bank transfer; 70% 30 days after delivery to site by bank transfer · Advance payment guarantee');
  assert.equal(deliveryText({ qty: 8, unit: 'weeks', from: 'po_ack' }), '8 weeks from PO acknowledgement');
});

test('Per item the vendor can offer an alternative: description, make / model and what differs; it is kept in the revision', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  const save = (offered) => c.projects.saveCbe(c.PROC, id, { code: 'GRP', items: { [L[1]]: { offered } } });
  await assert.rejects(save({ as: 'alternative', make_model: 'X1', description: 'Valve', changes: ['size'] }), /same description as the BOQ/);
  await assert.rejects(save({ as: 'alternative', make_model: 'X1', description: 'Valve DN250', changes: [] }), /pick what is different/);
  await assert.rejects(save({ as: 'alternative', make_model: '', description: 'Valve DN250', changes: ['size'] }), /make \/ model/);
  await save({ as: 'alternative', make_model: 'X1', description: 'Valve DN250', changes: ['size', 'bogus'] });
  await fill(c, id, L);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  const rev = c.projects.rfqView(c.projects.load(id)).find((x) => x.code === 'GRP').revisions[0];
  assert.deepEqual(rev.items[L[1]].offered, { as: 'alternative', make_model: 'X1', description: 'Valve DN250', changes: ['size'] });
  // As specified with only a model is kept; as specified with nothing is cleared.
  await c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'rejected', comment: 'DN250 too small' });
  await save({ as: 'specified', make_model: 'X2' });
  assert.equal(c.projects.rfqView(c.projects.load(id))[0].draft.items[L[1]].offered.make_model, 'X2');
  await save(null);
  assert.equal(c.projects.rfqView(c.projects.load(id))[0].draft.items[L[1]].offered, null);
});

test('Traceability: offer and TBE files are tagged with their package, revision and vendor', async () => {
  const c = setup();
  const { id, L } = await atRfq(c);
  await fill(c, id, L);
  await c.projects.submitCbe(c.PROC, id, { code: 'GRP' });
  await c.projects.tbe(c.TECH, id, { code: 'GRP', result: 'rejected', comment: 'Fix' }, file('tbe0.pdf'));
  await c.projects.uploadOffer(c.PROC, id, { code: 'GRP', vendor_id: 'CMP-0101' }, file('offerA-r1.pdf'));
  const docs = c.projects.pdocs(id).map((d) => [d.type, d.name, d.package, d.rev, d.vendor_id || null]);
  assert.deepEqual(docs, [
    ['vendor_offer', 'offerA.pdf', 'GRP', 0, 'CMP-0101'], ['vendor_offer', 'offerB.pdf', 'GRP', 0, 'CMP-0103'],
    ['tbe', 'tbe0.pdf', 'GRP', 0, null], ['vendor_offer', 'offerA-r1.pdf', 'GRP', 1, 'CMP-0101']]);
});
