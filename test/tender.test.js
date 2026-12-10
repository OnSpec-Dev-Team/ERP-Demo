'use strict';
// Rule tests for Stage 1 (Tender). Each test names the rule from docs/stage-01-tender.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../server/store');
const { Master } = require('../server/workflow/master');
const { TenderService } = require('../server/workflow/tender');
const { buildTemplate, parseBoq } = require('../server/workflow/boq-excel');

const MASTER_SRC = path.join(__dirname, '..', 'seed', 'master');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-test-'));
  fs.mkdirSync(path.join(dir, 'master'));
  for (const f of fs.readdirSync(MASTER_SRC)) fs.copyFileSync(path.join(MASTER_SRC, f), path.join(dir, 'master', f));
  const store = new Store(dir);
  const master = new Master(store);
  const clock = { now: new Date('2026-12-01T09:00:00Z') };
  const svc = new TenderService(store, master, { now: () => clock.now });
  const u = (id) => master.user(id);
  return { dir, store, master, svc, clock, BD: u('BD'), PROC: u('PROC'), TECH: u('TECH'), PM: u('PM') };
}
const file = (name = 'doc.pdf') => ({ originalname: name, buffer: Buffer.from('%PDF fake ' + name) });
const base = { name: 'Test tender', client_id: 'CMP-0001', client_ref: 'REF-1', submission_deadline: '2026-12-20' };
const LINES = [
  { item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 100 },
  { item_no: '2', description: 'Cable', discipline: 'electrical', unit: 'm', qty: 50 },
];
const info = { consultant_id: 'CMP-0011', scope: { description: 'Scope', disciplines: ['piping', 'electrical'] } };

async function toEstimation(ctx, lines = LINES) {
  const t = await ctx.svc.create(ctx.BD, base, [file()]);
  await ctx.svc.startExtraction(ctx.BD, t.id);
  await ctx.svc.updateInfo(ctx.BD, t.id, info);
  await ctx.svc.saveBoq(ctx.BD, t.id, { lines });
  await ctx.svc.handover(ctx.BD, t.id);
  return t.id;
}
// Three USD quotes for every line: 10, 12, 14 per unit.
async function quote3(ctx, id) {
  const boq = ctx.svc.boq(id, ctx.svc.load(id).boq_current_rev);
  const all = boq.lines.map((l) => l.line_id);
  for (const [vendor, p] of [['CMP-0102', 10], ['CMP-0103', 12], ['CMP-0101', 14]]) {
    await ctx.svc.addQuote(ctx.PROC, id, { vendor_id: vendor, date: '2026-12-01', currency: 'USD', lines: all.map((line_id) => ({ line_id, unit_price: p })) });
  }
  return ctx.svc.quotes(id);
}
async function toSubmitted(ctx) {
  const id = await toEstimation(ctx);
  const q = await quote3(ctx, id);
  for (const l of ctx.svc.estimate(id, 0).lines) await ctx.svc.selectQuote(ctx.PROC, id, { line_id: l.line_id, quote_id: q[0].id });
  await ctx.svc.completeEstimate(ctx.PROC, id);
  await ctx.svc.submit(ctx.BD, id, { date: '2026-12-01' }, file('proof.pdf'));
  return id;
}

// ---------------- Step 1 ----------------
test('Step 1: only BD can register a tender', async () => {
  const c = setup();
  await assert.rejects(c.svc.create(c.PROC, base, [file()]), /Only Business Development/);
});

test('Step 1: name, client, client ref, deadline and a document are mandatory', async () => {
  const c = setup();
  await assert.rejects(c.svc.create(c.BD, { ...base, name: '' }, [file()]), /name is mandatory/);
  await assert.rejects(c.svc.create(c.BD, { ...base, client_id: 'CMP-0101' }, [file()]), /Client must be picked/);
  await assert.rejects(c.svc.create(c.BD, { ...base, client_ref: '' }, [file()]), /reference is mandatory/);
  await assert.rejects(c.svc.create(c.BD, { ...base, submission_deadline: '' }, [file()]), /deadline is mandatory/);
  await assert.rejects(c.svc.create(c.BD, base, []), /At least one tender document/);
});

