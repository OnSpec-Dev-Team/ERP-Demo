'use strict';
// Rule tests for Stage 7 (Client approval). See docs/stage-07-client.md.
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
// The PO PDF the Project Manager downloads (Download PDF), as an upload.
const poFile = async (c, id, rev = null) => ({ originalname: 'PO-signed.pdf', mimetype: 'application/pdf', buffer: await c.projects.poPdf(id, rev) });
const send = async (c, id, d) => c.projects.sendToClient(c.PM, id, d, await poFile(c, id));

// A PO approved by Project Control and the CPO: at client approval, with the Project Manager.
async function atClient(c) {
  const x = await readyForPo(c);
  await c.projects.releasePo(c.PM, x.id);
  await c.projects.savePo(c.PROC, x.id, FIELDS);
  await c.projects.submitPo(c.PROC, x.id);
  await c.projects.poDecision(c.PC, x.id, { result: 'approved' });
  await c.projects.poDecision(c.CPO, x.id, { result: 'approved' });
  return x;
}

test('After the CPO, the Project Manager decides: client approval not needed (reason) → ready for PO issue', async () => {
  const c = setup();
  const { id } = await atClient(c);
  let p = c.projects.load(id);
  assert.equal(p.step, 'client_approval');
  assert.deepEqual(p.action_by, ['PM']);
  assert.deepEqual(c.projects.allowedActions(p, c.PM).filter((a) => /client/.test(a)), ['client_not_needed', 'send_to_client']);
  await assert.rejects(c.projects.clientNotNeeded(c.PROC, id, { reason_code: 'NOT_IN_CONTRACT' }), /Only Project Manager/);
  await assert.rejects(c.projects.clientNotNeeded(c.PM, id, { reason_code: 'NOPE' }), /reason/i);
  await c.projects.clientNotNeeded(c.PM, id, { reason_code: 'NOT_IN_CONTRACT' });
  p = c.projects.load(id);
  assert.equal(p.step, 'ready_for_issue');
  assert.deepEqual([cur(c, id).status, cur(c, id).client.needed, cur(c, id).client.reason_code], ['released', false, 'NOT_IN_CONTRACT']);
});

