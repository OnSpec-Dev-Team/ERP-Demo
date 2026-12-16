'use strict';
// Rule tests for Stage 5 (PO / Contract) and Stage 6 (PO approvals). See docs/stage-05-po.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');

const LINES = [
  { item_no: '1', description: 'GRP pipe DN300', discipline: 'piping', unit: 'm', qty: 10 },
  { item_no: '2', description: 'MCC panel', discipline: 'electrical', unit: 'nos', qty: 1 },
];
const PAY = { plan: [{ pct: 100, trigger: 'delivery', days: 30, method: 'transfer' }], guarantee: 'none' };
const V = (ref) => ({ offer_ref: ref, offer_date: '2026-11-30', delivery: { qty: 8, unit: 'weeks', from: 'po_ack' }, payment_terms: PAY, incoterm: 'DAP', origin: 'Egypt', validity: '2027-01-31' });
const FIELDS = { type: 'po', site: 'SITE-WTP', care_of: 'SITE_MGR', client_contract_no: 'NWA-C-2026-77', vat: 'VAT14' };

// Two packages (GRP: item 1, ELP: item 2) taken through Stage 4 to approval.
async function approve(c, id, code, lid, vendor, price, currency = 'USD') {
  await c.projects.saveCbe(c.PROC, id, { code, items: { [lid]: { vendor_id: vendor, unit_price: price, currency } }, vendors: { [vendor]: V(code + '-1') }, fx: currency === 'EUR' ? [{ from: 'EUR', rate: 1.1 }] : [] });
  await c.projects.uploadOffer(c.PROC, id, { code, vendor_id: vendor }, file(code + '.pdf'));
  await c.projects.submitCbe(c.PROC, id, { code });
  await c.projects.tbe(c.TECH, id, { code, result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code, result: 'approved' });
}
async function readyForPo(c) {
  const p = await c.projects.open(c.PM, await awarded(c, { lines: LINES }));
  const L = c.projects.load(p.id).items.map((l) => l.line_id);
  await c.projects.savePackages(c.PM, p.id, { assign: { [L[0]]: 'GRP', [L[1]]: 'ELP' } });
  await c.projects.releasePackages(c.PM, p.id);
  await c.projects.acknowledge(c.PROC, p.id);
  await approve(c, p.id, 'GRP', L[0], 'CMP-0101', 4);
  await approve(c, p.id, 'ELP', L[1], 'CMP-0105', 100, 'EUR');
  return { id: p.id, L };
}
const cur = (c, id) => c.projects.poView(c.projects.load(id)).current;

test('Last package approved → PM releases one PO for the whole project, built from the approved CBE', async () => {
  const c = setup();
  const { id } = await readyForPo(c);
  let p = c.projects.load(id);
  assert.equal(p.step, 'ready_for_po');
  assert.deepEqual(p.action_by, ['PM']);
  assert.ok(c.projects.allowedActions(p, c.PM).includes('release_po'));
  await assert.rejects(c.projects.releasePo(c.PROC, id), /Only Project Manager/);
  await c.projects.releasePo(c.PM, id);
  p = c.projects.load(id);
  assert.equal(p.step, 'po');
  assert.deepEqual(p.action_by, ['PROC']);
  const po = c.projects.poView(p);
  assert.equal(po.number, 'PO-' + id + '-01');
  assert.equal(po.current.label, 'PO-' + id + '-01 Rev 00');
  assert.deepEqual(po.current.lines.map((l) => [l.package, l.vendor_id, l.unit_price, l.currency, l.cost]), [['GRP', 'CMP-0101', 4, 'USD', 40], ['ELP', 'CMP-0105', 100, 'EUR', 110]]);
  assert.equal(po.current.totals.cost, 150);
  assert.deepEqual(Object.keys(po.current.source), ['GRP', 'ELP'].filter((x) => po.current.source[x]));
  assert.equal(po.current.vendors.length, 2);
  await assert.rejects(c.projects.releasePo(c.PM, id), /every package is approved/);
});

test('Procurement completes the PO data from the lists, then sends it to Project Control', async () => {
  const c = setup();
  const { id } = await readyForPo(c);
  await c.projects.releasePo(c.PM, id);
  await assert.rejects(c.projects.submitPo(c.PROC, id), /Cannot send to Project Control yet: PO type, delivery site, care-of party, client contract no., VAT missing/);
  await assert.rejects(c.projects.savePo(c.PROC, id, { site: 'MOON' }), /Pick the delivery site from the list/);
  await assert.rejects(c.projects.savePo(c.PM, id, FIELDS), /Only Procurement/);
  await c.projects.savePo(c.PROC, id, { type: 'po', site: 'SITE-WTP' });
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  assert.equal(cur(c, id).status, 'pc');
  assert.deepEqual(c.projects.load(id).action_by, ['PC']);
  await assert.rejects(c.projects.savePo(c.PROC, id, FIELDS), /Project Control approval/);
});