test('Step 1: number format TND-YYYY-NNNN, status tendering, step received', async () => {
  const c = setup();
  const a = await c.svc.create(c.BD, base, [file()]);
  const b = await c.svc.create(c.BD, base, [file()]);
  assert.equal(a.id, 'TND-2026-0001');
  assert.equal(b.id, 'TND-2026-0002');
  assert.equal(a.status, 'tendering');
  assert.equal(a.step, 'received');
  assert.equal(c.svc.history(a.id)[0].action, 'tender_created');
});

test('Step 1: deadline change needs a reason and is logged with old and new date', async () => {
  const c = setup();
  const t = await c.svc.create(c.BD, base, [file()]);
  await assert.rejects(c.svc.changeDeadline(c.BD, t.id, { new_date: '2026-12-30', reason: ' ' }), /reason is mandatory/);
  await c.svc.changeDeadline(c.BD, t.id, { new_date: '2026-12-30', reason: 'Client extension' }, file('ext.pdf'));
  const ev = c.svc.history(t.id).pop();
  assert.equal(ev.action, 'deadline_changed');
  assert.equal(ev.from, '2026-12-20');
  assert.equal(ev.to, '2026-12-30');
  assert.ok(ev.doc_id);
});

test('Step 1: reminder inside 7 days, overdue after the deadline (flag, not a status)', async () => {
  const c = setup();
  const t = await c.svc.create(c.BD, base, [file()]);
  assert.equal(c.svc.summary(c.svc.load(t.id)).reminder, false);
  c.clock.now = new Date('2026-12-15T09:00:00Z');
  assert.equal(c.svc.summary(c.svc.load(t.id)).reminder, true);
  c.clock.now = new Date('2026-12-22T09:00:00Z');
  const s = c.svc.summary(c.svc.load(t.id));
  assert.equal(s.overdue, true);
  assert.equal(s.status, 'tendering');
});

// ---------------- Step 2 ----------------
test('Step 2: handover lists every missing item and is refused', async () => {
  const c = setup();
  const t = await c.svc.create(c.BD, base, [file()]);
  await c.svc.startExtraction(c.BD, t.id);
  await c.svc.saveBoq(c.BD, t.id, { lines: [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: null, qty: 0 }] });
  await assert.rejects(c.svc.handover(c.BD, t.id), (e) => /Consultant/.test(e.message) && /unit/.test(e.message) && /quantity/.test(e.message));
});

test('Step 2: handover locks the BOQ rev; edits are refused afterwards', async () => {
  const c = setup();
  const id = await toEstimation(c);
  assert.equal(c.svc.boq(id, 0).locked, true);
  assert.equal(c.svc.load(id).step, 'estimation');
  await assert.rejects(c.svc.saveBoq(c.BD, id, { lines: LINES }), /Not allowed at step/);
});

test('Step 2: new revision needs cause + note; addendum needs its file; work returns to extract', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.newBoqRev(c.BD, id, { cause: 'addendum', note: 'x' }), /Attach the client addendum/);
  await assert.rejects(c.svc.newBoqRev(c.BD, id, { cause: 'correction', note: '' }), /note is mandatory/);
  await c.svc.newBoqRev(c.BD, id, { cause: 'addendum', note: 'Qty change' }, file('add.pdf'));
  const t = c.svc.load(id);
  assert.equal(t.boq_current_rev, 1);
  assert.equal(t.step, 'extract');
  assert.equal(c.svc.boq(id, 1).locked, false);
  assert.deepEqual(c.svc.history(id).pop().notify, ['PROC']);
});

