'use strict';
// Who sees what (docs/access.md). Each department sees only the records of its own job.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');
const { Access } = require('../server/workflow/access');

const seen = (c, a, u) => c.tenders.list().filter((s) => a.tenderVisible(u, s)).map((s) => s.id);

test('Tenders: BD and Project Control see all; PM sees none', async () => {
  const c = setup();
  const a = new Access(c.tenders, c.projects);
  await c.tenders.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  assert.equal(seen(c, a, c.BD).length, 1);
  assert.equal(seen(c, a, c.PC).length, 1);
  assert.equal(seen(c, a, c.PM).length, 0);
  assert.throws(() => a.checkTender(c.PM, 'TND-2026-0001'), /Project Management has no access/);
});

test('Tenders: Procurement only while at cost estimation; Technical only when design is in scope there', async () => {
  const c = setup();
  const a = new Access(c.tenders, c.projects);
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'], design_in_scope: true } });
  await s.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] });
  assert.deepEqual(seen(c, a, c.PROC), []);
  assert.deepEqual(seen(c, a, c.TECH), []);
  await s.handover(c.BD, t.id);
  assert.deepEqual(seen(c, a, c.PROC), [t.id]);
  assert.deepEqual(seen(c, a, c.TECH), [t.id]);
  await s.returnToBd(c.PROC, t.id, { comment: 'Missing unit' });
  assert.deepEqual(seen(c, a, c.PROC), []);
  assert.throws(() => a.checkTender(c.PROC, t.id), /only while at cost estimation/);
});

test('Projects: PM and Project Control always; Procurement and Technical only after release; BD never', async () => {
  const c = setup();
  const a = new Access(c.tenders, c.projects);
  const tid = await awarded(c, { design: false });
  const p = await c.projects.open(c.PM, tid);
  const vis = (u) => a.projectVisible(u, c.projects.load(p.id));
  assert.deepEqual([vis(c.PM), vis(c.PC), vis(c.PROC), vis(c.TECH), vis(c.BD)], [true, true, false, false, false]);
  assert.throws(() => a.checkProject(c.BD, p.id), /no access after the award/);
  await c.projects.savePackages(c.PM, p.id, { assign: { [c.projects.load(p.id).items[0].line_id]: 'GRP' } });
  await c.projects.releasePackages(c.PM, p.id);
  assert.deepEqual([vis(c.PROC), vis(c.TECH)], [true, true]);
  // The awarded tender stays hidden from Procurement, but the project's documents are reachable.
  assert.throws(() => a.checkTender(c.PROC, tid));
  assert.doesNotThrow(() => a.checkTenderDocument(c.PROC, tid));
  assert.doesNotThrow(() => a.checkTenderDocument(c.PM, tid));
});

test('Menus: each department gets only the pages of its job', () => {
  const c = setup();
  const a = new Access(c.tenders, c.projects);
  assert.deepEqual(a.pages(c.BD), ['tenders', 'cycle']);
  assert.deepEqual(a.pages(c.PM), ['handoffs', 'projects', 'cycle']);
  assert.deepEqual(a.pages(c.PROC), ['tenders', 'projects', 'cycle']);
  assert.deepEqual(a.pages(c.PC), ['tenders', 'handoffs', 'projects', 'cycle']);
  assert.throws(() => a.checkInbox(c.BD), /no access to awarded tenders/);
});
