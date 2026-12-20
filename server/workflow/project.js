'use strict';
// Stage 2: Award (docs/stage-02-award.md) and Stage 3: Package (docs/stage-03-package.md).
// Turns an awarded tender (its handoff/award.json) into a project, lets Procurement acknowledge it,
// then PM groups the awarded items into packages and releases them to Procurement.
// Same pattern as tender.js: check department, status/step, constraints; then write files + history.

const { RuleError, ForbiddenError, NotFoundError } = require('./errors');
const { projectPlacement } = require('./placement');
const { installRfq } = require('./rfq');
const { installPo } = require('./po');
const { installPoPdf } = require('./po-pdf');
const { installVendorPo } = require('./vendor-po');
const { installHandover } = require('./handover');

const STEP_LABELS = {
  packaging: 'Packaging',
  procurement_ack: 'Procurement acknowledgement',
  ready_for_rfq: 'Ready for RFQ', // older records; moved to rfq at start-up
  rfq: 'RFQ & evaluation',
  ready_for_po: 'Ready for PO: PM releases the PO',
  po: 'PO & approvals',
  client_approval: 'Client approval',
  ready_for_issue: 'PO issue & vendor acknowledgement',
  handover: 'Handover: Project Manager acknowledges the binding vendor POs',
  shipping: 'Ready for shipping (Stage 10)',
};
const pad = (n, w) => String(n).padStart(w, '0');
const blank = (s) => s === undefined || s === null || String(s).trim() === '';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

class ProjectService {
  constructor(store, master, tenders, opts = {}) {
    this.store = store;
    this.master = master;
    this.tenders = tenders;
    this.now = opts.now || (() => new Date());
  }

  today() { return this.now().toISOString().slice(0, 10); }
  stamp() { return this.now().toISOString(); }
  f(id, rel) { return 'projects/' + id + '/' + rel; }

  requireDept(user, ...depts) {
    if (!depts.includes(user.department)) {
      const names = depts.map((d) => (this.master.lists.departments.find((x) => x.code === d) || {}).label || d);
      throw new ForbiddenError('Only ' + names.join(' or ') + ' can do this.');
    }
  }
  requireStatus(p, ...statuses) {
    if (!statuses.includes(p.status)) throw new RuleError('Not allowed while the project is "' + p.status + '" (needs: ' + statuses.join(' / ') + ').');
  }

  load(id) {
    if (!/^PRJ-\d{4,}$/.test(id || '') || !this.store.exists(this.f(id, 'project.json'))) throw new NotFoundError('Project ' + id + ' not found.');
    return this.store.readJson(this.f(id, 'project.json'));
  }
  refreshPlacements() {
    for (const id of this.store.listDirs('projects')) {
      const p = this.load(id);
      // Projects acknowledged before Stage 4 existed: open their RFQs now.
      if (p.step === 'ready_for_rfq') {
        this.createRfqs(p, this.packages(id));
        p.step = 'rfq'; p.stage = 'rfq';
        this.save(p);
        continue;
      }
      // Released before Stage 8 existed: make its vendor POs now.
      if (p.step === 'ready_for_issue' && !this.vpoFile(id)) {
        const po = this.poFile(id);
        this.createVendorPos({ id: 'PROC' }, p, po, po.revisions[po.revisions.length - 1]);
        this.save(p);
        continue;
      }
      const n = projectPlacement(p, this.packages(id), this.rfqActors(id), this.poActors(id), this.vpoActors(id));
      if (JSON.stringify([p.visible_to, p.action_by]) !== JSON.stringify([n.visible_to, n.action_by])) {
        this.store.writeJson(this.f(id, 'project.json'), Object.assign(p, n));
      }
    }
  }

  save(p) {
    p.updated_at = this.stamp();
    Object.assign(p, projectPlacement(p, this.packages(p.id), this.rfqActors(p.id), this.poActors(p.id), this.vpoActors(p.id)));
    this.store.writeJson(this.f(p.id, 'project.json'), p);
  }
  log(id, user, action, extra) { this.store.appendJsonl(this.f(id, 'history.jsonl'), { at: this.stamp(), by: user.id, action, ...extra }); }
  history(id) { return this.store.readJsonl(this.f(id, 'history.jsonl')); }
  baseline(id) { return this.store.readJson(this.f(id, 'baseline/award.json')); }
  packages(id) { return this.store.readJson(this.f(id, 'packages.json'), null); }
  category(code) { return this.master.lists.package_categories.find((c) => c.code === code); }