test('Step 2 -> 3: unchanged lines keep their selected quote in the new revision, changed lines are re-priced', async () => {
  const c = setup();
  const id = await toEstimation(c);
  const q = await quote3(c, id);
  for (const l of c.svc.estimate(id, 0).lines) await c.svc.selectQuote(c.PROC, id, { line_id: l.line_id, quote_id: q[0].id });
  await c.svc.newBoqRev(c.BD, id, { cause: 'correction', note: 'Pipe qty' });
  const lines = c.svc.boq(id, 1).lines.map((l) => (l.item_no === '1' ? { ...l, qty: 150 } : l));
  await c.svc.saveBoq(c.BD, id, { lines });
  await c.svc.handover(c.BD, id);
  const boq = c.svc.boq(id, 1);
  const est = c.svc.estimate(id, 1);
  const byItem = (n) => est.lines.find((l) => l.line_id === boq.lines.find((b) => b.item_no === n).line_id);
  assert.equal(boq.lines.find((l) => l.item_no === '1').change, 'changed');
  assert.equal(boq.lines.find((l) => l.item_no === '2').change, 'unchanged');
  assert.equal(byItem('1').selected_quote_id, null);
  assert.equal(byItem('2').selected_quote_id, q[0].id);
});

// ---------------- Step 3 ----------------
test('Step 3: only Procurement can estimate', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.setMarkups(c.BD, id, { overhead_pct: 1, contingency_pct: 1, margin_pct: 1 }), /Only Procurement/);
});

test('Step 3: reason is mandatory when the selected quote is not the lowest', async () => {
  const c = setup();
  const id = await toEstimation(c);
  const q = await quote3(c, id);
  const line = c.svc.estimate(id, 0).lines[0].line_id;
  await assert.rejects(c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: q[2].id }), /not the lowest/);
  await c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: q[2].id, reason: 'Faster delivery' });
  await c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: q[0].id });
  assert.equal(c.svc.estimate(id, 0).lines[0].selection_reason, null);
});

test('Step 3: reason is mandatory with fewer than 3 quotes', async () => {
  const c = setup();
  const id = await toEstimation(c);
  const line = c.svc.estimate(id, 0).lines[0].line_id;
  const q = await c.svc.addQuote(c.PROC, id, { vendor_id: 'CMP-0102', date: '2026-12-01', currency: 'USD', lines: [{ line_id: line, unit_price: 9 }] });
  await assert.rejects(c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: q.id }), /only 1 of 3/);
});

test('Step 3: foreign-currency quotes need an exchange rate before comparing; totals are converted', async () => {
  const c = setup();
  const id = await toEstimation(c, [LINES[0]]);
  const line = c.svc.estimate(id, 0).lines[0].line_id;
  await c.svc.addQuote(c.PROC, id, { vendor_id: 'CMP-0101', date: '2026-12-01', currency: 'AED', lines: [{ line_id: line, unit_price: 100 }] });
  await c.svc.addQuote(c.PROC, id, { vendor_id: 'CMP-0102', date: '2026-12-01', currency: 'USD', lines: [{ line_id: line, unit_price: 30 }] });
  await c.svc.addQuote(c.PROC, id, { vendor_id: 'CMP-0103', date: '2026-12-01', currency: 'USD', lines: [{ line_id: line, unit_price: 40 }] });
  await assert.rejects(c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: 'QT-0002' }), /exchange rate for AED/);
  await c.svc.setFx(c.PROC, id, { rates: [{ from: 'AED', rate: 0.25, date: '2026-12-01' }] });
  await c.svc.selectQuote(c.PROC, id, { line_id: line, quote_id: 'QT-0001' }); // 25 USD = lowest
  await c.svc.setMarkups(c.PROC, id, { overhead_pct: 10, contingency_pct: 0, margin_pct: 10 });
  const tot = c.svc.estimate(id, 0).totals;
  assert.equal(tot.cost, 2500);
  assert.equal(tot.overhead, 250);
  assert.equal(tot.margin, 275);
  assert.equal(tot.tender_price, 3025);
});

test('Step 3: estimate cannot be completed while a line has no selected quote', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await quote3(c, id);
  await assert.rejects(c.svc.completeEstimate(c.PROC, id), /no quote selected/);
});

