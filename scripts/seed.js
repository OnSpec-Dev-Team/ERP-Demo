'use strict';
// Rebuilds data/ with FAKE sample data. Every sample tender is driven through the
// real workflow actions (not written by hand), so each one passes the same rules
// and gets a real history. Dates are relative to the day you run the seed.
//
//   npm run seed            -> wipe data/ and rebuild (every sample, used by the tests)
//   npm run seed:demo       -> wipe data/ and rebuild the end-user test set only:
//                              1 tender just received + 2 awarded tenders waiting for the PM to open as projects

const fs = require('fs');
const path = require('path');
const { Store } = require('../server/store');
const { Master } = require('../server/workflow/master');
const { TenderService } = require('../server/workflow/tender');
const { ProjectService } = require('../server/workflow/project');

const ROOT = path.join(__dirname, '..');

async function seed(dataDir, opts = {}) {
  // Empty the folder (not remove it): it can be a mounted volume (Docker).
  fs.mkdirSync(dataDir, { recursive: true });
  for (const f of fs.readdirSync(dataDir)) fs.rmSync(path.join(dataDir, f), { recursive: true, force: true });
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
  const PC = U['PC'];
  const CPO = U['CPO'];

  const doc = (title) => {
    const real = path.join(ROOT, 'test-data', title); // a physical sample file (e.g. tenders/TENDER-01-….pdf)
    if (/\.(pdf|xlsx)$/i.test(title) && fs.existsSync(real)) return { originalname: path.basename(real), buffer: fs.readFileSync(real) };
    return { originalname: title.replace(/[^A-Za-z0-9]+/g, '-') + '.pdf', buffer: fakePdf(title) };
  };
  const demo = opts.set === 'demo';

  // Fake price book. Procurement fills the estimate sheet: group per item, one vendor + currency per group, unit price per item.
  const vendorsFor = (disc) => master.companies.filter((c) => c.roles.includes('vendor') && (c.disciplines || []).includes(disc));
  const CUR = { 'CMP-0101': 'AED', 'CMP-0103': 'EUR', 'CMP-0105': 'AED', 'CMP-0106': 'GBP', 'CMP-0109': 'EUR', 'CMP-0110': 'AED' };
  const FX = { AED: 0.2723, EUR: 1.08, GBP: 1.27, EGP: 0.0203, SAR: 0.2667 };
  const clockDay = (offset) => { const d = new Date(clock); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
  const RULES = [[/waterproof/i, 'WPF'], [/concrete|excavation|backfill|precast|building|coating/i, 'CIV'], [/dosing|chlorinator|polymer/i, 'DOS'], [/valve/i, 'VLV'], [/pump/i, 'PMP'], [/GRP|FRP/i, 'GRP'], [/UPVC|HDPE|PVC/i, 'PLP'], [/ductile/i, 'DIP'], [/duplex|stainless/i, 'SSP'], [/CS pipe|carbon/i, 'CSP'],
    [/cable/i, 'CBL'], [/panel|MCC|starter/i, 'ELP'], [/dosing|chlorinator|polymer/i, 'DOS'], [/meter|transmitter|detector/i, 'INS'], [/support/i, 'STL'], [/waterproof/i, 'WPF']];
  const DISC = { civil: 'CIV', mechanical: 'MEQ', piping: 'CSP', electrical: 'ELP', instrumentation: 'INS' };
  const groupOf = (l) => (RULES.find(([re]) => re.test(l.description)) || [null, DISC[l.discipline]])[1];

  async function quoteAll(id, user, _perLine, skipLines = []) {
    const t = svc.load(id);
    const boq = svc.boq(id, t.boq_current_rev);
    const groups = new Map();
    let k = 0;
    for (const l of boq.lines) {
      const code = groupOf(l);
      if (groups.has(code)) continue;
      const vs = vendorsFor(l.discipline);
      const v = vs[k++ % vs.length];
      groups.set(code, { code, vendor_id: v.id, currency: CUR[v.id] || 'USD' });
    }
    const lines = boq.lines.map((l, i) => {
      const g = groups.get(groupOf(l));
      const usd = (l.base_usd || 100) * (1 + ((i * 7) % 11) / 100);
      return { line_id: l.line_id, group: g.code, unit_price: skipLines.includes(l.item_no) ? '' : Math.round(usd / (g.currency === 'USD' ? 1 : FX[g.currency]) * 100) / 100 };
    });
    await svc.saveSheet(user, id, { lines, groups: [...groups.values()] });
  }

  async function fx(id, user) {
    const t = svc.load(id);
    const est = svc.estimate(id, t.boq_current_rev);
    const used = [...new Set(est.groups.map((g) => g.currency))].filter((c) => c !== t.currency);
    await svc.saveSheet(user, id, { fx: used.map((c) => ({ from: c, rate: FX[c] })) });
  }
  void clockDay;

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

  if (!demo) {
  // ---------- 1. Awarded (full path, with a client addendum = Rev 1) ----------
  {
    const t = await newTender(40, BD, { name: 'Water Treatment Plant Expansion – Phase 2 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/045', submission_deadline: day(-12), currency: 'USD' },
      ['Invitation to tender NWA-045', 'Technical specifications Vol 1', 'Drawings package']);
    at(38);
    await extract(t.id, BD, {
      consultant_id: 'CMP-0011',
      scope: { description: 'Engineering, supply and installation of process piping, dosing pumps, MCC panels and civil works for a 40,000 m3/day expansion.', disciplines: ['piping', 'mechanical', 'electrical', 'civil'] },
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
    await quoteAll(t.id, PROC, 3); // re-price the changed lines of Rev 1
    await fx(t.id, PROC);
    await svc.saveSheet(PROC, t.id, { markups: { overhead_pct: 8, contingency_pct: 5, margin_pct: 12 } });
    at(28);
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

    // Stage 4: RFQ & evaluation. Vendors are dealt with outside the demo; Procurement enters the CBE result.
    const items = prj.load(p.id).items;
    const ofPkg = (code) => prj.rfqFile(p.id).packages[code].items;
    const { LISTS } = require('../server/workflow/terms');
    const pay = (code) => { const x = LISTS.pay_presets.find((y) => y.code === code); return { preset: code, plan: x.plan, guarantee: x.guarantee }; };
    const wk = (qty, from = 'po_ack') => ({ qty, unit: 'weeks', from });
    const terms = (ref, extra = {}) => ({ offer_ref: ref, offer_date: day(-1), delivery: wk(10), payment_terms: pay('30_70'), incoterm: 'DAP', origin: 'Egypt', validity: day(45), ...extra });
    // prices: { item_no: [vendor, factor on the tender's estimated unit cost, currency] }
    const priceOf = (l, factor, currency) => Math.round((l.est_unit_cost * factor / (currency === 'EUR' ? 1.08 : 1)) * 100) / 100;
    const cbe = async (code, prices, vendors, fx) => {
      const its = {};
      for (const lid of ofPkg(code)) { const l = items.find((x) => x.line_id === lid); const [vendor_id, factor, currency, offered] = prices[l.item_no]; its[lid] = { vendor_id, unit_price: priceOf(l, factor, currency), currency, offered: offered || null }; }
      await prj.saveCbe(PROC, p.id, { code, items: its, vendors, fx: fx || [] });
      for (const vid of Object.keys(vendors)) await prj.uploadOffer(PROC, p.id, { code, vendor_id: vid }, doc('Offer ' + vendors[vid].offer_ref));
      await prj.submitCbe(PROC, p.id, { code });
    };
    at(0, 11);
    // GRP piping: split across two vendors; Technical rejects Rev 0, accepts Rev 1; PM approves.
    await cbe('GRP', { '1.1': ['CMP-0101', 0.97, 'USD'], '1.2': ['CMP-0102', 0.92, 'EUR'] },
      { 'CMP-0101': terms('FRP-Q-2231'), 'CMP-0102': terms('SLP-OF-778', { origin: 'Italy', incoterm: 'CIF', delivery: wk(12), payment_terms: pay('lc_sight') }) }, [{ from: 'EUR', rate: 1.08 }]);
    await prj.tbe(TECH, p.id, { code: 'GRP', result: 'rejected', comment: 'Fittings offer is PN10; the spec asks for PN16. Ask Steel Line for PN16 fittings.' });
    at(0, 12);
    await prj.saveCbe(PROC, p.id, { code: 'GRP', items: Object.fromEntries(ofPkg('GRP').filter((lid) => items.find((x) => x.line_id === lid).item_no === '1.2').map((lid) => [lid, { unit_price: priceOf(items.find((x) => x.line_id === lid), 0.92 * 1.11, 'EUR') }])), vendors: { 'CMP-0102': { offer_ref: 'SLP-OF-778 Rev 1' } }, note: 'Steel Line re-quoted PN16 fittings: +11%.' });
    await prj.uploadOffer(PROC, p.id, { code: 'GRP', vendor_id: 'CMP-0102' }, doc('Offer SLP-OF-778 Rev 1'));
    await prj.submitCbe(PROC, p.id, { code: 'GRP' });
    await prj.tbe(TECH, p.id, { code: 'GRP', result: 'accepted', comment: 'PN16 confirmed in datasheet.' });
    await prj.pmDecision(PM, p.id, { code: 'GRP', result: 'approved', comment: 'Close to the package estimate.' });
    at(0, 13);
    // Valves: TBE accepted, waiting for PM's final approval.
    await cbe('VLV', { '1.3': ['CMP-0103', 1.04, 'EUR', { as: 'alternative', make_model: 'EuroValve BFV-W 300 PN16', description: 'Butterfly valve DN300 PN16, double eccentric, wafer type', changes: ['rating', 'model'] }] }, { 'CMP-0103': terms('EV-2026-0412', { origin: 'Germany', incoterm: 'CIF', delivery: wk(14), payment_terms: pay('lc_90') }) }, [{ from: 'EUR', rate: 1.08 }]);
    await prj.tbe(TECH, p.id, { code: 'VLV', result: 'accepted' });
    // Dosing: sent, waiting for Technical (TBE).
    at(0, 14);
    await cbe('DOS', { '2.1': ['CMP-0110', 0.95, 'USD'] }, { 'CMP-0110': terms('CD-7781', { payment_terms: pay('30_70_30'), delivery: wk(8, 'advance') }) });
    // Electrical panels: PM returned Rev 0; Procurement is on Rev 1.
    at(0, 15);
    await cbe('ELP', { '3.1': ['CMP-0105', 0.9, 'USD'] }, { 'CMP-0105': terms('VPS-1290', { delivery: wk(20, 'drawings'), payment_terms: pay('30_60_10') }) });
    await prj.tbe(TECH, p.id, { code: 'ELP', result: 'accepted' });
    await prj.pmDecision(PM, p.id, { code: 'ELP', result: 'returned', comment: '20 weeks delivery is too late for the commissioning date: get 14 weeks or another vendor.' });
    // Cables and civil: Rev 0 drafts, not started.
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
    await svc.saveSheet(PROC2, t.id, { markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 10 } });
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
      scope: { description: 'Design and supply of intake pumps, discharge header, instrumentation and electrical for a seawater intake station.', disciplines: ['mechanical', 'piping', 'instrumentation', 'electrical'] },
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
    await svc.saveSheet(PROC, t.id, { markups: { overhead_pct: 8, contingency_pct: 5, margin_pct: 15 } });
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
    await svc.saveSheet(PROC, t.id, { markups: spec.markups });
    await svc.completeEstimate(PROC, t.id);
    at(daysAgo - 8);
    await svc.submit(BD, t.id, { date: day(-(daysAgo - 8)) }, doc('Submission receipt ' + spec.tender.client_ref));
    at(spec.awardDaysAgo);
    const est = svc.estimate(t.id, 0);
    await svc.award(BD, t.id, { value: Math.round(est.totals.tender_price), currency: spec.tender.currency, date: day(-spec.awardDaysAgo) }, doc('Letter of Award ' + spec.tender.client_ref));
    return t;
  }

  if (demo) {
    // End-user test set. Everything uses the physical files in test-data/.
    // A. Just received by BD: run the whole tender flow (import test-data/boq/BOQ-01-Pump-Station-Rev0.xlsx).
    await newTender(0, BD, { name: 'Pump Station PS-1 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/101', submission_deadline: day(21), currency: 'USD' },
      ['tenders/TENDER-01-Pump-Station-ITT.pdf']);
    // B. Awarded, waiting for the PM to open it: open it FIRST so it becomes PRJ-2601 (offers OFFER-04 cables, OFFER-05 civil).
    await quickAward(30, {
      tender: { name: 'Water Treatment Plant WTP-1 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/045', submission_deadline: day(-20), currency: 'USD' },
      docs: ['Invitation NWA-045'],
      info: { consultant_id: 'CMP-0011', scope: { description: 'Pipes, valves, dosing, MCC, cables and pump house civil works.', disciplines: ['piping', 'mechanical', 'electrical', 'civil'] }, dates: { expected_start: day(30), duration_months: 10 } },
      lines: [L('1.1', 'GRP pipe DN300 PN10', 'piping', 'm', 850, 95), L('1.3', 'Butterfly valve DN300', 'piping', 'nos', 24, 780), L('2.1', 'Chemical dosing pump skid', 'mechanical', 'set', 4, 18500),
        L('3.1', 'MCC panel 400V', 'electrical', 'nos', 2, 42000), L('3.2', 'LV power cable 4x95 mm2', 'electrical', 'm', 1600, 38), L('4.1', 'Reinforced concrete for pump house', 'civil', 'm3', 320, 210)],
      markups: { overhead_pct: 8, contingency_pct: 5, margin_pct: 10 },
      awardDaysAgo: 2,
    });
    // C. Awarded, waiting for the PM: open it SECOND so it becomes PRJ-2602 (offers OFFER-01 pumps, OFFER-02 valves, OFFER-03 panel).
    await quickAward(26, {
      tender: { name: 'Lift Station LS-1 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-LS-01', submission_deadline: day(-16), currency: 'USD' },
      docs: ['Invitation RSP-LS-01'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Supply of lift pumps, isolation valves and their control panel.', disciplines: ['mechanical', 'piping', 'electrical'] }, dates: { expected_start: day(30), duration_months: 6 } },
      lines: [L('1', 'Horizontal split-case pump 300 l/s', 'mechanical', 'nos', 3, 54000), L('2', 'Gate valve DN400', 'piping', 'nos', 6, 3900), L('3', 'Pump control panel with VFD', 'electrical', 'nos', 1, 31000)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 },
      awardDaysAgo: 1,
    });
  }

  if (!demo) {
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

  // ---------- 13/14. Stage 5-6 samples: every package approved (Stage 4 done quickly) ----------
  const { LISTS: TL } = require('../server/workflow/terms');
  const payP = (code) => { const x = TL.pay_presets.find((y) => y.code === code); return { preset: code, plan: x.plan, guarantee: x.guarantee }; };
  const vendorTerms = (ref, extra = {}) => ({ offer_ref: ref, offer_date: day(-4), delivery: { qty: 10, unit: 'weeks', from: 'po_ack' }, payment_terms: payP('30_70'), incoterm: 'DAP', origin: 'Egypt', validity: day(60), ...extra });
  async function approvedProject(daysAgo, spec, pkgs) {
    const t = await quickAward(daysAgo, spec);
    at(6, 9);
    const p = await prj.open(PM, t.id);
    const items = prj.load(p.id).items;
    const byNo = (no) => items.find((l) => l.item_no === no);
    const assign = {};
    for (const [code, x] of Object.entries(pkgs)) for (const no of Object.keys(x.items)) assign[byNo(no).line_id] = code;
    await prj.savePackages(PM, p.id, { assign });
    await prj.releasePackages(PM, p.id);
    at(5, 10);
    await prj.acknowledge(PROC, p.id);
    for (const [code, x] of Object.entries(pkgs)) {
      at(3, 9);
      const its = {};
      for (const [no, [vendor_id, factor, currency]] of Object.entries(x.items)) { const l = byNo(no); its[l.line_id] = { vendor_id, unit_price: Math.round(l.est_unit_cost * factor / (currency === 'EUR' ? 1.08 : 1) * 100) / 100, currency }; }
      await prj.saveCbe(PROC, p.id, { code, items: its, vendors: x.vendors, fx: x.fx || [] });
      for (const vid of Object.keys(x.vendors)) await prj.uploadOffer(PROC, p.id, { code, vendor_id: vid }, doc('Offer ' + x.vendors[vid].offer_ref));
      await prj.submitCbe(PROC, p.id, { code });
      at(2, 11); await prj.tbe(TECH, p.id, { code, result: 'accepted' });
      at(2, 15); await prj.pmDecision(PM, p.id, { code, result: 'approved' });
    }
    return p;
  }

  // ---------- PO helpers (one PO per package and vendor: PO-<prj>-<pkg>-<vendor>-Rnn) ----------
  const poNo = (p, pkg, vcode) => 'PO-' + p.id.replace('PRJ-', '') + '-' + pkg + '-' + vcode;
  const poRev = (p, n) => prj.posFile(p.id).pos.find((x) => x.number === n).revisions.length - 1;
  // The PDF as Procurement / the PM downloads it, signed and uploaded as sent.
  const poPdfFile = async (p, n) => { const r = poRev(p, n); return { originalname: n + '-R' + String(r).padStart(2, '0') + '_signed.pdf', buffer: await prj.poPdf(p.id, n, r) }; };
  const sendPo = async (p, n, fields, sent = -2, due = 2, note = 'Sent by e-mail.') => {
    await prj.savePoDraft(PROC, p.id, { number: n, fields });
    await prj.sendPo(PROC, p.id, { number: n, sent_date: day(sent), expected_by: day(due), note }, await poPdfFile(p, n));
  };
  const vendorOk = (p, n, date = -1) => prj.poVendorAnswer(PROC, p.id, { number: n, result: 'accepted', date: day(date), comment: 'Signed draft returned.' }, doc(n + ' vendor acceptance'));
  const allApprove = async (p, n, fields) => {
    await sendPo(p, n, fields);
    at(1, 10); await vendorOk(p, n);
    at(1, 12); await prj.poReview(PC, p.id, { number: n, result: 'approved' });
    at(1, 14); await prj.poReview(CPO, p.id, { number: n, result: 'approved', comment: 'Approved.' });
  };
  const toAck = async (p, n, fields, why = 'PREAPPROVED') => {
    await allApprove(p, n, fields);
    at(1, 15); await prj.poClientNotNeeded(PM, p.id, { number: n, reason_code: why, note: 'Vendor and items on the client\'s approved list.' });
  };
  // Binding, then (unless receive = false) received by the PM from Procurement.
  const bindPo = async (p, n, fields, receive = true) => {
    await toAck(p, n, fields);
    at(1, 16); await prj.poSendForAck(PROC, p.id, { number: n, sent_date: day(-1), expected_by: day(3), note: 'Signed and stamped PO sent by e-mail.' }, await poPdfFile(p, n));
    at(0, 9); await prj.poAck(PROC, p.id, { number: n, result: 'acknowledged', date: day(0), comment: 'Signed and stamped PO returned.' }, doc(n + ' acknowledgement'));
    if (receive) { at(0, 9); await prj.poReceive(PM, p.id, { number: n, note: 'Received from Procurement.' }); }
  };

  // 13. Every package approved: three draft POs with Procurement (none sent yet).
  await approvedProject(30, {
    tender: { name: 'Sludge Dewatering Unit SDU-1 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/061', submission_deadline: day(-22), currency: 'USD' },
    docs: ['Invitation NWA-061'],
    info: { consultant_id: 'CMP-0011', scope: { description: 'Supply of a decanter centrifuge, polymer dosing and its control panel.', disciplines: ['mechanical', 'electrical'] }, dates: { expected_start: day(20), duration_months: 6 } },
    lines: [L('1', 'Decanter centrifuge 30 m3/h', 'mechanical', 'nos', 1, 185000), L('2', 'Polymer dosing unit', 'mechanical', 'set', 1, 24000), L('3', 'Centrifuge control panel', 'electrical', 'nos', 1, 28000)],
    markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 8,
  }, {
    PMP: { items: { 1: ['CMP-0109', 0.97, 'EUR'] }, vendors: { 'CMP-0109': vendorTerms('AQ-Q-26-0388', { origin: 'Italy', incoterm: 'FCA', payment_terms: payP('30_60_10'), delivery: { qty: 18, unit: 'weeks', from: 'drawings' } }) }, fx: [{ from: 'EUR', rate: 1.08 }] },
    DOS: { items: { 2: ['CMP-0110', 0.95, 'USD'] }, vendors: { 'CMP-0110': vendorTerms('CD-7802', { origin: 'United Arab Emirates' }) } },
    ELP: { items: { 3: ['CMP-0105', 1.02, 'USD'] }, vendors: { 'CMP-0105': vendorTerms('VPS/Q/26/1201', { origin: 'United Arab Emirates', delivery: { qty: 14, unit: 'weeks', from: 'drawings' } }) } },
  });

  // 14. Approval round: Valves R00 rejected by Project Control (client contract no.) -> R01 draft;
  //     Instruments with the vendor (PC approved, CPO pending); Cable vendor answer overdue.
  {
    const p = await approvedProject(32, {
      tender: { name: 'Reservoir Inlet Works RIW-3 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-RIW-03', submission_deadline: day(-24), currency: 'USD' },
      docs: ['Invitation RSP-RIW-03'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Inlet valves, flow meter and LV cabling for a reservoir inlet chamber.', disciplines: ['piping', 'instrumentation', 'electrical'] }, dates: { expected_start: day(15), duration_months: 5 } },
      lines: [L('1', 'Butterfly valve DN600 PN16', 'piping', 'nos', 4, 6200), L('2', 'Electromagnetic flow meter DN600', 'instrumentation', 'nos', 1, 9800), L('3', 'LV power cable 4x70 mm2', 'electrical', 'm', 900, 29)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 9,
    }, {
      VLV: { items: { 1: ['CMP-0103', 1.03, 'EUR'] }, vendors: { 'CMP-0103': vendorTerms('EV-2026-7690', { origin: 'Germany', incoterm: 'FOB', payment_terms: payP('lc_sight') }) }, fx: [{ from: 'EUR', rate: 1.08 }] },
      INS: { items: { 2: ['CMP-0106', 0.98, 'USD'] }, vendors: { 'CMP-0106': vendorTerms('PIL-Q-5521', { origin: 'United Kingdom', incoterm: 'CIF' }) } },
      CBL: { items: { 3: ['CMP-0104', 0.96, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-0901', { delivery: { qty: null, unit: null, from: 'ex_stock' }, payment_terms: payP('net30') }) } },
    });
    const F = { type: 'po', site: 'SITE-BPS', care_of: 'SITE_MGR', client_contract_no: 'RSP-RIW-03', vat: 'VAT14' };
    const VLV = poNo(p, 'VLV', 'EVG'); const INS = poNo(p, 'INS', 'PIL'); const CBL = poNo(p, 'CBL', 'CCS');
    at(1, 9);
    await sendPo(p, VLV, F);
    await sendPo(p, INS, { ...F, client_contract_no: 'RSP-C-2026-118' }, -1, 3);
    await sendPo(p, CBL, { ...F, client_contract_no: 'RSP-C-2026-118' }, -3, -1);
    at(0, 9);
    await prj.poReview(PC, p.id, { number: VLV, result: 'rejected', reason_code: 'CLIENT_REF', comment: 'RSP-RIW-03 is the tender reference: use the client contract no. from the signed contract (RSP-C-2026-118).' });
    await prj.poReview(PC, p.id, { number: INS, result: 'approved' });
    await prj.poReview(PC, p.id, { number: CBL, result: 'approved' });
    await prj.poReview(CPO, p.id, { number: CBL, result: 'approved' });
  }

  // 15. Client step (PM): Dosing PO with the client, answer overdue; Instruments approved by all three,
  //     waiting for the PM's client decision; MCC vendor asked for a price change -> R01 draft.
  {
    const p = await approvedProject(34, {
      tender: { name: 'Disinfection Building DB-4 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-DB-04', submission_deadline: day(-26), currency: 'USD' },
      docs: ['Invitation RSP-DB-04'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Chlorine dosing skid, gas detectors and the MCC for a disinfection building.', disciplines: ['mechanical', 'instrumentation', 'electrical'] }, dates: { expected_start: day(10), duration_months: 4 } },
      lines: [L('1', 'Chlorine gas dosing skid', 'mechanical', 'set', 1, 42000), L('2', 'Chlorine gas detector', 'instrumentation', 'nos', 6, 2100), L('3', 'Motor control centre', 'electrical', 'nos', 1, 36000)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 10,
    }, {
      DOS: { items: { 1: ['CMP-0110', 0.99, 'USD'] }, vendors: { 'CMP-0110': vendorTerms('CD-7911', { origin: 'United Arab Emirates' }) } },
      INS: { items: { 2: ['CMP-0106', 1.01, 'USD'] }, vendors: { 'CMP-0106': vendorTerms('PIL-Q-5604', { origin: 'United Kingdom', incoterm: 'CIF' }) } },
      ELP: { items: { 3: ['CMP-0105', 0.97, 'USD'] }, vendors: { 'CMP-0105': vendorTerms('VPS/Q/26/1288', { origin: 'United Arab Emirates', delivery: { qty: 12, unit: 'weeks', from: 'drawings' } }) } },
    });
    const F = { type: 'po', site: 'SITE-CHL', care_of: 'CONSULTANT', client_contract_no: 'RSP-C-2026-131', vat: 'VAT14' };
    const DOS = poNo(p, 'DOS', 'CDS'); const INS = poNo(p, 'INS', 'PIL'); const ELP = poNo(p, 'ELP', 'VPS');
    at(2, 16);
    await allApprove(p, DOS, F);
    at(1, 16); await prj.poSendToClient(PM, p.id, { number: DOS, sent_date: day(-1), expected_by: day(-1), note: 'Sent to the consultant for the client, by e-mail.' }, await poPdfFile(p, DOS));
    at(2, 16); await allApprove(p, INS, F);
    at(2, 16); await sendPo(p, ELP, F);
    at(0, 10); await prj.poVendorAnswer(PROC, p.id, { number: ELP, result: 'comments', date: day(0), deviations: ['price', 'delivery'], comment: 'Copper surcharge +4% on the MCC; delivery 14 weeks instead of 12.' }, doc('Volt Power comments on ' + ELP));
  }

  // 16. Vendor acknowledgement (Procurement): Valves to send for acknowledgement (client not needed);
  //     Cable binding, waiting for the PM to acknowledge receipt.
  {
    const p = await approvedProject(35, {
      tender: { name: 'Pump Station Spares PS-7 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/070', submission_deadline: day(-27), currency: 'USD' },
      docs: ['Invitation NWA-070'],
      info: { consultant_id: 'CMP-0011', scope: { description: 'Spare valves and cable for an existing pump station.', disciplines: ['piping', 'electrical'] }, dates: { expected_start: day(5), duration_months: 2 } },
      lines: [L('1', 'Gate valve DN300 PN16', 'piping', 'nos', 6, 1900), L('2', 'LV power cable 4x35 mm2', 'electrical', 'm', 400, 16)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 11,
    }, {
      VLV: { items: { 1: ['CMP-0103', 0.98, 'USD'] }, vendors: { 'CMP-0103': vendorTerms('EV-2026-7712', { origin: 'Germany', incoterm: 'DAP' }) } },
      CBL: { items: { 2: ['CMP-0104', 0.95, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-0950', { delivery: { qty: null, unit: null, from: 'ex_stock' }, payment_terms: payP('net30') }) } },
    });
    const F = { type: 'po', site: 'STORE-CAI', care_of: 'STORE', client_contract_no: 'NWA-C-2026-070', vat: 'VAT14' };
    at(2, 16); await toAck(p, poNo(p, 'VLV', 'EVG'), F, 'NOT_IN_CONTRACT');
    at(2, 16); await bindPo(p, poNo(p, 'CBL', 'CCS'), F, false);
  }

  // 17. Every point at once: Valves binding; Cable acknowledgement overdue; Pumps model change waiting
  //     for Technical (R01); MCC with the client approved; Instruments still a draft.
  {
    const p = await approvedProject(36, {
      tender: { name: 'Booster Station BS-5 (fake)', client_id: 'CMP-0003', client_ref: 'GDC-BS-05', submission_deadline: day(-28), currency: 'USD' },
      docs: ['Invitation GDC-BS-05'],
      info: { consultant_id: 'CMP-0012', scope: { description: 'Valves, booster pumps, MCC and cabling for a booster station.', disciplines: ['piping', 'mechanical', 'electrical'] }, dates: { expected_start: day(15), duration_months: 6 } },
      lines: [L('1', 'Butterfly valve DN400 PN16', 'piping', 'nos', 8, 3900), L('2', 'Booster pump 120 l/s', 'mechanical', 'nos', 3, 38000), L('3', 'LV power cable 4x95 mm2', 'electrical', 'm', 1200, 34), L('4', 'Motor control centre', 'electrical', 'nos', 1, 52000), L('5', 'Flow meter DN400', 'instrumentation', 'nos', 2, 7400)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 12,
    }, {
      VLV: { items: { 1: ['CMP-0103', 0.97, 'USD'] }, vendors: { 'CMP-0103': vendorTerms('EV-2026-7820', { origin: 'Germany' }) } },
      PMP: { items: { 2: ['CMP-0109', 0.99, 'USD'] }, vendors: { 'CMP-0109': vendorTerms('AQ-Q-26-0412', { origin: 'Italy', incoterm: 'FCA', delivery: { qty: 16, unit: 'weeks', from: 'drawings' } }) } },
      CBL: { items: { 3: ['CMP-0104', 0.95, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-1004', { delivery: { qty: null, unit: null, from: 'ex_stock' }, payment_terms: payP('net30') }) } },
      ELP: { items: { 4: ['CMP-0104', 1.01, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-1005', { delivery: { qty: 12, unit: 'weeks', from: 'drawings' } }) } },
      INS: { items: { 5: ['CMP-0106', 1.0, 'USD'] }, vendors: { 'CMP-0106': vendorTerms('PIL-Q-5702', { origin: 'United Kingdom', incoterm: 'CIF' }) } },
    });
    const F = { type: 'po', site: 'SITE-BPS', care_of: 'SITE_MGR', client_contract_no: 'GDC-C-2026-205', vat: 'VAT14' };
    const PMP = poNo(p, 'PMP', 'AQP'); const CBL = poNo(p, 'CBL', 'CCS'); const ELP = poNo(p, 'ELP', 'CCS');
    at(2, 16); await bindPo(p, poNo(p, 'VLV', 'EVG'), F);
    at(2, 16); await toAck(p, CBL, F);
    at(1, 16); await prj.poSendForAck(PROC, p.id, { number: CBL, sent_date: day(-1), expected_by: day(-1), note: 'Sent by e-mail.' }, await poPdfFile(p, CBL));
    at(2, 16); await allApprove(p, ELP, F);
    at(1, 16); await prj.poSendToClient(PM, p.id, { number: ELP, sent_date: day(-1), expected_by: day(4) }, await poPdfFile(p, ELP));
    at(0, 8); await prj.poClientAnswer(PM, p.id, { number: ELP, result: 'approved_comments', date: day(0), comment: 'Approved; send the MCC drawings with the first submittal.' }, doc('Client approval ' + ELP));
    at(2, 16); await sendPo(p, PMP, F);
    at(0, 9); await prj.poVendorAnswer(PROC, p.id, { number: PMP, result: 'comments', date: day(0), deviations: ['item', 'delivery'], comment: 'Offers model AQ-B125 instead of AQ-B120 (same duty point), delivery 18 weeks instead of 16.' }, doc('AquaPump comments on ' + PMP));
    const lid = prj.load(p.id).items.find((l) => l.item_no === '2').line_id;
    at(0, 10); await prj.savePoDraft(PROC, p.id, { number: PMP, lines: { [lid]: { model: 'AquaPump AQ-B125' } }, terms: { delivery: { qty: 18, unit: 'weeks', from: 'drawings' } } });
    // Precision Instruments (INS) is still a draft.
  }

  // 18. The Valves vendor refused its PO: package back to RFQ, re-quoted to Steel Line Piping, approved
  //     again -> its new draft PO; Cable stayed binding.
  {
    const p = await approvedProject(38, {
      tender: { name: 'Filtration Plant FP-2 (fake)', client_id: 'CMP-0001', client_ref: 'NWA/T/2026/074', submission_deadline: day(-30), currency: 'USD' },
      docs: ['Invitation NWA-074'],
      info: { consultant_id: 'CMP-0011', scope: { description: 'Valves and cabling for the filter gallery of a filtration plant.', disciplines: ['piping', 'electrical'] }, dates: { expected_start: day(20), duration_months: 5 } },
      lines: [L('1', 'Butterfly valve DN300 PN10', 'piping', 'nos', 12, 2600), L('2', 'LV control cable 12x1.5 mm2', 'electrical', 'm', 2500, 6)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 13,
    }, {
      VLV: { items: { 1: ['CMP-0103', 0.96, 'USD'] }, vendors: { 'CMP-0103': vendorTerms('EV-2026-7833', { origin: 'Germany' }) } },
      CBL: { items: { 2: ['CMP-0104', 0.97, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-1010', { delivery: { qty: null, unit: null, from: 'ex_stock' }, payment_terms: payP('net30') }) } },
    });
    const F = { type: 'po', site: 'SITE-WTP', care_of: 'SITE_MGR', client_contract_no: 'NWA-C-2026-074', vat: 'VAT14' };
    const EVG = poNo(p, 'VLV', 'EVG');
    at(2, 16); await bindPo(p, poNo(p, 'CBL', 'CCS'), F);
    at(2, 16); await sendPo(p, EVG, F);
    at(0, 10); await prj.poVendorAnswer(PROC, p.id, { number: EVG, result: 'refused', date: day(0), reason_code: 'CAPACITY', comment: 'Factory fully booked until April: cannot deliver DN300 PN10 valves in time.' }, null);
    const lid = prj.load(p.id).items.find((l) => l.item_no === '1');
    at(0, 11);
    await prj.saveCbe(PROC, p.id, { code: 'VLV', items: { [lid.line_id]: { vendor_id: 'CMP-0102', unit_price: Math.round(lid.est_unit_cost * 1.02), currency: 'USD' } }, vendors: { 'CMP-0102': vendorTerms('SLP-Q-26-0331', { delivery: { qty: 8, unit: 'weeks', from: 'po_ack' } }) }, fx: [], note: 'EuroValve refused its PO (no capacity): re-quoted to Steel Line Piping.' });
    await prj.uploadOffer(PROC, p.id, { code: 'VLV', vendor_id: 'CMP-0102' }, doc('Offer SLP-Q-26-0331'));
    await prj.submitCbe(PROC, p.id, { code: 'VLV' });
    at(0, 12); await prj.tbe(TECH, p.id, { code: 'VLV', result: 'accepted' });
    at(0, 13); await prj.pmDecision(PM, p.id, { code: 'VLV', result: 'approved', comment: 'Approved: price 2% over the first offer.' });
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

  // ---------- 19/20. Every PO binding: ready for shipping; variations (RFV / addendum) ----------
  // 19. Valves binding with an open Request for Variation logged by the PM (to decide); Instruments binding.
  {
    const p = await approvedProject(40, {
      tender: { name: 'Clear Water Tank CWT-3 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-CWT-03', submission_deadline: day(-32), currency: 'USD' },
      docs: ['Invitation RSP-CWT-03'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Inlet valves and level instruments for a clear water tank.', disciplines: ['piping', 'instrumentation'] }, dates: { expected_start: day(12), duration_months: 3 } },
      lines: [L('1', 'Gate valve DN400 PN10', 'piping', 'nos', 4, 3100), L('2', 'Radar level transmitter', 'instrumentation', 'nos', 3, 2400)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 14,
    }, {
      VLV: { items: { 1: ['CMP-0102', 0.98, 'USD'] }, vendors: { 'CMP-0102': vendorTerms('SLP-Q-26-0352', { delivery: { qty: 8, unit: 'weeks', from: 'po_ack' } }) } },
      INS: { items: { 2: ['CMP-0106', 1.0, 'USD'] }, vendors: { 'CMP-0106': vendorTerms('PIL-Q-5731', { origin: 'United Kingdom', incoterm: 'CIF' }) } },
    });
    const F = { type: 'po', site: 'SITE-CHL', care_of: 'CONSULTANT', client_contract_no: 'RSP-C-2026-140', vat: 'VAT14' };
    const VLV = poNo(p, 'VLV', 'SLP');
    at(2, 16); await bindPo(p, VLV, F);
    at(2, 16); await bindPo(p, poNo(p, 'INS', 'PIL'), F);
    at(0, 11); await prj.logRfv(PM, p.id, { number: VLV, changes: ['delivery'], date: day(0), comment: 'Steel Line Piping asks for 10 weeks instead of 8: casting delay at their foundry.' }, doc('Steel Line Piping request for variation'));
  }
  // 20. Pumps binding with addendum A01 attached (copper price); Cable addendum drafted, waiting for the PM.
  {
    const p = await approvedProject(42, {
      tender: { name: 'Sludge Pumps SP-1 (fake)', client_id: 'CMP-0003', client_ref: 'GDC-SP-01', submission_deadline: day(-34), currency: 'USD' },
      docs: ['Invitation GDC-SP-01'],
      info: { consultant_id: 'CMP-0012', scope: { description: 'Sludge pumps and their power cable.', disciplines: ['mechanical', 'electrical'] }, dates: { expected_start: day(8), duration_months: 3 } },
      lines: [L('1', 'Progressive cavity sludge pump 40 m3/h', 'mechanical', 'nos', 2, 18500), L('2', 'LV power cable 4x16 mm2', 'electrical', 'm', 300, 11)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 }, awardDaysAgo: 15,
    }, {
      PMP: { items: { 1: ['CMP-0109', 0.99, 'USD'] }, vendors: { 'CMP-0109': vendorTerms('AQ-Q-26-0431', { origin: 'Italy', incoterm: 'FCA' }) } },
      CBL: { items: { 2: ['CMP-0104', 0.96, 'USD'] }, vendors: { 'CMP-0104': vendorTerms('CCS-26-QT-1031', { delivery: { qty: null, unit: null, from: 'ex_stock' }, payment_terms: payP('net30') }) } },
    });
    const F = { type: 'po', site: 'SITE-BPS', care_of: 'SITE_MGR', client_contract_no: 'GDC-C-2026-212', vat: 'VAT14' };
    const PMP = poNo(p, 'PMP', 'AQP'); const CBL = poNo(p, 'CBL', 'CCS');
    at(2, 16); await bindPo(p, PMP, F);
    at(2, 16); await bindPo(p, CBL, F);
    const items = prj.load(p.id).items;
    at(0, 10);
    await prj.logRfv(PM, p.id, { number: PMP, changes: ['incoterm'], date: day(0), comment: 'AquaPump asks for FCA Genoa to become EXW: their forwarder changed.' }, doc('AquaPump request for variation'));
    await prj.rfvDecision(PM, p.id, { number: PMP, rfv: 1, result: 'to_procurement', comment: 'Acceptable if the price is reduced by the freight.' });
    await prj.saveAddendum(PROC, p.id, { number: PMP, rfv: 1, terms: { incoterm: 'EXW' }, note: 'EXW, freight arranged by us.' });
    await prj.submitAddendum(PROC, p.id, { number: PMP, rfv: 1 }, doc('Addendum 01 signed by AquaPump'));
    at(0, 11); await prj.addendumDecision(PM, p.id, { number: PMP, rfv: 1, result: 'approved', comment: 'Approved.' });
    at(0, 12);
    await prj.logRfv(PM, p.id, { number: CBL, changes: ['price', 'quantity'], date: day(0), comment: 'Copper surcharge and +40 m for the revised cable route.' }, doc('CCS request for variation'));
    await prj.rfvDecision(PM, p.id, { number: CBL, rfv: 1, result: 'to_procurement' });
    const lid = items.find((l) => l.item_no === '2');
    const cur = prj.posFile(p.id).pos.find((x) => x.number === CBL).revisions[0].lines[0];
    await prj.saveAddendum(PROC, p.id, { number: CBL, rfv: 1, lines: { [lid.line_id]: { unit_price: Math.round(cur.unit_price * 1.05 * 100) / 100, qty: 340 } } });
    at(0, 13); await prj.submitAddendum(PROC, p.id, { number: CBL, rfv: 1 }, doc('Addendum 01 signed by CCS'));
  }

  // 21. Test from the start of the PO flow: two packages acknowledged by Procurement, both CBE results to enter
  //     (Pumps and Valves, same items as test-data/offers OFFER-01 and OFFER-02).
  {
    const t = await quickAward(20, {
      tender: { name: 'Lift Station LS-2 (fake)', client_id: 'CMP-0002', client_ref: 'RSP-LS-02', submission_deadline: day(-12), currency: 'USD' },
      docs: ['Invitation RSP-LS-02'],
      info: { consultant_id: 'CMP-0013', scope: { description: 'Supply of lift pumps and their isolation valves.', disciplines: ['mechanical', 'piping'] }, dates: { expected_start: day(30), duration_months: 5 } },
      lines: [L('1', 'Horizontal split-case pump 300 l/s', 'mechanical', 'nos', 3, 54000), L('2', 'Gate valve DN400', 'piping', 'nos', 6, 3900)],
      markups: { overhead_pct: 7, contingency_pct: 4, margin_pct: 11 },
      awardDaysAgo: 2,
    });
    at(1, 9);
    const p = await prj.open(PM, t.id);
    const it = prj.load(p.id).items;
    await prj.savePackages(PM, p.id, { assign: { [it[0].line_id]: 'PMP', [it[1].line_id]: 'VLV' } });
    await prj.releasePackages(PM, p.id);
    at(0, 9); await prj.acknowledge(PROC, p.id);
  }

  }

  // Notifications: what happened before today counts as already read, so each department
  // starts with only the newest ones unread.
  {
    const { Feed } = require('../server/workflow/feed');
    const { Access } = require('../server/workflow/access');
    at(0, 23);
    const feed = new Feed(store, svc, prj, new Access(svc, prj), () => clock);
    const cutoff = new Date(base); cutoff.setUTCHours(0, 0, 0, 0);
    for (const u of master.users) {
      const old = feed.notifications(u).items.filter((x) => x.at < cutoff.toISOString() && x.category !== 'deadline').map((x) => x.id);
      if (old.length) feed.markRead(u, old);
    }
  }

  fs.writeFileSync(path.join(dataDir, 'seed-set.txt'), (opts.set || 'full') + '\n');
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
  seed(path.join(ROOT, 'data'), { set: process.argv.includes('--demo') ? 'demo' : 'full' })
    .then(({ svc, prj }) => {
      for (const s of svc.list()) console.log(s.id.padEnd(15), s.status.padEnd(10), s.step_label.padEnd(22), s.name);
      for (const p of prj.list()) console.log(p.id.padEnd(15), p.status.padEnd(10), p.step_label.padEnd(28), p.name, '<-', p.tender_id);
      console.log('\nSeed complete. Start with: npm start');
    })
    .catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
}