  // ---------- reading ----------
  list() { return this.store.listDirs('projects').map((id) => this.summary(this.load(id))); }

  summary(p) {
    return {
      id: p.id, tender_id: p.tender_id, name: p.name, client: this.master.companyName(p.client_id),
      contract_value: p.contract.value, currency: p.contract.currency, award_date: p.contract.award_date,
      visible_to: p.visible_to || projectPlacement(p, this.packages(p.id), this.rfqActors(p.id), this.poActors(p.id), this.vpoActors(p.id)).visible_to,
      action_by: p.action_by || projectPlacement(p, this.packages(p.id), this.rfqActors(p.id), this.poActors(p.id), this.vpoActors(p.id)).action_by,
      rfq: this.rfqCounts(p.id),
      po: (() => { const c = this.poCurrent(p.id); return c ? { rev: c.rev, status: c.status, expected_by: c.client && c.client.expected_by, overdue: c.status === 'client' && c.client.expected_by < this.today() } : null; })(),
      vpo: this.vpoCounts(p.id),
      status: p.status, stage: p.stage, step: p.step, step_label: STEP_LABELS[p.step] || p.step,
      procurement_ack: p.procurement_ack ? p.procurement_ack.at.slice(0, 10) : null, updated_at: p.updated_at,
      packages: this.packageCounts(p),
    };
  }

  // { packages, unassigned, release_no } for lists and banners.
  packageCounts(p) {
    const pk = this.packages(p.id);
    if (!pk) return null;
    const used = new Set(Object.values(pk.assign));
    return { packages: used.size, unassigned: p.items.filter((l) => !pk.assign[l.line_id]).length, release_no: pk.release_no };
  }