test('Step 3: return to BD needs a comment and sends the work back to extract', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.returnToBd(c.PROC, id, { comment: '' }), /comment is mandatory/);
  await c.svc.returnToBd(c.PROC, id, { comment: 'Line 2 spec missing' });
  assert.equal(c.svc.load(id).step, 'extract');
  // BD must fix it as a new revision (rev 0 stays locked)
  await assert.rejects(c.svc.saveBoq(c.BD, id, { lines: LINES }), /locked/);
});

test('Step 3 (design): with design in scope, the estimate completes only when Procurement AND Technical are done', async () => {
  const c = setup();
  const t = await c.svc.create(c.BD, base, [file()]);
  await c.svc.startExtraction(c.BD, t.id);
  await c.svc.updateInfo(c.BD, t.id, { ...info, scope: { ...info.scope, design_in_scope: true } });
  await c.svc.saveBoq(c.BD, t.id, { lines: LINES });
  await c.svc.handover(c.BD, t.id);
  assert.deepEqual(c.svc.history(t.id).pop().notify, ['PROC', 'TECH']);
  const q = await quote3(c, t.id);
  for (const l of c.svc.estimate(t.id, 0).lines) await c.svc.selectQuote(c.PROC, t.id, { line_id: l.line_id, quote_id: q[0].id });
  await c.svc.completeEstimate(c.PROC, t.id);
  assert.equal(c.svc.load(t.id).step, 'estimation', 'waits for Technical');
  await assert.rejects(c.svc.setMarkups(c.PROC, t.id, { overhead_pct: 1, contingency_pct: 0, margin_pct: 0 }), /Waiting for Technical/);
  await assert.rejects(c.svc.completeDesign(c.TECH, t.id), /at least one design line/);
  await assert.rejects(c.svc.saveDesign(c.TECH, t.id, { lines: [{ description: 'Process design', discipline: 'piping', amount: 0 }] }), /greater than 0/);
  await c.svc.saveDesign(c.TECH, t.id, { lines: [{ description: 'Process design', discipline: 'piping', amount: 500 }] });
  await c.svc.completeDesign(c.TECH, t.id);
  const est = c.svc.estimate(t.id, 0);
  assert.equal(c.svc.load(t.id).step, 'submission');
  assert.equal(est.totals.items_cost, 1500);
  assert.equal(est.totals.design_cost, 500);
  assert.equal(est.totals.cost, 2000);
});

test('Step 3 (design): Technical has no part when design is not in scope', async () => {
  const c = setup();
  const id = await toEstimation(c);
  assert.equal(c.svc.estimate(id, 0).design, null);
  await assert.rejects(c.svc.saveDesign(c.TECH, id, { lines: [] }), /not in the scope/);
  assert.deepEqual(c.svc.allowedActions(c.svc.load(id), c.TECH), []);
});

// ---------------- Step 4 ----------------
test('Step 4: submission needs proof file and a date not after the deadline', async () => {
  const c = setup();
  const id = await toEstimation(c);
  const q = await quote3(c, id);
  for (const l of c.svc.estimate(id, 0).lines) await c.svc.selectQuote(c.PROC, id, { line_id: l.line_id, quote_id: q[0].id });
  await c.svc.completeEstimate(c.PROC, id);
  await assert.rejects(c.svc.submit(c.BD, id, { date: '2026-12-01' }), /Proof of submission/);
  c.clock.now = new Date('2026-12-25T09:00:00Z');
  await assert.rejects(c.svc.submit(c.BD, id, { date: '2026-12-25' }, file()), /after the deadline/);
  await c.svc.submit(c.BD, id, { date: '2026-12-19' }, file());
  assert.equal(c.svc.load(id).status, 'submitted');
});

// ---------------- Status ----------------
test('Status: hold needs reason from list + note; resume needs note and cannot jump ahead', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.hold(c.BD, id, { reason_code: 'NOPE', note: 'x' }), /picked from the list/);
  await assert.rejects(c.svc.hold(c.BD, id, { reason_code: 'FUNDING_PENDING', note: '' }), /note is mandatory/);
  await c.svc.hold(c.BD, id, { reason_code: 'FUNDING_PENDING', note: 'Budget delayed' });
  assert.equal(c.svc.load(id).status, 'on_hold');
  await assert.rejects(c.svc.resume(c.BD, id, { note: '' }), /resume note/);
  await assert.rejects(c.svc.resume(c.BD, id, { note: 'ok', resume_step: 'submission' }), /later step/);
});