test('Send to client: dates checked, the PO PDF of that revision is generated and kept; overdue after the expected date', async () => {
  const c = setup();
  const { id } = await atClient(c);
  await assert.rejects(send(c, id, { sent_date: '2026-12-05', expected_by: '2026-12-10' }), /future/);
  await assert.rejects(send(c, id, { sent_date: '2026-11-30', expected_by: '2026-11-20' }), /before the sent date/);
  await assert.rejects(send(c, id, { sent_date: '' , expected_by: '2026-12-10' }), /Sent date: pick a date/);
  await assert.rejects(c.projects.sendToClient(c.PM, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' }), /Upload the PO PDF/);
  await assert.rejects(c.projects.sendToClient(c.PM, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' }, file('letter.docx')), /must be a PDF/);
  await send(c, id, { sent_date: '2026-11-30', expected_by: '2026-12-07', note: 'By email' });
  const r = cur(c, id);
  assert.equal(r.status, 'client');
  assert.deepEqual([r.client.sent_date, r.client.expected_by, r.client.note], ['2026-11-30', '2026-12-07', 'By email']);
  const d = c.projects.pdocs(id).find((x) => x.id === r.client.doc_id);
  assert.deepEqual([d.type, d.po_rev, d.name, d.ref, d.ref_check, r.client.ref_check], ['po_pdf', 0, 'PO-signed.pdf', 'PO-' + id + '-01 Rev 00', 'matched', 'matched']);
  const pdf = c.store.readFile ? null : require('fs').readFileSync(c.store.p(c.projects.f(id, 'documents/' + d.file)));
  if (pdf) assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
  assert.equal(c.projects.summary(c.projects.load(id)).po.overdue, false);
  c.clock.now = new Date('2026-12-09T09:00:00Z');
  assert.equal(c.projects.summary(c.projects.load(id)).po.overdue, true);
  assert.deepEqual(c.projects.allowedActions(c.projects.load(id), c.PM).filter((a) => /client/.test(a)), ['client_answer']);
});

test('Client answer: file and date required; approved (with comments) → ready for PO issue', async () => {
  const c = setup();
  const { id } = await atClient(c);
  await send(c, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' });
  await assert.rejects(c.projects.clientAnswer(c.PM, id, { result: 'approved', date: '2026-12-01' }), /Attach the client/);
  await assert.rejects(c.projects.clientAnswer(c.PM, id, { result: 'approved', date: '2026-11-20' }, file('a.pdf')), /before the PO was sent/);
  await assert.rejects(c.projects.clientAnswer(c.PM, id, { result: 'approved_comments', date: '2026-12-01' }, file('a.pdf')), /client's comments/);
  await c.projects.clientAnswer(c.PM, id, { result: 'approved_comments', date: '2026-12-01', comment: 'Send datasheets with delivery' }, file('client-ok.pdf'));
  const r = cur(c, id);
  assert.deepEqual([r.status, r.client.answer.result, r.client.answer.comment], ['released', 'approved_comments', 'Send datasheets with delivery']);
  assert.equal(c.projects.pdocs(id).find((x) => x.id === r.client.answer.doc_id).type, 'client_answer');
  assert.equal(c.projects.load(id).step, 'ready_for_issue');
});

test('Client rejection: vendor not on the client list → ticked packages back to RFQ; then Project Control → CPO → client again', async () => {
  const c = setup();
  const { id, L } = await atClient(c);
  await send(c, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' });
  await assert.rejects(c.projects.poDecision(c.PC, id, { result: 'rejected', reason_code: 'CLIENT_VENDOR_LIST', comment: 'x', packages: ['ELP'] }), /no PO in progress/);
  await assert.rejects(c.projects.clientAnswer(c.PM, id, { result: 'rejected', date: '2026-12-01', reason_code: 'CLIENT_VENDOR_LIST', comment: 'Volt not approved' }, file('rej.pdf')), /Tick the package/);
  // A rejection can be recorded without the client's file (e.g. told by phone)
  await c.projects.clientAnswer(c.PM, id, { result: 'rejected', date: '2026-12-01', reason_code: 'CLIENT_VENDOR_LIST', comment: 'Volt Power not on our list', packages: ['ELP'] });
  let p = c.projects.load(id);
  assert.equal(p.step, 'rfq');
  const elp = c.projects.rfqView(p).find((q) => q.code === 'ELP');
  assert.deepEqual([elp.status, elp.draft.reopen.by, elp.draft.reopen.reason_code], ['cbe', 'CLIENT', 'CLIENT_VENDOR_LIST']);
  assert.deepEqual([cur(c, id).status, cur(c, id).client.answer.route], ['rejected', 'rfq']);
  // Another vendor for ELP, through Technical and the Project Manager, then the whole PO cycle again.
  await c.projects.saveCbe(c.PROC, id, { code: 'ELP', items: { [L[1]]: { vendor_id: 'CMP-0104', unit_price: 95, currency: 'USD' } }, vendors: { 'CMP-0104': V('CCS-1') } });
  await c.projects.uploadOffer(c.PROC, id, { code: 'ELP', vendor_id: 'CMP-0104' }, file('ccs.pdf'));
  await c.projects.submitCbe(c.PROC, id, { code: 'ELP' });
  await c.projects.tbe(c.TECH, id, { code: 'ELP', result: 'accepted' });
  await c.projects.pmDecision(c.PM, id, { code: 'ELP', result: 'approved' });
  await c.projects.releasePo(c.PM, id);
  await c.projects.submitPo(c.PROC, id);
  await c.projects.poDecision(c.PC, id, { result: 'approved' });
  await c.projects.poDecision(c.CPO, id, { result: 'approved' });
  p = c.projects.load(id);
  assert.equal(p.step, 'client_approval');
  assert.equal(cur(c, id).rev, 1);
  assert.equal(cur(c, id).client, null);
});

test('Client rejection for PO data → Procurement edits Rev 01 → Project Control again', async () => {
  const c = setup();
  const { id } = await atClient(c);
  await send(c, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' });
  await c.projects.clientAnswer(c.PM, id, { result: 'rejected', date: '2026-12-01', reason_code: 'SITE', comment: 'Deliver to our central store' }, file('rej.pdf'));
  const po = c.projects.poView(c.projects.load(id));
  assert.deepEqual(po.revisions.map((r) => r.rev + ' ' + r.status), ['0 rejected', '1 proc']);
  assert.deepEqual([po.revisions[0].client.answer.reason_code, po.revisions[0].client.answer.route], ['SITE', 'po']);
  assert.equal(po.current.client, null);
  assert.equal(c.projects.load(id).step, 'po');
  await c.projects.savePo(c.PROC, id, { site: 'STORE-CAI' });
  await c.projects.submitPo(c.PROC, id);
  assert.deepEqual(c.projects.load(id).action_by, ['PC']);
});

test('PO PDF can be exported for any revision', async () => {
  const c = setup();
  const { id } = await atClient(c);
  const buf = await c.projects.poPdf(id, 0);
  assert.equal(buf.slice(0, 5).toString(), '%PDF-');
  await assert.rejects(c.projects.poPdf(id, 7), /not found/);
});

test('Send to client: the uploaded PO must be this revision (its printed reference is checked); a scan without it is accepted and flagged', async () => {
  const { readRef } = require('../server/workflow/po-pdf');
  const c = setup();
  const { id } = await atClient(c);
  const pdf = await c.projects.poPdf(id, null);
  assert.deepEqual(readRef(pdf), { number: 'PO-' + id + '-01', rev: 0 });
  const other = { originalname: 'x.pdf', buffer: Buffer.from(pdf.toString('latin1').replace('-01/R00', '-01/R03'), 'latin1') };
  await assert.rejects(c.projects.sendToClient(c.PM, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' }, other), /is PO-.* Rev 03, not PO-.* Rev 00/);
  const scan = { originalname: 'scan.pdf', buffer: Buffer.from('%PDF-1.4 scanned stamped copy') };
  await c.projects.sendToClient(c.PM, id, { sent_date: '2026-11-30', expected_by: '2026-12-07' }, scan);
  assert.equal(cur(c, id).client.ref_check, 'not_found');
});
