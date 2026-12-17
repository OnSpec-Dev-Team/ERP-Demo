'use strict';
// Notifications, waiting counts and activity (UI redesign): built from history and placement, per department.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, awarded, file } = require('./helpers');
const { Access } = require('../server/workflow/access');
const { Feed } = require('../server/workflow/feed');

const feedOf = (c) => new Feed(c.store, c.tenders, c.projects, new Access(c.tenders, c.projects), () => c.clock.now);

test('Handover reaches Procurement as needs action; BD is not notified of its own action', async () => {
  const c = setup();
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'] } });
  await s.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] });
  await s.handover(c.BD, t.id);
  const f = feedOf(c);
  const proc = f.notifications(c.PROC);
  assert.equal(proc.items[0].event.action, 'handed_over_to_estimation');
  assert.equal(proc.items[0].category, 'needs_action');
  assert.equal(f.waiting(c.PROC).tenders, 1);
  assert.ok(!f.notifications(c.BD).items.some((x) => x.event && x.event.by === 'BD'));
  // Technical sees no tender, so nothing from it
  assert.equal(f.notifications(c.TECH).items.length, 0);
});

test('Mark as read and preferences are kept per department', async () => {
  const c = setup();
  await awarded(c);
  const f = feedOf(c);
  const pm = f.notifications(c.PM);
  assert.ok(pm.unread >= 1);
  assert.equal(f.markRead(c.PM, 'all').unread, 0);
  assert.ok(f.notifications(c.PC).unread >= 1, 'Project Control keeps its own read marks');
  const off = f.setPrefs(c.PM, { reaches: { app: false, email: false } });
  assert.equal(off.prefs.reaches.app, false);
  assert.ok(off.items.every((x) => x.pref !== 'reaches'));
});

test('Overview: waiting per department and the portfolio; activity hides draft saves', async () => {
  const c = setup();
  const tid = await awarded(c);
  const f = feedOf(c);
  const users = ['BD', 'PROC', 'TECH', 'PM', 'PC', 'CPO'].map((id) => c[id]);
  let ov = f.overview(users);
  assert.equal(ov.roles.find((r) => r.id === 'PM').waiting, 1, 'the award waits for the PM to open it');
  await c.projects.open(c.PM, tid);
  ov = f.overview(users);
  assert.equal(ov.projects.active, 1);
  assert.equal(ov.roles.find((r) => r.id === 'PM').waiting, 1, 'now the packaging waits');
  assert.ok(!f.activity(c.PC, 50).some((e) => ['boq_saved', 'estimate_saved'].includes(e.action)));
  assert.equal(f.activity(c.TECH, 50).length, 0, 'Technical sees nothing before the packages are released');
});
