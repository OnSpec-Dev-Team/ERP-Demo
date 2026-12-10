'use strict';
// Rule tests for Stage 3 (Package). Each test names the rule from docs/stage-03-package.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded } = require('./helpers');

const LINES = [
  { item_no: '1', description: 'GRP pipe', discipline: 'piping', unit: 'm', qty: 10 },
  { item_no: '2', description: 'Valve', discipline: 'piping', unit: 'nos', qty: 2 },
  { item_no: '3', description: 'Pump', discipline: 'mechanical', unit: 'nos', qty: 1 },
];

// Project just opened by PM: packaging starts. Packages come pre-filled from the estimate groups;
// these tests clear them to start from nothing. Returns the project and its line ids.
async function ready(c) {
  const p = await c.projects.open(c.PM, await awarded(c, { design: false, lines: LINES }));
  const L = c.projects.load(p.id).items.map((l) => l.line_id);
  await c.projects.savePackages(c.PM, p.id, { assign: Object.fromEntries(L.map((x) => [x, ''])) });
  return { id: p.id, L };
}

test('Packaging: PM only, right after opening the project', async () => {
  const c = setup();
  const { id: pid, L } = await ready(c);
  const p = { id: pid };
  await assert.rejects(c.projects.savePackages(c.PROC, p.id, { assign: { [L[0]]: 'GRP' } }), /Only Project Management/);
  const v = await c.projects.savePackages(c.PM, p.id, { assign: { [L[0]]: 'GRP' } });
  assert.equal(v.current[0].id, p.id + '-GRP');
  assert.equal(v.unassigned.length, 2);
});

test('Packaging: package must come from the master list; item must be an awarded item', async () => {
  const c = setup();
  const { id, L } = await ready(c);
  await assert.rejects(c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'MY-PIPES' } }), /master list/);
  await assert.rejects(c.projects.savePackages(c.PM, id, { assign: { 'L-9999': 'GRP' } }), /not in the awarded item list/);
});

test('Packaging: each item is in exactly one package; a category is one package per project', async () => {
  const c = setup();
  const { id, L } = await ready(c);
  await c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'GRP', [L[1]]: 'VLV', [L[2]]: 'VLV' } });
  const v = await c.projects.savePackages(c.PM, id, { assign: { [L[2]]: 'PMP' } }); // moving = re-assigning
  assert.deepEqual(v.current.map((x) => [x.code, x.items.length]), [['GRP', 1], ['VLV', 1], ['PMP', 1]]);
  assert.equal(new Set(v.current.map((x) => x.code)).size, v.current.length);
});

test('Release: all at once, only when every item has a package; locks; Procurement must acknowledge', async () => {
  const c = setup();
  const { id, L } = await ready(c);
  await c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'GRP', [L[1]]: 'VLV' } });
  await assert.rejects(c.projects.releasePackages(c.PM, id), /1 item\(s\) have no package yet: 3/);
  await c.projects.savePackages(c.PM, id, { assign: { [L[2]]: 'PMP' } });
  await assert.rejects(c.projects.acknowledge(c.PROC, id), /not released the packages/);
  const v = await c.projects.releasePackages(c.PM, id);
  assert.equal(c.projects.load(id).step, 'procurement_ack');
  assert.deepEqual(v.released.map((x) => x.rev), [0, 0, 0]);
  const h = c.projects.history(id).pop();
  assert.equal(h.action, 'packages_released');
  assert.deepEqual(h.notify, ['PROC', 'TECH']);
  await assert.rejects(c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'VLV' } }), /released and locked/);
  await assert.rejects(c.projects.acknowledge(c.PM, id), /Only Procurement/);
  await c.projects.acknowledge(c.PROC, id);
  const q = c.projects.load(id);
  assert.equal(q.step, 'ready_for_rfq');
  assert.equal(q.procurement_ack.release_no, 1);
  await assert.rejects(c.projects.acknowledge(c.PROC, id), /already acknowledged/);
});

test('Reopen: PM only, reason + note; changed packages get the next revision, emptied ones are cancelled', async () => {
  const c = setup();
  const { id, L } = await ready(c);
  await c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'GRP', [L[1]]: 'VLV', [L[2]]: 'PMP' } });
  await c.projects.releasePackages(c.PM, id);
  await assert.rejects(c.projects.reopenPackages(c.PROC, id, { reason_code: 'OTHER', note: 'x' }), /Only Project Management/);
  await assert.rejects(c.projects.reopenPackages(c.PM, id, { reason_code: 'NOPE', note: 'x' }), /reopen reason must be picked/);
  await assert.rejects(c.projects.reopenPackages(c.PM, id, { reason_code: 'OTHER', note: '' }), /note is mandatory/);
  await c.projects.reopenPackages(c.PM, id, { reason_code: 'WRONG_GROUPING', note: 'Valves go with piping vendor' });
  assert.equal(c.projects.load(id).step, 'packaging');
  assert.deepEqual(c.projects.history(id).pop().notify, ['PROC', 'TECH']);
  await c.projects.savePackages(c.PM, id, { assign: { [L[1]]: 'GRP' } });
  const v = await c.projects.releasePackages(c.PM, id);
  const by = Object.fromEntries(v.released.map((x) => [x.code, x]));
  assert.equal(by.GRP.rev, 1);          // items changed
  assert.equal(by.PMP.rev, 0);          // unchanged
  assert.equal(by.VLV.cancelled, true); // emptied
  assert.equal(v.release_no, 2);
});

test('Packaging: not possible while the project is on hold', async () => {
  const c = setup();
  const { id, L } = await ready(c);
  await c.projects.hold(c.PM, id, { reason_code: 'SITE_ACCESS', note: 'No access yet' });
  await assert.rejects(c.projects.savePackages(c.PM, id, { assign: { [L[0]]: 'GRP' } }), /on_hold/);
  await c.projects.resume(c.PM, id, { note: 'Back' });
  assert.equal(c.projects.load(id).step, 'packaging');
});