test('Status: resume at Extract information creates a new BOQ revision', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await c.svc.hold(c.BD, id, { reason_code: 'SCOPE_REVISION', note: 'Scope changing' });
  c.clock.now = new Date('2026-12-05T09:00:00Z');
  await c.svc.resume(c.BD, id, { note: 'New scope received', resume_step: 'extract' });
  const t = c.svc.load(id);
  assert.equal(t.status, 'tendering');
  assert.equal(t.step, 'extract');
  assert.equal(t.boq_current_rev, 1);
  assert.equal(c.svc.history(id).pop().hold_days, 4);
});

test('Status: resume from a submitted tender to the same step returns to submitted', async () => {
  const c = setup();
  const id = await toSubmitted(c);
  await c.svc.hold(c.BD, id, { reason_code: 'CLIENT_POSTPONED', note: 'Evaluation paused' });
  await c.svc.resume(c.BD, id, { note: 'Evaluation restarted' });
  assert.equal(c.svc.load(id).status, 'submitted');
});

test('Status: closed is final; only re-tender is possible, linked to the old tender', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.close(c.BD, id, { reason_code: 'LOST_PRICE', note: '' }), /note is mandatory/);
  await c.svc.close(c.BD, id, { reason_code: 'CANCELLED_BY_CLIENT', note: 'Project cancelled' });
  await assert.rejects(c.svc.resume(c.BD, id, { note: 'x' }), /Not allowed while the tender is "closed"/);
  await assert.rejects(c.svc.hold(c.BD, id, { reason_code: 'OTHER', note: 'x' }), /Not allowed/);
  const n = await c.svc.retender(c.BD, id, { client_ref: 'REF-1R', submission_deadline: '2026-12-28' });
  assert.equal(n.linked_tender_id, id);
  assert.equal(c.svc.boq(n.id, 0).lines.length, 2);
  assert.equal(c.svc.load(id).status, 'closed');
});

test('Status: award only after submission, needs LOA, value, date; writes the Award handoff', async () => {
  const c = setup();
  const id = await toEstimation(c);
  await assert.rejects(c.svc.award(c.BD, id, { value: 1, date: '2026-12-01' }, file()), /Not allowed while the tender is "tendering"/);
  await c.svc.load(id);
  const sid = await toSubmitted(c);
  await assert.rejects(c.svc.award(c.BD, sid, { value: 1000, date: '2026-12-01' }), /Letter of Award/);
  await assert.rejects(c.svc.award(c.BD, sid, { value: 0, date: '2026-12-01' }, file()), /Award value/);
  await c.svc.award(c.BD, sid, { value: 3000, date: '2026-12-01' }, file('loa.pdf'));
  const t = c.svc.load(sid);
  assert.equal(t.status, 'awarded');
  const h = c.store.readJson('tenders/' + sid + '/handoff/award.json');
  assert.equal(h.to_stage, 'award');
  assert.equal(h.status, 'waiting');
  assert.equal(h.boq.lines.length, 2);
  assert.ok(h.documents.some((d) => d.type === 'loa'));
});

test('Roles: PM and Project Control can view but have no actions in the tender stage', async () => {
  const c = setup();
  const id = await toEstimation(c);
  assert.deepEqual(c.svc.allowedActions(c.svc.load(id), c.PM), []);
});

// ---------------- Excel ----------------
test('Excel: template round-trip imports the example lines; bad values become warnings', async () => {
  const c = setup();
  const buf = await buildTemplate(c.master.lists);
  const parsed = await parseBoq(Buffer.from(buf), c.master.lists);
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.lines[0].discipline, 'piping');
  assert.equal(parsed.warnings.length, 0);
  const bad = await parseBoq(Buffer.from('not excel'), c.master.lists);
  assert.match(bad.warnings[0], /not a readable Excel/);
});
