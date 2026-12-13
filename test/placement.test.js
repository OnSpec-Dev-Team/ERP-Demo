'use strict';
// visible_to / action_by are stored in tender.json and follow every step; each BOQ revision keeps its estimate.
const test = require('node:test');
const assert = require('node:assert');
const { setup, file } = require('./helpers');

test('placement follows two return cycles and every revision keeps its estimate', async () => {
  const c = setup();
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  const place = () => { const x = s.load(t.id); return [x.visible_to.join(','), x.action_by.join(',')]; };
  assert.deepStrictEqual(place(), ['BD,PC', 'BD']);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'], design_in_scope: false } });
  await s.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] });
  const price = async (rev, p) => {
    const ids = s.estimate(t.id, rev).lines.map((l) => l.line_id);
    await s.saveSheet(c.PROC, t.id, { lines: ids.map((line_id) => ({ line_id, group: 'GRP', unit_price: p })), groups: [{ code: 'GRP', vendor_id: 'CMP-0101', currency: 'USD' }] });
  };
  for (let rev = 0; rev < 2; rev++) {
    if (rev) await s.newBoqRev(c.BD, t.id, { cause: 'correction', note: 'fix' });
    await s.handover(c.BD, t.id);
    assert.deepStrictEqual(place(), ['BD,PC,PROC', 'PROC']);
    await price(rev, 10 + rev);
    await s.returnToBd(c.PROC, t.id, { comment: 'cycle ' + rev });
    assert.deepStrictEqual(place(), ['BD,PC', 'BD']);
  }
  await s.newBoqRev(c.BD, t.id, { cause: 'correction', note: 'fix' });
  await s.handover(c.BD, t.id);
  await price(2, 12);
  await s.completeEstimate(c.PROC, t.id);
  assert.deepStrictEqual(place(), ['BD,PC', 'BD']);
  const revs = s.detail(t.id).revisions;
  assert.deepStrictEqual(revs.map((r) => r.tender_price), [100, 110, 120]);
  assert.deepStrictEqual(revs.map((r) => (r.returned ? r.returned.comment : null)), ['cycle 0', 'cycle 1', null]);
  assert.ok(revs[2].sent);
});

test('Procurement loses the tender as soon as it sends the estimate; Technical never sees tenders', async () => {
  const c = setup();
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'], design_in_scope: true } });
  await s.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] });
  await s.handover(c.BD, t.id);
  const place = () => { const x = s.load(t.id); return [x.step, x.visible_to.join(','), x.action_by.join(',')]; };
  assert.deepStrictEqual(place(), ['estimation', 'BD,PC,PROC', 'PROC']); // an old design_in_scope flag changes nothing
  const ids = s.estimate(t.id, 0).lines.map((l) => l.line_id);
  await s.saveSheet(c.PROC, t.id, { lines: ids.map((line_id) => ({ line_id, group: 'GRP', unit_price: 5 })), groups: [{ code: 'GRP', vendor_id: 'CMP-0101', currency: 'USD' }] });
  await s.completeEstimate(c.PROC, t.id);
  assert.deepStrictEqual(place(), ['submission', 'BD,PC', 'BD']);
});

test('start-up: a tender left waiting for a design estimate moves on to Submission', async () => {
  const c = setup();
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'] } });
  await s.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] });
  await s.handover(c.BD, t.id);
  const ids = s.estimate(t.id, 0).lines.map((l) => l.line_id);
  await s.saveSheet(c.PROC, t.id, { lines: ids.map((line_id) => ({ line_id, group: 'GRP', unit_price: 5 })), groups: [{ code: 'GRP', vendor_id: 'CMP-0101', currency: 'USD' }] });
  // the state an older version left behind: items sent, design still open, tender at estimation
  const est = s.estimate(t.id, 0);
  Object.assign(est, { items_status: 'complete', design: { status: 'in_progress', lines: [] } });
  c.store.writeJson('tenders/' + t.id + '/estimate/rev-0.json', est);
  s.refreshPlacements();
  const x = s.load(t.id);
  assert.deepStrictEqual([x.step, x.action_by.join(',')], ['submission', 'BD']);
  assert.equal(s.estimate(t.id, 0).status, 'complete');
});
