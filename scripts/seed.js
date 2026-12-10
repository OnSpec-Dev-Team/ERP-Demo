'use strict';
// Rebuilds data/ with FAKE sample data. Every sample tender is driven through the
// real workflow actions (not written by hand), so each one passes the same rules
// and gets a real history. Dates are relative to the day you run the seed.
//
//   npm run seed            -> wipe data/ and rebuild

const fs = require('fs');
const path = require('path');
const { Store } = require('../server/store');
const { Master } = require('../server/workflow/master');
const { TenderService } = require('../server/workflow/tender');
const { ProjectService } = require('../server/workflow/project');

const ROOT = path.join(__dirname, '..');

async function seed(dataDir, opts = {}) {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dataDir, 'master'), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'seed', 'master'))) {
    fs.copyFileSync(path.join(ROOT, 'seed', 'master', f), path.join(dataDir, 'master', f));
  }
  const store = new Store(dataDir);
  store.writeJson('counters.json', {});
  const master = new Master(store);

  // A movable clock: each sample tender "happens" over the past days.
  const base = opts.today ? new Date(opts.today + 'T09:00:00Z') : new Date();
  let clock = new Date(base);
  const at = (daysAgo, hour = 9) => { clock = new Date(base); clock.setUTCDate(clock.getUTCDate() - daysAgo); clock.setUTCHours(hour, 0, 0, 0); };
  const day = (offset) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
  const svc = new TenderService(store, master, { now: () => clock });
  const prj = new ProjectService(store, master, svc, { now: () => clock });

  const U = Object.fromEntries(master.users.map((u) => [u.id, u]));
  const BD = U['BD'];
  const BD2 = U['BD'];
  const PROC = U['PROC'];
  const PROC2 = U['PROC'];
  const TECH = U['TECH'];
  const PM = U['PM'];

  const doc = (title) => ({ originalname: title.replace(/[^A-Za-z0-9]+/g, '-') + '.pdf', buffer: fakePdf(title) });

  // Vendor price book (fake). Quotes are built from these with small variations.
  const vendorsFor = (disc) => master.companies.filter((c) => c.roles.includes('vendor') && (c.disciplines || []).includes(disc));
  const CUR = { 'CMP-0101': 'AED', 'CMP-0103': 'EUR', 'CMP-0105': 'AED', 'CMP-0106': 'GBP', 'CMP-0109': 'EUR', 'CMP-0110': 'AED' };
  const FX = { AED: 0.2723, EUR: 1.08, GBP: 1.27, EGP: 0.0203, SAR: 0.2667 };
  const clockDay = (offset) => { const d = new Date(clock); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
  const FX_DATE = () => clockDay(0);

  // Add quotes so each line gets `perLine` quotes (fewer when fewer vendors exist).
  async function quoteAll(id, user, perLine, skipLines = []) {
    const t = svc.load(id);
    const boq = svc.boq(id, t.boq_current_rev);
    const byVendor = new Map();
    boq.lines.forEach((l, i) => {
      if (skipLines.includes(l.item_no)) return;
      const vs = vendorsFor(l.discipline).slice(0, perLine);
      vs.forEach((v, k) => {
        const usd = l.base_usd || 100;
        const factor = 1 + ((i * 7 + k * 13) % 23) / 100 - 0.08;
        const cur = CUR[v.id] || 'USD';
        const price = Math.round((usd * factor) / (cur === 'USD' ? 1 : FX[cur]) * 100) / 100;
        if (!byVendor.has(v.id)) byVendor.set(v.id, { cur, lines: [] });
        byVendor.get(v.id).lines.push({ line_id: l.line_id, unit_price: price });
      });
    });
    let n = 0;
    for (const [vendor_id, q] of byVendor) {
      await svc.addQuote(user, id, { vendor_id, date: clockDay(-1), currency: q.cur, ref: 'Q-' + vendor_id.slice(4) + '-' + (++n), lines: q.lines },
        doc('Indicative quote ' + master.companyName(vendor_id)));
    }
  }

  async function fx(id, user) {
    const t = svc.load(id);
    const used = [...new Set(svc.quotes(id).map((q) => q.currency))].filter((c) => c !== t.currency);
    await svc.setFx(user, id, { rates: used.map((c) => ({ from: c, rate: FX[c], date: FX_DATE() })) });
  }

  // Select the lowest quote on every line; where a reason is required, give one.
  async function selectAll(id, user, preferVendor) {
    const t = svc.load(id);
    const est = svc.estimateView(t);
    for (const l of est.lines) {
      const c = est.candidates[l.line_id];
      if (!c.length) continue;
      let pick = c.reduce((a, b) => (b.unit_cost < a.unit_cost ? b : a));
      let reason = '';
      const pref = preferVendor && c.find((x) => x.vendor_id === preferVendor);
      if (pref && pref.quote_id !== pick.quote_id) { pick = pref; reason = 'Shorter delivery time (4 weeks vs 10) and local stock.'; }
      if (c.length < master.settings.min_quotes_per_line) reason = reason || 'Only ' + c.length + ' qualified vendor(s) for this item in the vendor list.';
      await svc.selectQuote(user, id, { line_id: l.line_id, quote_id: pick.quote_id, reason });
    }
  }

  async function newTender(daysAgo, user, data, docs) {
    at(daysAgo);
    return svc.create(user, data, docs.map(doc));
  }

  async function extract(id, user, info, lines) {
    await svc.startExtraction(user, id);
    await svc.updateInfo(user, id, info);
    const t = svc.load(id);
    await svc.saveBoq(user, id, { lines });
    // keep base prices on the lines for the fake quote generator (not stored)
    const boq = svc.boq(id, svc.load(id).boq_current_rev);
    boq.lines.forEach((l) => { const src = lines.find((x) => x.item_no === l.item_no); l.base_usd = src && src.base_usd; });
    BASE.set(id, boq.lines.map((l) => [l.item_no, l.base_usd]));
    return t;
  }
  const BASE = new Map();
  // Re-attach base prices after reads (they are never written to disk).
  const origBoq = svc.boq.bind(svc);
  svc.boq = (id, rev) => {
    const b = origBoq(id, rev);
    if (b && BASE.has(id)) { const m = new Map(BASE.get(id)); b.lines.forEach((l) => { if (m.has(l.item_no)) Object.defineProperty(l, 'base_usd', { value: m.get(l.item_no), enumerable: false, writable: true }); }); }
    return b;
  };

  const L = (item_no, description, discipline, unit, qty, base_usd) => ({ item_no, description, discipline, unit, qty, base_usd });

  // ---------- 1. Awarded (full path, with a client addendum = Rev 1) ----------
  {
    const t = await newTender(40, BD, { name: 'Water Treatment Plant Expansion – Phase 2 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/045', submission_deadline: day(-12), currency: 'USD' },
      ['Invitation to tender NWA-045', 'Technical specifications Vol 1', 'Drawings package']);
    at(38);
    await extract(t.id, BD, {
      consultant_id: 'CMP-0011',
      scope: { description: 'Engineering, supply and installation of process piping, dosing pumps, MCC panels and civil works for a 40,000 m3/day expansion.', disciplines: ['piping', 'mechanical', 'electrical', 'civil'], design_in_scope: true },
      dates: { site_visit: day(-33), clarification_deadline: day(-25), expected_start: day(60), duration_months: 14 },
    }, [
      L('1.1', 'GRP pipe DN300 PN10', 'piping', 'm', 850, 95),
      L('1.2', 'GRP pipe DN200 PN10', 'piping', 'm', 1200, 62),
      L('1.3', 'Butterfly valve DN300', 'piping', 'nos', 24, 780),
      L('2.1', 'Chemical dosing pump skid', 'mechanical', 'set', 4, 18500),
      L('3.1', 'MCC panel 400V', 'electrical', 'nos', 2, 42000),
      L('3.2', 'LV power cable 4x95 mm2', 'electrical', 'm', 1600, 38),
      L('4.1', 'Reinforced concrete for pump house', 'civil', 'm3', 320, 210),
    ]);
    at(36);
    await svc.handover(BD, t.id);
    at(33);
    await quoteAll(t.id, PROC, 3);
    // Client addendum during estimation: quantities change -> Rev 1
    at(30);
    await svc.newBoqRev(BD, t.id, { cause: 'addendum', note: 'Addendum 1: DN300 length increased to 1,020 m; extra valve count.' }, doc('Client addendum 1'));
    const b1 = svc.boq(t.id, 1);
    b1.lines.find((l) => l.item_no === '1.1').qty = 1020;
    b1.lines.find((l) => l.item_no === '1.3').qty = 28;
    await svc.saveBoq(BD, t.id, { lines: b1.lines.map(({ change, ...l }) => l) });
    at(29);
    await svc.handover(BD, t.id);
    at(27);
    await fx(t.id, PROC);
    await selectAll(t.id, PROC, 'CMP-0102');
    await svc.setMarkups(PROC, t.id, { overhead_pct: 8, contingency_pct: 5, margin_pct: 12 });
    at(28);
    await svc.saveDesign(TECH, t.id, { lines: [
      { discipline: 'piping', description: 'Process & piping design, hydraulic calculations', amount: 38000 },
      { discipline: 'electrical', description: 'Electrical design: single-line diagram, cable schedule', amount: 21000 },
      { discipline: 'civil', description: 'Structural design of pump house', amount: 16000 },
    ] });
    await svc.completeDesign(TECH, t.id);
    at(25);
    await svc.completeEstimate(PROC, t.id);
    at(14);
    await svc.submit(BD, t.id, { date: day(-14) }, doc('Submission receipt NWA-045'));
    at(2);
    const est = svc.estimate(t.id, 1);
    await svc.award(BD, t.id, { value: Math.round(est.totals.tender_price * 0.97), currency: 'USD', date: day(-2), boq_rev: 1, note: 'Awarded after 3% negotiation discount.' }, doc('Letter of Award NWA-045'));
    at(1);
    const p = await prj.open(PM, t.id);
    // Stage 3: PM groups the items, releases, Procurement acknowledges; PM reopens once (valves moved out of piping), releases again.
    const byNo = (map) => Object.fromEntries(prj.load(p.id).items.filter((l) => map[l.item_no]).map((l) => [l.line_id, map[l.item_no]]));
    at(1, 15);
    await prj.savePackages(PM, p.id, { assign: byNo({ '1.1': 'GRP', '1.2': 'GRP', '1.3': 'GRP', '2.1': 'DOS', '3.1': 'ELP', '3.2': 'CBL', '4.1': 'CIV' }) });
    at(1, 16);
    await prj.releasePackages(PM, p.id);
    at(1, 17);
    await prj.acknowledge(PROC, p.id);
    at(0, 8);
    await prj.reopenPackages(PM, p.id, { reason_code: 'VENDOR_MARKET', note: 'GRP pipe vendors do not supply butterfly valves; move valves to their own package.' });
    await prj.savePackages(PM, p.id, { assign: byNo({ '1.3': 'VLV' }) });
    at(0, 9);
    await prj.releasePackages(PM, p.id);
    at(0, 10);
    await prj.acknowledge(PROC, p.id);
  }

  // ---------- 2. Submitted, waiting for the client ----------
  {
    const t = await newTender(30, BD2, { name: 'Cooling Water Line Replacement (fake)', client_id: 'CMP-0002', client_ref: 'RSP-CW-2026-11', submission_deadline: day(-3), currency: 'USD' },
      ['RFP Cooling Water Line', 'Piping isometrics']);
    at(29);
    await extract(t.id, BD2, {
      consultant_id: 'CMP-0013',
      scope: { description: 'Replacement of 2.4 km carbon steel cooling water line including valves and supports.', disciplines: ['piping', 'mechanical'] },
      dates: { site_visit: day(-25), clarification_deadline: day(-18), expected_start: day(45), duration_months: 8 },
    }, [
      L('1', 'CS pipe 16" SCH40', 'piping', 'm', 2400, 140),
      L('2', 'Gate valve 16" class 150', 'piping', 'nos', 18, 2300),
      L('3', 'Pipe supports (fabricated)', 'mechanical', 'ton', 22, 3100),
    ]);
    at(27);
    await svc.handover(BD2, t.id);
    at(22);
    await quoteAll(t.id, PROC2, 3);
    await fx(t.id, PROC2);
    await selectAll(t.id, PROC2);
    await svc.setMarkups(PROC2, t.id, { overhead_pct: 7, contingency_pct: 4, margin_pct: 10 });
    at(20);
    await svc.completeEstimate(PROC2, t.id);
    at(5);
    await svc.submit(BD2, t.id, { date: day(-5) }, doc('Submission email RSP-CW'));
  }

  // ---------- 3. Cost estimation in progress (Procurement working) ----------
  {
    const t = await newTender(12, BD, { name: 'Seawater Intake Pumping Station (fake)', client_id: 'CMP-0003', client_ref: 'GDC-INT-0912', submission_deadline: day(16), currency: 'USD' },
      ['ITT Seawater Intake', 'Scope of work', 'Pump datasheets']);
    at(11);
    await extract(t.id, BD, {
      consultant_id: 'CMP-0012',
      scope: { description: 'Design and supply of intake pumps, discharge header, instrumentation and electrical for a seawater intake station.', disciplines: ['mechanical', 'piping', 'instrumentation', 'electrical'], design_in_scope: true },
      dates: { site_visit: day(-6), clarification_deadline: day(4), expected_start: day(90), duration_months: 18 },
    }, [
      L('A1', 'Vertical turbine pump 1,200 m3/h', 'mechanical', 'nos', 3, 96000),
      L('A2', 'Discharge header duplex SS 24"', 'piping', 'm', 60, 1450),
      L('A3', 'Check valve 24"', 'piping', 'nos', 3, 8800),
      L('B1', 'Electromagnetic flow meter 24"', 'instrumentation', 'nos', 2, 7400),
      L('B2', 'Level transmitter (radar)', 'instrumentation', 'nos', 4, 2100),
      L('C1', 'MV soft starter panel', 'electrical', 'nos', 3, 26000),
    ]);
    at(9);
    await svc.handover(BD, t.id);
    at(5);
    await quoteAll(t.id, PROC, 3, ['C1']);
    await fx(t.id, PROC);
    at(4);
    await svc.saveDesign(TECH, t.id, { lines: [{ discipline: 'mechanical', description: 'Pump selection and intake hydraulic design', amount: 27000 }] });
  }

  // ---------- 4. Extract information (BD working, deadline close -> reminder) ----------
  {
    const t = await newTender(6, BD2, { name: 'Wastewater Lift Station Upgrade (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/061', submission_deadline: day(5), currency: 'EGP' },
      ['Invitation NWA-061', 'BOQ (client Excel)']);
    at(5);
    await svc.startExtraction(BD2, t.id);
    await svc.updateInfo(BD2, t.id, { consultant_id: 'CMP-0011', scope: { description: 'Upgrade of 3 lift stations: pumps, valves and control panels.', disciplines: ['mechanical', 'electrical'] } });
    await svc.saveBoq(BD2, t.id, { lines: [
      L('1.1', 'Submersible sewage pump 90 l/s', 'mechanical', 'nos', 6, 0),
      L('1.2', 'Non-return valve DN250', 'piping', 'nos', 6, 0),
      L('2.1', 'Pump control panel with VFD', 'electrical', '', 3, 0),
    ] });
  }

  // ---------- 5. Tender received, deadline passed -> Overdue ----------
  {
    await newTender(20, BD, { name: 'Industrial Zone Fire Water Network (fake)', client_id: 'CMP-0002', client_ref: 'RSP-FW-2026-07', submission_deadline: day(-1), currency: 'USD' },
      ['Invitation RSP-FW']);
  }

  // ---------- 6. On hold during estimation ----------
  {
    const t = await newTender(25, BD, { name: 'RO Plant Membrane Building (fake)', client_id: 'CMP-0003', client_ref: 'GDC-RO-0815', submission_deadline: day(20), currency: 'USD' },
      ['ITT RO Building', 'Architectural drawings']);
    at(24);
    await extract(t.id, BD, {
      consultant_id: 'CMP-0012',
      scope: { description: 'Civil and structural works for the RO membrane building.', disciplines: ['civil'] },
      dates: { expected_start: day(120), duration_months: 10 },
    }, [
      L('C-01', 'Excavation and backfill', 'civil', 'm3', 5400, 12),
      L('C-02', 'Reinforced concrete foundations', 'civil', 'm3', 1300, 230),
      L('C-03', 'Precast roof panels', 'civil', 'm2', 2600, 85),
    ]);
    at(22);
    await svc.handover(BD, t.id);
    at(18);
    await quoteAll(t.id, PROC2, 3);
    at(10);
    await svc.hold(BD, t.id, { reason_code: 'FUNDING_PENDING', note: 'Client informed us the budget approval is delayed to next quarter.' });
  }

  // ---------- 7. Closed: lost on price (after submission) ----------
  let lostId;
  {
    const t = await newTender(60, BD2, { name: 'Sludge Dewatering Facility (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/019', submission_deadline: day(-40), currency: 'USD' },
      ['Invitation NWA-019', 'Process description']);
    lostId = t.id;
    at(58);
    await extract(t.id, BD2, {
      consultant_id: 'CMP-0013',
      scope: { description: 'Supply and installation of two belt filter presses and polymer system.', disciplines: ['mechanical', 'electrical'] },
      dates: { expected_start: day(-5), duration_months: 9 },
    }, [
      L('1', 'Belt filter press 2 m', 'mechanical', 'nos', 2, 145000),
      L('2', 'Polymer preparation unit', 'mechanical', 'set', 1, 38000),
      L('3', 'Control panel', 'electrical', 'nos', 1, 21000),
    ]);
    at(56);
    await svc.handover(BD2, t.id);
    at(50);
    await quoteAll(t.id, PROC, 3);
    await fx(t.id, PROC);
    await selectAll(t.id, PROC);
    await svc.setMarkups(PROC, t.id, { overhead_pct: 8, contingency_pct: 5, margin_pct: 15 });
    await svc.completeEstimate(PROC, t.id);
    at(42);
    await svc.submit(BD2, t.id, { date: day(-42) }, doc('Submission receipt NWA-019'));
    at(15);
    await svc.close(BD2, t.id, { reason_code: 'LOST_PRICE', note: 'Client awarded to a competitor about 9% lower. Client plans to re-tender a reduced scope.' });
  }

  // ---------- 8. Closed: no-go at tender received ----------
  {
    const t = await newTender(18, BD, { name: 'Desert Camp Utilities (fake)', client_id: 'CMP-0003', client_ref: 'GDC-CAMP-77', submission_deadline: day(8), currency: 'SAR' },
      ['Invitation GDC-CAMP']);
    at(17);
    await svc.close(BD, t.id, { reason_code: 'NO_GO', note: 'Outside our core scope (catering and housing). Decided not to bid.' });
  }

  // ---------- 9. Re-tender of #7, linked to it ----------
  {
    at(3);
    await svc.retender(BD2, lostId, { client_ref: 'NWA/T/2026/019-R', submission_deadline: day(25), name: 'Sludge Dewatering Facility – Re-tender (fake)' });
  }

  // Supply-only tender driven straight to Awarded (used for the Award stage samples).
  async function quickAward(daysAgo, spec) {
    const t = await newTender(daysAgo, BD, spec.tender, spec.docs);
    at(daysAgo - 1);
    await extract(t.id, BD, spec.info, spec.lines);
    await svc.handover(BD, t.id);
    at(daysAgo - 4);
    await quoteAll(t.id, PROC, 3);
    await fx(t.id, PROC);
    await selectAll(t.id, PROC);
    await svc.setMarkups(PROC, t.id, spec.markups);
    await svc.completeEstimate(PROC, t.id);
    at(daysAgo - 8);
    await svc.submit(BD, t.id, { date: day(-(daysAgo - 8)) }, doc('Submission receipt ' + spec.tender.client_ref));
    at(spec.awardDaysAgo);
    const est = svc.estimate(t.id, 0);
    await svc.award(BD, t.id, { value: Math.round(est.totals.tender_price), currency: spec.tender.currency, date: day(-spec.awardDaysAgo) }, doc('Letter of Award ' + spec.tender.client_ref));
    return t;
  }

  // ---------- 10. Awarded, project opened and packaged, waiting for Procurement acknowledgement ----------
  {
    const t = await quickAward(35, {
      tender: { name: 'Booster Pump Station BPS-4 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-BPS-04', submission_deadline: day(-20), currency: 'USD' },
      docs: ['Invitation RSP-BPS-04', 'Pump station layout'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Supply of booster pumps, valves and control panel.', disciplines: ['mechanical', 'piping', 'electrical'] }, dates: { expected_start: day(30), duration_months: 6 } },
      lines: [L('1', 'Horizontal split-case pump 300 l/s', 'mechanical', 'nos', 3, 54000), L('2', 'Gate valve DN400', 'piping', 'nos', 6, 3900), L('3', 'Pump control panel', 'electrical', 'nos', 1, 31000)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 },
      awardDaysAgo: 3,
    });
    at(1, 8);
    const p = await prj.open(PM, t.id);
    const it = prj.load(p.id).items;
    at(0, 9);
    await prj.savePackages(PM, p.id, { assign: { [it[0].line_id]: 'PMP', [it[1].line_id]: 'VLV', [it[2].line_id]: 'ELP' } });
    await prj.releasePackages(PM, p.id);
  }

  // ---------- 12. Awarded, project opened, PM still packaging (Procurement has no access yet) ----------
  {
    const t = await quickAward(26, {
      tender: { name: 'Chlorination Building Upgrade (fake)', client_id: 'CMP-0003', client_ref: 'GCW-CL-2026-07', submission_deadline: day(-18), currency: 'USD' },
      docs: ['Invitation GCW-CL-07', 'Chlorination P&ID'],
      info: { consultant_id: 'CMP-0012', scope: { description: 'Replacement of chlorinators, gas detection, UPVC dosing lines and building repairs.', disciplines: ['mechanical', 'piping', 'instrumentation', 'civil'] }, dates: { expected_start: day(25), duration_months: 8 } },
      lines: [L('1', 'Vacuum gas chlorinator 10 kg/h', 'mechanical', 'nos', 3, 14500), L('2', 'Chlorine gas detector', 'instrumentation', 'nos', 4, 3200), L('3', 'UPVC pipe DN50 PN16', 'piping', 'm', 600, 14), L('4', 'Ball valve UPVC DN50', 'piping', 'nos', 30, 95), L('5', 'Building repair and coating', 'civil', 'm2', 900, 40)],
      markups: { overhead_pct: 8, contingency_pct: 5, margin_pct: 10 },
      awardDaysAgo: 2,
    });
    at(1, 10);
    const p = await prj.open(PM, t.id);
    at(0, 8);
    const ids = prj.load(p.id).items;
    await prj.savePackages(PM, p.id, { assign: { [ids[0].line_id]: 'DOS', [ids[1].line_id]: 'INS', [ids[3].line_id]: 'VLV' } });
  }

  // ---------- 11. Awarded, waiting for PM to open the project ----------
  await quickAward(28, {
    tender: { name: 'Ground Storage Tanks GST-2 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/052', submission_deadline: day(-15), currency: 'USD' },
    docs: ['Invitation NWA-052', 'Tank drawings'],
    info: { consultant_id: 'CMP-0011', scope: { description: 'Civil works and inlet/outlet piping for two 10,000 m3 ground storage tanks.', disciplines: ['civil', 'piping'] }, dates: { expected_start: day(40), duration_months: 12 } },
    lines: [L('C1', 'Reinforced concrete tank walls', 'civil', 'm3', 2100, 240), L('C2', 'Waterproofing membrane', 'civil', 'm2', 5200, 18), L('P1', 'Ductile iron pipe DN600', 'piping', 'm', 380, 310)],
    markups: { overhead_pct: 8, contingency_pct: 5, margin_pct: 10 },
    awardDaysAgo: 1,
  });

  return { store, master, svc, prj };
}

// Minimal valid one-page PDF with a title, so sample documents open in a browser.
function fakePdf(title) {
  const text = ('FAKE DOCUMENT - ' + title + ' - ERP Demo sample').replace(/[()\\]/g, '');
  const stream = 'BT /F1 14 Tf 50 780 Td (' + text + ') Tj ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

module.exports = { seed, fakePdf };

if (require.main === module) {
  seed(path.join(ROOT, 'data'))
    .then(({ svc, prj }) => {
      for (const s of svc.list()) console.log(s.id.padEnd(15), s.status.padEnd(10), s.step_label.padEnd(22), s.name);
      for (const p of prj.list()) console.log(p.id.padEnd(15), p.status.padEnd(10), p.step_label.padEnd(28), p.name, '<-', p.tender_id);
      console.log('\nSeed complete. Start with: npm start');
    })
    .catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
}
