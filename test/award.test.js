'use strict';
// Rule tests for Stage 2 (Award). Each test names the rule from docs/stage-02-award.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');

test('Open project: PM only, one click, number PRJ-YYNN, baseline copied, packaging starts', async () => {
  const c = setup();
  const tid = await awarded(c);
  await assert.rejects(c.projects.open(c.BD, tid), /Only Project Management/);
  const p = await c.projects.open(c.PM, tid);
  assert.equal(p.id, 'PRJ-2601');
  assert.equal(p.status, 'active');
  assert.equal(p.step, 'packaging');
  assert.deepEqual(c.projects.packages(p.id).assign, { [p.items[0].line_id]: 'GRP' }); // packages start from the estimate groups
  assert.equal(p.items[0].est_vendor_id, 'CMP-0101');
  assert.equal(p.contract.value, 140);
  assert.equal(p.items[0].est_unit_cost, 5);
  assert.equal(p.design, null); // no design estimate in the tender stage
  assert.equal(p.budget, null);
  assert.equal(c.projects.baseline(p.id).tender_id, tid);
  assert.equal(c.projects.history(p.id)[0].notify, undefined); // Procurement is not involved before release
});

test('Open project: a tender can be opened only once; the handoff points to the project', async () => {
  const c = setup();
  const tid = await awarded(c, { design: false });
  const p = await c.projects.open(c.PM, tid);
  await assert.rejects(c.projects.open(c.PM, tid), /already opened as project PRJ-2601/);
  const h = c.store.readJson('tenders/' + tid + '/handoff/award.json');
  assert.equal(h.status, 'consumed');
  assert.equal(h.consumed_by, p.id);
  assert.equal(c.projects.inbox()[0].project_id, p.id);
});

test('Open project: only awarded tenders', async () => {
  const c = setup();
  const t = await c.tenders.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await assert.rejects(c.projects.open(c.PM, t.id), /Only an awarded tender/);
});

test('Status: PM only; hold needs reason + note; resume returns to the same step; closed is final', async () => {
  const c = setup();
  const p = await c.projects.open(c.PM, await awarded(c, { design: false }));
  await assert.rejects(c.projects.hold(c.PC, p.id, { reason_code: 'OTHER', note: 'x' }), /Only Project Management/);
  await assert.rejects(c.projects.hold(c.PM, p.id, { reason_code: 'NOPE', note: 'x' }), /hold reason must be picked/);
  await assert.rejects(c.projects.hold(c.PM, p.id, { reason_code: 'OTHER', note: ' ' }), /note is mandatory/);
  await c.projects.hold(c.PM, p.id, { reason_code: 'CLIENT_SUSPENDED', note: 'Suspended' });
  c.clock.now = new Date('2026-12-04T09:00:00Z');
  await c.projects.resume(c.PM, p.id, { note: 'Works restarted' });
  const q = c.projects.load(p.id);
  assert.equal(q.status, 'active');
  assert.equal(q.step, 'packaging');
  assert.equal(c.projects.history(p.id).pop().hold_days, 3);
  await c.projects.close(c.PM, p.id, { reason_code: 'CONTRACT_CANCELLED', note: 'Client cancelled' });
  await assert.rejects(c.projects.resume(c.PM, p.id, { note: 'x' }), /closed/);
  await assert.rejects(c.projects.hold(c.PM, p.id, { reason_code: 'OTHER', note: 'x' }), /closed/);
});