test('Project Control approves → CPO approves → waiting for client approval; notes are optional', async () => {
  const c = setup();
  const { id } = await readyForPo(c);
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  await assert.rejects(c.projects.poDecision(c.CPO, id, { result: 'approved' }), /Project Control approval/);
  await assert.rejects(c.projects.poDecision(c.PM, id, { result: 'approved' }), /Only Project Control or the CPO/);
  await c.projects.poDecision(c.PC, id, { result: 'approved', comment: 'Within budget' });
  assert.deepEqual(c.projects.load(id).action_by, ['CPO']);
  await c.projects.poDecision(c.CPO, id, { result: 'approved' });
  const p = c.projects.load(id);
  assert.equal(p.step, 'client_approval');
  assert.deepEqual(p.action_by, ['PM']);
  const r = cur(c, id);
  assert.equal(r.status, 'approved');
  assert.deepEqual([r.pc.result, r.pc.comment, r.cpo.result], ['approved', 'Within budget', 'approved']);
});

test('PO-data rejection: reason + comment required; Procurement edits Rev 01, which goes to Project Control again', async () => {
  const c = setup();
  const { id } = await readyForPo(c);
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  await c.projects.poDecision(c.PC, id, { result: 'approved' });
  await assert.rejects(c.projects.poDecision(c.CPO, id, { result: 'rejected', reason_code: 'VAT' }), /comment is mandatory/);
  await assert.rejects(c.projects.poDecision(c.CPO, id, { result: 'rejected', reason_code: 'NOPE', comment: 'x' }), /reason/i);
  await c.projects.poDecision(c.CPO, id, { result: 'rejected', reason_code: 'VAT', comment: 'Client is VAT exempt' });
  const po = c.projects.poView(c.projects.load(id));
  assert.deepEqual(po.revisions.map((r) => r.label + ' ' + r.status), ['PO-' + id + '-01 Rev 00 rejected', 'PO-' + id + '-01 Rev 01 proc']);
  assert.deepEqual([po.revisions[0].pc.result, po.revisions[0].cpo.reason_code, po.revisions[0].cpo.route], ['approved', 'VAT', 'po']);
  assert.equal(po.current.edit_of, 0);
  assert.equal(po.current.fields.vat, 'VAT14');
  assert.equal(po.current.pc, null);
  await c.projects.savePo(c.PROC, id, { vat: 'EXEMPT' });
  await c.projects.submitPo(c.PROC, id);
  assert.deepEqual(c.projects.load(id).action_by, ['PC']);
});

test('Package rejection: only the ticked packages go back through Procurement → Technical → PM; then PO Rev 01', async () => {
  const c = setup();
  const { id, L } = await readyForPo(c);
  await c.projects.releasePo(c.PM, id);
  await c.projects.savePo(c.PROC, id, FIELDS);
  await c.projects.submitPo(c.PROC, id);
  await assert.rejects(c.projects.poDecision(c.PC, id, { result: 'rejected', reason_code: 'PRICE', comment: 'Over budget' }), /Tick the package/);
  await assert.rejects(c.projects.poDecision(c.PC, id, { result: 'rejected', reason_code: 'CLIENT_VENDOR_LIST', comment: 'x', packages: ['ELP'] }), /client reason/);
  await c.projects.poDecision(c.PC, id, { result: 'rejected', reason_code: 'PRICE', comment: 'ELP over budget', packages: ['ELP'] });
  let p = c.projects.load(id);
  assert.equal(p.step, 'rfq');
  const R = Object.fromEntries(c.projects.rfqView(p).map((q) => [q.code, q]));
  assert.equal(R.GRP.status, 'approved');
  assert.equal(R.ELP.status, 'cbe');
  assert.equal(R.ELP.rev, 1);
  assert.deepEqual([R.ELP.draft.reopen.by, R.ELP.draft.reopen.reason_code, R.ELP.draft.reopen.po_rev], ['PC', 'PRICE', 0]);
  // ELP Rev 1 at a lower price, through Technical and PM again.
  await c.projects.saveCbe(c.PROC, id, { code: 'ELP', items: { [L[1]]: { unit_price: 90 } } });
  await c.projects.submitCbe(c.PROC, id, { code: 'ELP' });
  const rev1 = c.projects.rfqView(c.projects.load(id)).find((q) => q.code === 'ELP').revisions[1];
  assert.equal(rev1.reopen.comment, 'ELP over budget');
  await c.projects.tbe(c.TECH, id, { code: 'ELP', result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code: 'ELP', result: 'approved' });
  assert.equal(c.projects.load(id).step, 'ready_for_po');
  await c.projects.releasePo(c.PM, id);
  const po = c.projects.poView(c.projects.load(id));
  assert.deepEqual(po.revisions.map((r) => r.rev + ' ' + r.status), ['0 rejected', '1 proc']);
  assert.deepEqual(po.current.source.ELP.cbe_rev, 1);
  assert.equal(po.current.totals.cost, 139);
  assert.equal(po.current.fields.site, 'SITE-WTP');
});

test('CPO sees all projects read-only, no tenders; nothing moves while on hold', async () => {
  const c = setup();
  const { id } = await readyForPo(c);
  const p = c.projects.load(id);
  assert.ok(p.visible_to.includes('CPO'));
  assert.deepEqual(c.projects.allowedActions(p, c.CPO), []);
  await c.projects.hold(c.PM, id, { reason_code: c.projects.master.reasons.project_hold[0].code, note: 'wait' });
  await assert.rejects(c.projects.releasePo(c.PM, id), /on_hold/);
});
