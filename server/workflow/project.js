'use strict';
// Stage 2: Award.  See docs/stage-02-award.md.
// Turns an awarded tender (its handoff/award.json) into a project, and lets Procurement acknowledge it.
// Same pattern as tender.js: check department, status/step, constraints; then write files + history.

const { RuleError, ForbiddenError, NotFoundError } = require('./errors');

const STEP_LABELS = {
  procurement_ack: 'Procurement acknowledgement',
  ready_for_package: 'Ready for Package',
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
  save(p) { p.updated_at = this.stamp(); this.store.writeJson(this.f(p.id, 'project.json'), p); }
  log(id, user, action, extra) { this.store.appendJsonl(this.f(id, 'history.jsonl'), { at: this.stamp(), by: user.id, action, ...extra }); }
  history(id) { return this.store.readJsonl(this.f(id, 'history.jsonl')); }
  baseline(id) { return this.store.readJson(this.f(id, 'baseline/award.json')); }

  // ---------- reading ----------
  list() { return this.store.listDirs('projects').map((id) => this.summary(this.load(id))); }

  summary(p) {
    return {
      id: p.id, tender_id: p.tender_id, name: p.name, client: this.master.companyName(p.client_id),
      contract_value: p.contract.value, currency: p.contract.currency, award_date: p.contract.award_date,
      status: p.status, stage: p.stage, step: p.step, step_label: STEP_LABELS[p.step] || p.step,
      procurement_ack: p.procurement_ack ? p.procurement_ack.at.slice(0, 10) : null, updated_at: p.updated_at,
    };
  }

  detail(id, user) {
    const p = this.load(id);
    return { project: p, summary: this.summary(p), baseline: this.baseline(id), history: this.history(id).reverse(), actions: user ? this.allowedActions(p, user) : [] };
  }

  allowedActions(p, user) {
    const a = [];
    if (user.department === 'PROC' && p.status === 'active' && p.step === 'procurement_ack') a.push('acknowledge');
    if (user.department === 'PM') {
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
        // The item list with its estimated unit cost, as handed to Project Management at award.
        items: h.boq.lines.map((l) => ({ ...l, est_unit_cost: (lineCost.get(l.line_id) || {}).unit_cost ?? null, est_total_cost: (lineCost.get(l.line_id) || {}).total_cost ?? null })),
        design: h.estimate.design ? { lines: h.estimate.design.lines, total: round2(h.estimate.design.lines.reduce((s, l) => s + l.amount, 0)) } : null,
        estimate_totals: h.estimate.totals,
        budget: null, // decided later, with Project Control
        stage: 'award', step: 'procurement_ack', status: 'active',
        hold: null, close: null, procurement_ack: null,
        created_at: this.stamp(), created_by: user.id,
      };
      this.save(p);
      this.store.writeJson(this.f(id, 'baseline/award.json'), h);
      this.log(id, user, 'project_opened', { tender_id: tenderId, contract_value: p.contract.value, currency: p.contract.currency, notify: ['PROC'] });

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
      if (p.step !== 'procurement_ack') throw new RuleError('Procurement already acknowledged this project.');
      p.procurement_ack = { at: this.stamp(), by: user.id };
      p.step = 'ready_for_package';
      this.save(p);
      this.log(id, user, 'procurement_acknowledged', { from: 'procurement_ack', to: 'ready_for_package', notify: ['PM'] });
      return p;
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

module.exports = { ProjectService, STEP_LABELS };
