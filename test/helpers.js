'use strict';
// Shared set-up for the project-stage tests: a temp data folder and a tender driven to Awarded.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../server/store');
const { Master } = require('../server/workflow/master');
const { TenderService } = require('../server/workflow/tender');
const { ProjectService } = require('../server/workflow/project');

const MASTER_SRC = path.join(__dirname, '..', 'seed', 'master');
const file = (name = 'doc.pdf') => ({ originalname: name, buffer: Buffer.from('%PDF fake ' + name) });

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-prj-'));
  fs.mkdirSync(path.join(dir, 'master'));
  for (const f of fs.readdirSync(MASTER_SRC)) fs.copyFileSync(path.join(MASTER_SRC, f), path.join(dir, 'master', f));
  const store = new Store(dir);
  const master = new Master(store);
  const clock = { now: new Date('2026-12-01T09:00:00Z') };
  const now = () => clock.now;
  const tenders = new TenderService(store, master, { now });
  const projects = new ProjectService(store, master, tenders, { now });
  const u = (id) => master.user(id);
  return { store, tenders, projects, clock, BD: u('BD'), PROC: u('PROC'), TECH: u('TECH'), PM: u('PM'), PC: u('PC') };
}

// Drive one tender all the way to Awarded (with design in scope).
async function awarded(c, { design = true, lines = [{ item_no: '1', description: 'Pipe', discipline: 'piping', unit: 'm', qty: 10 }] } = {}) {
  const s = c.tenders;
  const t = await s.create(c.BD, { name: 'T', client_id: 'CMP-0001', client_ref: 'R', submission_deadline: '2026-12-20' }, [file()]);
  await s.startExtraction(c.BD, t.id);
  await s.updateInfo(c.BD, t.id, { consultant_id: 'CMP-0011', scope: { description: 'S', disciplines: ['piping'], design_in_scope: design } });
  await s.saveBoq(c.BD, t.id, { lines });
  await s.handover(c.BD, t.id);
  const ids = s.estimate(t.id, 0).lines.map((l) => l.line_id);
  for (const [v, p] of [['CMP-0101', 5], ['CMP-0102', 6], ['CMP-0103', 7]]) await s.addQuote(c.PROC, t.id, { vendor_id: v, date: '2026-12-01', currency: 'USD', lines: ids.map((line_id) => ({ line_id, unit_price: p })) });
  for (const line_id of ids) await s.selectQuote(c.PROC, t.id, { line_id, quote_id: 'QT-0001' });
  await s.completeEstimate(c.PROC, t.id);
  if (design) {
    await s.saveDesign(c.TECH, t.id, { lines: [{ description: 'Design', discipline: 'piping', amount: 100 }] });
    await s.completeDesign(c.TECH, t.id);
  }
  await s.submit(c.BD, t.id, { date: '2026-12-01' }, file());
  await s.award(c.BD, t.id, { value: 140, date: '2026-12-01' }, file('loa.pdf'));
  return t.id;
}

module.exports = { setup, awarded, file };