  // Packages as they stand now, with their items and estimated cost (for screens and the next stage).
  packageView(p) {
    const pk = this.packages(p.id);
    if (!pk) return null;
    const groups = new Map();
    for (const l of p.items) {
      const code = pk.assign[l.line_id];
      if (!code) continue;
      if (!groups.has(code)) groups.set(code, []);
      groups.get(code).push(l);
    }
    const released = new Map((pk.released || []).map((x) => [x.code, x]));
    const order = this.master.lists.package_categories.map((c) => c.code);
    const current = [...groups.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((code) => {
      const items = groups.get(code);
      const r = released.get(code);
      return {
        id: p.id + '-' + code, code, name: (this.category(code) || {}).label || code,
        items: items.map((l) => l.line_id), est_cost: round2(items.reduce((s, l) => s + (l.est_total_cost || 0), 0)),
        rev: r ? r.rev : null, released_at: r ? r.released_at : null,
      };
    });
    return { ...pk, current, unassigned: p.items.filter((l) => !pk.assign[l.line_id]).map((l) => l.line_id) };
  }

  detail(id, user) {
    const p = this.load(id);
    return { project: p, summary: this.summary(p), baseline: this.baseline(id), packages: this.packageView(p), rfq: this.rfqView(p), po: this.poView(p), vendor_pos: this.vpoView(p), documents: this.pdocs(id), history: this.history(id).reverse(), actions: user ? this.allowedActions(p, user) : [] };
  }

  allowedActions(p, user) {
    const a = [];
    if (user.department === 'PROC' && p.status === 'active' && p.step === 'procurement_ack') a.push('acknowledge');
    const r = p.status === 'active' && p.step === 'rfq' ? this.rfqFile(p.id) : null;
    const at = (s) => !!r && Object.values(r.packages).some((q) => q.status === s);
    if (user.department === 'PROC' && at('cbe')) a.push('save_cbe', 'upload_offer', 'submit_cbe');
    if (user.department === 'TECH' && at('tbe')) a.push('tbe');
    if (user.department === 'PM' && at('pm')) a.push('pm_decision');
    const po = p.status === 'active' && p.step === 'po' ? this.poCurrent(p.id) : null;
    if (user.department === 'PROC' && po && po.status === 'proc') a.push('save_po', 'submit_po');
    if (user.department === 'PC' && po && po.status === 'pc') a.push('po_decision');
    if (user.department === 'CPO' && po && po.status === 'cpo') a.push('po_decision');
    if (user.department === 'PM' && p.status === 'active' && p.step === 'ready_for_po') a.push('release_po');
    const cl = user.department === 'PM' && p.status === 'active' && p.step === 'client_approval' ? this.poCurrent(p.id) : null;
    if (cl && cl.status === 'approved') a.push('client_not_needed', 'send_to_client');
    if (cl && cl.status === 'client') a.push('client_answer');
    const vp = p.status === 'active' ? this.vpoFile(p.id) : null;
    const vs = (s) => !!vp && vp.pos.some((x) => x.status === s);
    if (user.department === 'PROC' && vs('to_issue')) a.push('issue_vendor_po');
    if (user.department === 'PROC' && vs('issued')) a.push('vendor_ack');
    if (user.department === 'TECH' && vs('tech')) a.push('vendor_tech');
    if (user.department === 'PM' && vs('pm')) a.push('vendor_pm');
    if (user.department === 'PM' && p.status === 'active' && p.step === 'handover') a.push('ack_handover');
    if (user.department === 'PM') {
      if (p.status === 'active' && p.step === 'packaging') a.push('save_packages', 'release_packages');
      if (p.status === 'active' && (p.step === 'procurement_ack' || (p.step === 'rfq' && !this.rfqStarted(p.id)))) a.push('reopen_packages');
      if (p.status === 'active') a.push('hold', 'close');
      if (p.status === 'on_hold') a.push('resume', 'close');
    }
    return a;
  }

  // Awarded tenders and whether they were opened as projects.
  inbox() {
    return this.store.listDirs('tenders')
      .map((id) => this.store.readJson('tenders/' + id + '/handoff/award.json', null))
      .filter(Boolean)
      .map((h) => ({ tender_id: h.tender_id, name: h.tender.name, client: this.master.companyName(h.tender.client_id), value: h.award.value, currency: h.award.currency, date: h.award.date, status: h.status, project_id: h.consumed_by }));
  }

  // ---------- Step 1: Open project (PM, one click) ----------
  async open(user, tenderId) {
    this.requireDept(user, 'PM');
    const t = this.tenders.load(tenderId);
    if (t.status !== 'awarded') throw new RuleError('Only an awarded tender can be opened as a project.');
    return this.store.withLock('counter', () => this.store.withLock(tenderId, () => {
      const hRel = 'tenders/' + tenderId + '/handoff/award.json';
      const h = this.store.readJson(hRel, null);
      if (!h) throw new RuleError('The awarded tender has no handoff file.');
      if (h.status !== 'waiting') throw new RuleError('This tender was already opened as project ' + h.consumed_by + '.');

      const yy = this.today().slice(2, 4);
      const n = this.store.nextNumber('PRJ', yy);
      const id = 'PRJ-' + yy + pad(n, 2);
      const lineCost = new Map(h.estimate.lines.map((l) => [l.line_id, l]));
      const p = {
        schema: 1, id, tender_id: tenderId,
        name: h.tender.name, client_id: h.tender.client_id, client_ref: h.tender.client_ref, consultant_id: h.tender.consultant_id,
        currency: h.tender.currency, scope: h.tender.scope,
        contract: { value: h.award.value, currency: h.award.currency, award_date: h.award.date, loa_doc_id: h.award.loa_doc_id, boq_rev: h.award.boq_rev, note: h.award.note || '' },
        // The item list with its estimated unit cost, as handed to Project Manager at award.
        items: h.boq.lines.map((l) => {
          const e = lineCost.get(l.line_id) || {};
          return { ...l, est_group: e.group || null, est_vendor_id: e.vendor_id || null, est_unit_cost: e.unit_cost ?? null, est_total_cost: e.total_cost ?? null };
        }),
        design: h.estimate.design ? { lines: h.estimate.design.lines, total: round2(h.estimate.design.lines.reduce((s, l) => s + l.amount, 0)) } : null,
        estimate_totals: h.estimate.totals,
        budget: null, // decided later, with Project Control
        stage: 'package', step: 'packaging', status: 'active',
        hold: null, close: null, procurement_ack: null,
        created_at: this.stamp(), created_by: user.id,
      };
      this.save(p);
      this.store.writeJson(this.f(id, 'baseline/award.json'), h);
      // Packages start from Procurement's estimate groups; PM adjusts them.
      const assign = Object.fromEntries(p.items.filter((l) => l.est_group).map((l) => [l.line_id, l.est_group]));
      this.store.writeJson(this.f(id, 'packages.json'), { schema: 1, project_id: id, release_no: 0, assign, released: [], released_at: null, reopen: null });
      // Procurement is not involved yet: it sees the project only once PM releases the packages.
      this.log(id, user, 'project_opened', { tender_id: tenderId, contract_value: p.contract.value, currency: p.contract.currency });

      h.status = 'consumed';
      h.consumed_by = id;
      h.consumed_at = this.stamp();
      this.store.writeJson(hRel, h);
      this.store.appendJsonl('tenders/' + tenderId + '/history.jsonl', { at: this.stamp(), by: user.id, action: 'project_opened', project_id: id });
      return p;
    }));
  }

  // ---------- Step 2: Procurement acknowledgement ----------
  async acknowledge(user, id) {
    this.requireDept(user, 'PROC');
    return this.store.withLock(id, () => {
      const p = this.load(id);
      this.requireStatus(p, 'active');
      if (p.step !== 'procurement_ack') throw new RuleError(p.step === 'packaging' ? 'Nothing to acknowledge: Project Manager has not released the packages.' : 'Procurement already acknowledged these packages.');
      const pk = this.packages(id);
      p.procurement_ack = { at: this.stamp(), by: user.id, release_no: pk.release_no };
      // Stage 4 starts: one RFQ per released package, Rev 0 draft for Procurement.
      this.createRfqs(p, pk);
      p.step = 'rfq';
      p.stage = 'rfq';
      this.save(p);
      this.log(id, user, 'procurement_acknowledged', { release_no: pk.release_no, from: 'procurement_ack', to: 'rfq', notify: ['PM'] });
      return p;
    });
  }

  // ---------- Stage 3: Package (PM) ----------
  packagingContext(user, id, steps = ['packaging']) {
    this.requireDept(user, 'PM');
    const p = this.load(id);
    this.requireStatus(p, 'active');
    if (!steps.includes(p.step)) {
      throw new RuleError(['procurement_ack', 'rfq'].includes(p.step) ? 'Packages are released and locked. Reopen packaging first (reason mandatory).'
        : p.step === 'packaging' ? 'Packaging is open: release the packages first.' : 'Not allowed at step "' + (STEP_LABELS[p.step] || p.step) + '".');
    }
    return { p, pk: this.packages(id) };
  }

  // input.assign: { line_id: category_code | '' }. Only the lines given are changed.
  async savePackages(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, pk } = this.packagingContext(user, id);
      const assign = (input && input.assign) || {};
      if (typeof assign !== 'object' || Array.isArray(assign)) throw new RuleError('Nothing to save.');
      const byId = new Map(p.items.map((l) => [l.line_id, l]));
      const changes = [];
      for (const [lineId, raw] of Object.entries(assign)) {
        const l = byId.get(lineId);
        if (!l) throw new RuleError('Item ' + lineId + ' is not in the awarded item list.');
        const code = blank(raw) ? null : String(raw);
        if (code && !this.category(code)) throw new RuleError('Item ' + l.item_no + ': package must be picked from the master list.');
        const before = pk.assign[lineId] || null;
        if (before === code) continue;
        if (code) pk.assign[lineId] = code; else delete pk.assign[lineId];
        changes.push({ item_no: l.item_no, from: before, to: code });
      }
      if (!changes.length) return this.packageView(p);
      this.store.writeJson(this.f(id, 'packages.json'), pk);
      this.save(p);
      this.log(id, user, 'packages_saved', { changes });
      return this.packageView(p);
    });
  }

  async releasePackages(user, id) {
    return this.store.withLock(id, () => {
      const { p, pk } = this.packagingContext(user, id);
      const missing = p.items.filter((l) => !pk.assign[l.line_id]);
      if (missing.length) throw new RuleError(missing.length + ' item(s) have no package yet: ' + missing.map((l) => l.item_no).join(', ') + '. Every item must be in a package before release.');
      const now = this.stamp();
      const prev = new Map((pk.released || []).map((x) => [x.code, x]));
      const view = this.packageView(p);
      const result = [];
      const summary = [];
      for (const c of view.current) {
        const old = prev.get(c.code);
        const same = old && !old.cancelled && old.items.length === c.items.length && old.items.every((x) => c.items.includes(x));
        const rev = !old ? 0 : same ? old.rev : old.rev + 1;
        result.push({ code: c.code, name: c.name, rev, items: c.items, est_cost: c.est_cost, released_at: same ? old.released_at : now, cancelled: false });
        summary.push({ code: c.code, rev, change: !old ? 'new' : same ? 'unchanged' : (old.cancelled ? 'reinstated' : 'revised'), items: c.items.length });
        prev.delete(c.code);
      }
      // Packages released before but now empty stay on record as cancelled.
      for (const old of prev.values()) {
        if (!old.cancelled) summary.push({ code: old.code, rev: old.rev, change: 'cancelled', items: 0 });
        result.push({ ...old, cancelled: true, items: [] });
      }
      pk.release_no += 1;
      pk.released = result;
      pk.released_at = now;
      pk.reopen = null;
      this.store.writeJson(this.f(id, 'packages.json'), pk);
      p.step = 'procurement_ack';
      this.save(p);
      this.log(id, user, 'packages_released', { release_no: pk.release_no, packages: summary, from: 'packaging', to: 'procurement_ack', notify: ['PROC', 'TECH'] });
      return this.packageView(p);
    });
  }

  async reopenPackages(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, pk } = this.packagingContext(user, id, ['procurement_ack', 'rfq']);
      if (p.step === 'rfq' && this.rfqStarted(id)) throw new RuleError('Procurement has already sent a CBE result to Technical: packages can no longer be reopened.');
      const from = p.step;
      const r = this.master.reason('package_reopen', (input || {}).reason_code);
      if (blank(input.note)) throw new RuleError('A note is mandatory to reopen packaging.');
      pk.reopen = { reason_code: r.code, note: input.note.trim(), at: this.stamp(), by: user.id };
      this.store.writeJson(this.f(id, 'packages.json'), pk);
      p.step = 'packaging';
      p.stage = 'package';
      this.save(p);
      this.log(id, user, 'packages_reopened', { reason_code: r.code, note: pk.reopen.note, from, to: 'packaging', notify: ['PROC', 'TECH'] });
      return this.packageView(p);
    });
  }

  // ---------- Project status (PM only) ----------
  async hold(user, id, input) {
    this.requireDept(user, 'PM');
    return this.store.withLock(id, () => {
      const p = this.load(id);
      this.requireStatus(p, 'active');
      const r = this.master.reason('project_hold', input.reason_code);
      if (blank(input.note)) throw new RuleError('A note is mandatory to put the project on hold.');
      p.hold = { reason_code: r.code, note: input.note.trim(), since: this.today(), stage: p.stage, step: p.step };
      p.status = 'on_hold';
      this.save(p);
      this.log(id, user, 'status_changed', { from: 'active', to: 'on_hold', reason_code: r.code, note: p.hold.note });
      return p;
    });
  }

  async resume(user, id, input) {
    this.requireDept(user, 'PM');
    return this.store.withLock(id, () => {
      const p = this.load(id);
      this.requireStatus(p, 'on_hold');
      if (blank(input.note)) throw new RuleError('A resume note is mandatory.');
      const h = p.hold;
      const days = Math.round((new Date(this.today()) - new Date(h.since)) / 86400000);
      p.status = 'active';
      p.hold = null;
      this.save(p);
      this.log(id, user, 'status_changed', { from: 'on_hold', to: 'active', note: input.note.trim(), hold_reason_code: h.reason_code, hold_days: days, stage: p.stage, step: p.step });
      return p;
    });
  }

  async close(user, id, input) {
    this.requireDept(user, 'PM');
    return this.store.withLock(id, () => {
      const p = this.load(id);
      this.requireStatus(p, 'active', 'on_hold');
      const r = this.master.reason('project_close', input.reason_code);
      if (blank(input.note)) throw new RuleError('A note is mandatory to close the project.');
      const from = p.status;
      p.close = { reason_code: r.code, note: input.note.trim(), date: this.today(), stage: p.stage, step: p.step };
      p.status = 'closed';
      p.hold = null;
      this.save(p);
      this.log(id, user, 'status_changed', { from, to: 'closed', reason_code: r.code, note: p.close.note });
      return p;
    });
  }
}

// Stage 4 helpers that need the class.
Object.assign(ProjectService.prototype, {
  rfqStarted(id) { const r = this.rfqFile(id); return !!r && Object.values(r.packages).some((q) => q.revisions.length); },
  rfqCounts(id) {
    const r = this.rfqFile(id);
    if (!r) return null;
    const c = { cbe: 0, tbe: 0, pm: 0, approved: 0 };
    for (const q of Object.values(r.packages)) c[q.status] += 1;
    return c;
  },
});
installRfq(ProjectService);
installPo(ProjectService);
installPoPdf(ProjectService);
installVendorPo(ProjectService);
installHandover(ProjectService);

module.exports = { ProjectService, STEP_LABELS };
