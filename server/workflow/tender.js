'use strict';
// Stage 1: Tender.  See docs/stage-01-tender.md for the rules implemented here.
//
// Every public action:
//   1. checks the department of the acting user,
//   2. checks the tender's current step and status,
//   3. checks the constraints of the step,
//   4. writes the files and appends one event to history.jsonl.
// If any check fails a RuleError / ForbiddenError is thrown and nothing is written.

const path = require('path');
const { RuleError, ForbiddenError, NotFoundError } = require('./errors');

const STEPS = ['received', 'extract', 'estimation', 'submission'];
const STEP_LABELS = {
  received: 'Tender received',
  extract: 'Extract information',
  estimation: 'Cost estimation',
  submission: 'Submission',
  handed_over: 'Handed over to Award',
};
const STATUSES = ['tendering', 'submitted', 'on_hold', 'closed', 'awarded'];
const FINAL = ['closed', 'awarded'];
const DOC_TYPES = ['tender_invitation', 'tender_document', 'boq_excel', 'addendum', 'deadline_extension',
  'vendor_quote', 'submission_proof', 'loa', 'other'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pad = (n, w) => String(n).padStart(w, '0');
const blank = (s) => s === undefined || s === null || String(s).trim() === '';

function validDate(s) {
  if (!DATE_RE.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}
function safeName(name) {
  return String(name || 'file').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
}

class TenderService {
  constructor(store, master, opts = {}) {
    this.store = store;
    this.master = master;
    this.now = opts.now || (() => new Date());
  }

  // ---------- small helpers ----------
  today() { return this.now().toISOString().slice(0, 10); }
  stamp() { return this.now().toISOString(); }
  dir(id) { return 'tenders/' + id; }
  f(id, rel) { return this.dir(id) + '/' + rel; }

  requireDept(user, ...depts) {
    if (!depts.includes(user.department)) {
      const names = depts.map((d) => (this.master.lists.departments.find((x) => x.code === d) || {}).label || d);
      throw new ForbiddenError('Only ' + names.join(' or ') + ' can do this.');
    }
  }
  requireStatus(t, ...statuses) {
    if (!statuses.includes(t.status)) {
      throw new RuleError('Not allowed while the tender is "' + t.status + '" (needs: ' + statuses.join(' / ') + ').');
    }
  }
  requireStep(t, ...steps) {
    if (!steps.includes(t.step)) {
      throw new RuleError('Not allowed at step "' + STEP_LABELS[t.step] + '" (needs: ' + steps.map((s) => STEP_LABELS[s]).join(' / ') + ').');
    }
  }

  load(id) {
    if (!/^TND-\d{4}-\d{4}$/.test(id || '') || !this.store.exists(this.f(id, 'tender.json'))) {
      throw new NotFoundError('Tender ' + id + ' not found.');
    }
    return this.store.readJson(this.f(id, 'tender.json'));
  }
  save(t) { t.updated_at = this.stamp(); this.store.writeJson(this.f(t.id, 'tender.json'), t); }
  log(id, user, action, extra) {
    this.store.appendJsonl(this.f(id, 'history.jsonl'), { at: this.stamp(), by: user.id, action, ...extra });
  }

  docs(id) { return this.store.readJson(this.f(id, 'documents/index.json'), []); }
  boq(id, rev) { return this.store.readJson(this.f(id, 'boq/rev-' + rev + '.json'), null); }
  estimate(id, rev) { return this.store.readJson(this.f(id, 'estimate/rev-' + rev + '.json'), null); }
  quotes(id) { return this.store.readJson(this.f(id, 'quotes.json'), []); }
  history(id) { return this.store.readJsonl(this.f(id, 'history.jsonl')); }

  // Store an uploaded file and add it to documents/index.json. Returns the document entry.
  addDoc(id, user, type, file) {
    if (!DOC_TYPES.includes(type)) throw new RuleError('Unknown document type "' + type + '".');
    if (!file || !file.buffer || !file.buffer.length) throw new RuleError('The file is empty.');
    const index = this.docs(id);
    const docId = 'DOC-' + pad(index.length + 1, 4);
    const rel = 'files/' + docId + '_' + safeName(file.originalname);
    this.store.writeFile(this.f(id, 'documents/' + rel), file.buffer);
    const entry = { id: docId, type, name: file.originalname, file: rel, size: file.buffer.length, uploaded_by: user.id, uploaded_at: this.stamp() };
    index.push(entry);
    this.store.writeJson(this.f(id, 'documents/index.json'), index);
    return entry;
  }

  // ---------- reading ----------
  list() {
    return this.store.listDirs('tenders').map((id) => this.summary(this.load(id)));
  }

  // Deadline flags are computed on read, never stored, so they are always current.
  alerts(t) {
    const out = [];
    if (t.status !== 'tendering') return out;
    const left = daysBetween(this.today(), t.dates.submission_deadline);
    if (left < 0) {
      out.push({ level: 'overdue', text: 'Overdue: the submission deadline passed ' + -left + ' day(s) ago. Extend the deadline, put on hold, or close.' });
    } else {
      const remind = Math.max(...this.master.settings.deadline_reminder_days);
      if (left <= remind) out.push({ level: 'reminder', text: 'Submission deadline in ' + left + ' day(s).' });
    }
    return out;
  }

  summary(t) {
    const est = t.boq_current_rev === null ? null : this.estimate(t.id, t.boq_current_rev);
    const alerts = this.alerts(t);
    return {
      id: t.id, name: t.name, client: this.master.companyName(t.client_id), client_ref: t.client_ref,
      status: t.status, step: t.step, step_label: STEP_LABELS[t.step],
      submission_deadline: t.dates.submission_deadline,
      days_left: daysBetween(this.today(), t.dates.submission_deadline),
      overdue: alerts.some((a) => a.level === 'overdue'),
      reminder: alerts.some((a) => a.level === 'reminder'),
      boq_rev: t.boq_current_rev, currency: t.currency,
      tender_price: est && est.status === 'complete' ? est.totals.tender_price : null,
      items_status: est ? est.items_status || null : null,
      design_status: est && est.design ? est.design.status : null,
      bd_owner: (this.master.users.find((u) => u.id === t.bd_owner_id) || {}).name || '',
      updated_at: t.updated_at,
    };
  }

  detail(id, user) {
    const t = this.load(id);
    const revs = [];
    for (let r = 0; t.boq_current_rev !== null && r <= t.boq_current_rev; r++) {
      const b = this.boq(id, r);
      const e = this.estimate(id, r);
      revs.push({ rev: r, locked: b.locked, cause: b.cause, note: b.note || '', created_at: b.created_at, lines: b.lines.length, estimate_status: e ? e.status : null });
    }
    return {
      tender: t,
      summary: this.summary(t),
      alerts: this.alerts(t),
      revisions: revs,
      boq: t.boq_current_rev === null ? null : this.boq(id, t.boq_current_rev),
      estimate: t.boq_current_rev === null ? null : this.estimateView(t),
      quotes: this.quotes(id),
      documents: this.docs(id),
      history: this.history(id).reverse(),
      actions: user ? this.allowedActions(t, user) : [],
      handoff: this.store.readJson(this.f(id, 'handoff/award.json'), null),
    };
  }

  // Which buttons to show. The actions themselves re-check every rule.
  allowedActions(t, user) {
    const a = [];
    const d = user.department;
    const cur = t.boq_current_rev === null ? null : this.boq(t.id, t.boq_current_rev);
    if (d === 'BD') {
      if (t.status === 'tendering') {
        if (t.step === 'received') a.push('start_extraction');
        if (t.step === 'extract') {
          a.push('update_info');
          if (!cur || !cur.locked) a.push('import_boq', 'save_boq', 'handover');
        }
        if (cur && cur.locked && t.step !== 'received') a.push('new_boq_rev');
        if (t.step === 'submission') a.push('submit');
        a.push('change_deadline', 'upload_document', 'hold', 'close');
      }
      if (t.status === 'submitted') a.push('award', 'upload_document', 'hold', 'close');
      if (t.status === 'on_hold') a.push('resume', 'change_deadline', 'upload_document', 'close');
      if (t.status === 'closed') a.push('retender');
    }
    if (t.status === 'tendering' && t.step === 'estimation') {
      const est = this.estimate(t.id, t.boq_current_rev) || {};
      if (d === 'PROC') {
        if (est.items_status !== 'complete') a.push('add_quote', 'delete_quote', 'set_fx', 'set_markups', 'select_quote', 'complete_estimate');
        a.push('return_to_bd');
      }
      if (d === 'TECH' && est.design) {
        if (est.design.status !== 'complete') a.push('save_design', 'complete_design');
        a.push('return_to_bd');
      }
    }
    return a;
  }

  // ---------- Step 1: Tender received ----------
  async create(user, input, files) {
    this.requireDept(user, 'BD');
    const name = String(input.name || '').trim();
    const ref = String(input.client_ref || '').trim();
    if (!name) throw new RuleError('Tender name is mandatory.');
    this.master.company(input.client_id, 'client', 'Client');
    if (!ref) throw new RuleError("Client's tender reference is mandatory.");
    if (!validDate(input.submission_deadline)) throw new RuleError('Submission deadline is mandatory (YYYY-MM-DD).');
    if (input.submission_deadline < this.today()) throw new RuleError('Submission deadline cannot be in the past.');
    const currency = input.currency || this.master.settings.default_currency;
    if (!this.master.isCurrency(currency)) throw new RuleError('Unknown tender currency.');
    if (!files || !files.length) throw new RuleError('At least one tender document must be attached.');
    if (input.linked_tender_id) this.load(input.linked_tender_id);

    return this.store.withLock('counter', () => {
      const year = this.today().slice(0, 4);
      const id = 'TND-' + year + '-' + pad(this.store.nextNumber('TND', year), 4);
      const t = {
        schema: 1, id, name, client_id: input.client_id, client_ref: ref, consultant_id: null,
        bd_owner_id: user.id, currency,
        scope: { description: '', disciplines: [], design_in_scope: false },
        dates: {
          received: this.today(), submission_deadline: input.submission_deadline,
          site_visit: null, clarification_deadline: null, expected_start: null, duration_months: null, submitted: null,
        },
        step: 'received', status: 'tendering',
        hold: null, close: null, award: null, submission: null,
        boq_current_rev: null, next_line_seq: 1,
        linked_tender_id: input.linked_tender_id || null,
        created_at: this.stamp(), created_by: user.id,
      };
      this.save(t);
      files.forEach((file, i) => this.addDoc(id, user, i === 0 ? 'tender_invitation' : 'tender_document', file));
      this.log(id, user, 'tender_created', { to: { status: 'tendering', step: 'received' }, documents: files.length, linked_tender_id: t.linked_tender_id });
      return t;
    });
  }

  async changeDeadline(user, id, input, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering', 'on_hold');
      if (!validDate(input.new_date)) throw new RuleError('New deadline must be a valid date.');
      if (input.new_date === t.dates.submission_deadline) throw new RuleError('The new deadline is the same as the current one.');
      if (blank(input.reason)) throw new RuleError('A reason is mandatory to change the deadline.');
      const doc = file ? this.addDoc(id, user, 'deadline_extension', file) : null;
      const from = t.dates.submission_deadline;
      t.dates.submission_deadline = input.new_date;
      this.save(t);
      this.log(id, user, 'deadline_changed', { from, to: input.new_date, reason: input.reason.trim(), doc_id: doc && doc.id });
      return t;
    });
  }

  async uploadDocument(user, id, input, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering', 'submitted', 'on_hold');
      const type = input.type || 'tender_document';
      if (!['tender_document', 'addendum', 'other'].includes(type)) throw new RuleError('This document type is added through its own action.');
      if (!file) throw new RuleError('Choose a file to upload.');
      const doc = this.addDoc(id, user, type, file);
      this.log(id, user, 'document_uploaded', { doc_id: doc.id, type, name: doc.name });
      return t;
    });
  }

  async startExtraction(user, id) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'received');
      t.step = 'extract';
      // Coming back after a hold: the handed-over BOQ is locked, so continue on a new revision.
      let rev = null;
      if (t.boq_current_rev !== null && this.boq(id, t.boq_current_rev).locked) rev = this.createRev(t, user, 'rework', 'Re-extraction after resume');
      this.save(t);
      this.log(id, user, 'step_changed', { from: 'received', to: 'extract', new_boq_rev: rev });
      return t;
    });
  }

  // ---------- Step 2: Extract information ----------
  async updateInfo(user, id, input) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'extract');
      const changed = [];
      if (input.consultant_id !== undefined) {
        if (input.consultant_id) this.master.company(input.consultant_id, 'consultant', 'Consultant');
        t.consultant_id = input.consultant_id || null; changed.push('consultant');
      }
      if (input.scope) {
        if (input.scope.description !== undefined) { t.scope.description = String(input.scope.description).trim(); changed.push('scope'); }
        if (input.scope.disciplines !== undefined) {
          if (!Array.isArray(input.scope.disciplines) || !input.scope.disciplines.every((d) => this.master.isDiscipline(d))) {
            throw new RuleError('Disciplines must be picked from the list.');
          }
          t.scope.disciplines = [...new Set(input.scope.disciplines)]; changed.push('disciplines');
        }
        if (input.scope.design_in_scope !== undefined) { t.scope.design_in_scope = input.scope.design_in_scope === true || input.scope.design_in_scope === 'yes'; changed.push('design_in_scope'); }
      }
      if (input.dates) {
        for (const k of ['site_visit', 'clarification_deadline', 'expected_start']) {
          if (input.dates[k] === undefined) continue;
          if (input.dates[k] && !validDate(input.dates[k])) throw new RuleError('Invalid date for ' + k.replace('_', ' ') + '.');
          t.dates[k] = input.dates[k] || null; changed.push(k);
        }
        if (input.dates.duration_months !== undefined) {
          const n = input.dates.duration_months === '' || input.dates.duration_months === null ? null : Number(input.dates.duration_months);
          if (n !== null && !(Number.isInteger(n) && n > 0)) throw new RuleError('Project duration must be a whole number of months.');
          t.dates.duration_months = n; changed.push('duration_months');
        }
      }
      if (input.currency !== undefined) {
        if (!this.master.isCurrency(input.currency)) throw new RuleError('Unknown tender currency.');
        t.currency = input.currency; changed.push('currency');
      }
      this.save(t);
      this.log(id, user, 'info_updated', { fields: [...new Set(changed)] });
      return t;
    });
  }

  // Creates rev N+1 as an editable copy of the current rev. Returns the new rev number.
  createRev(t, user, cause, note, docId) {
    const prev = t.boq_current_rev === null ? null : this.boq(t.id, t.boq_current_rev);
    const rev = prev ? prev.rev + 1 : 0;
    const lines = prev ? prev.lines.map((l) => ({ line_id: l.line_id, item_no: l.item_no, description: l.description, discipline: l.discipline, unit: l.unit, qty: l.qty })) : [];
    this.store.writeJson(this.f(t.id, 'boq/rev-' + rev + '.json'), {
      schema: 1, rev, created_at: this.stamp(), created_by: user.id, cause, note: note || '',
      addendum_doc_id: docId || null, locked: false, lines, removed_line_ids: [],
    });
    if (prev) {
      const est = this.estimate(t.id, prev.rev);
      if (est && est.status !== 'complete') { est.status = 'superseded'; this.store.writeJson(this.f(t.id, 'estimate/rev-' + prev.rev + '.json'), est); }
    }
    t.boq_current_rev = rev;
    return rev;
  }

  editableRev(t) {
    const cur = t.boq_current_rev === null ? null : this.boq(t.id, t.boq_current_rev);
    if (cur && cur.locked) throw new RuleError('BOQ Rev ' + cur.rev + ' is locked (handed over). Create a new revision to change it.');
    return cur;
  }

  // Give each line a stable line_id. Lines keep their id across revisions (matched by id, else by item no.).
  assignLineIds(t, lines, prevLines) {
    const byItem = new Map((prevLines || []).map((l) => [l.item_no, l.line_id]));
    const used = new Set();
    return lines.map((l) => {
      let lineId = l.line_id && (prevLines || []).some((p) => p.line_id === l.line_id) ? l.line_id : byItem.get(l.item_no);
      if (!lineId || used.has(lineId)) { lineId = 'L-' + pad(t.next_line_seq++, 4); }
      used.add(lineId);
      return {
        line_id: lineId,
        item_no: String(l.item_no || '').trim(),
        description: String(l.description || '').trim(),
        discipline: l.discipline || null,
        unit: l.unit || null,
        qty: l.qty === '' || l.qty === null || l.qty === undefined ? null : Number(l.qty),
      };
    });
  }

  writeLines(t, user, lines, how) {
    let cur = this.editableRev(t);
    if (!cur) { this.createRev(t, user, 'initial', 'First BOQ'); cur = this.boq(t.id, 0); }
    const prevLocked = cur.rev > 0 ? this.boq(t.id, cur.rev - 1) : null;
    const base = cur.lines.length ? cur.lines : prevLocked ? prevLocked.lines : [];
    cur.lines = this.assignLineIds(t, lines, base);
    this.store.writeJson(this.f(t.id, 'boq/rev-' + cur.rev + '.json'), cur);
    this.save(t);
    this.log(t.id, user, how, { boq_rev: cur.rev, lines: cur.lines.length });
    return cur;
  }

  async importBoq(user, id, parsed, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'extract');
      this.editableRev(t);
      if (!parsed.lines.length) throw new RuleError(parsed.warnings.join(' ') || 'No BOQ lines found.');
      if (file) this.addDoc(id, user, 'boq_excel', file);
      const rev = this.writeLines(t, user, parsed.lines, 'boq_imported');
      return { boq: rev, warnings: parsed.warnings };
    });
  }

  async saveBoq(user, id, input) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'extract');
      if (!Array.isArray(input.lines)) throw new RuleError('BOQ lines are missing.');
      for (const l of input.lines) {
        if (l.qty !== '' && l.qty !== null && l.qty !== undefined && !Number.isFinite(Number(l.qty))) throw new RuleError('Quantity of item ' + (l.item_no || '?') + ' is not a number.');
      }
      return this.writeLines(t, user, input.lines, 'boq_saved');
    });
  }

  async newBoqRev(user, id, input, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      if (t.step === 'received') throw new RuleError('Start extraction first.');
      const cur = t.boq_current_rev === null ? null : this.boq(id, t.boq_current_rev);
      if (!cur || !cur.locked) throw new RuleError('The current BOQ revision is still editable. Edit it directly.');
      const cause = input.cause;
      if (!['addendum', 'correction'].includes(cause)) throw new RuleError('Pick the cause of the new revision: client addendum or BD correction.');
      if (blank(input.note)) throw new RuleError('A note is mandatory: what changes in this revision?');
      if (cause === 'addendum' && !file) throw new RuleError('Attach the client addendum file.');
      const doc = file ? this.addDoc(id, user, 'addendum', file) : null;
      const fromStep = t.step;
      const rev = this.createRev(t, user, cause, input.note.trim(), doc && doc.id);
      t.step = 'extract';
      this.save(t);
      this.log(id, user, 'boq_rev_created', { boq_rev: rev, cause, note: input.note.trim(), doc_id: doc && doc.id, from_step: fromStep, to_step: 'extract', notify: fromStep === 'extract' ? [] : ['PROC'] });
      return t;
    });
  }

  lineProblems(l) {
    const p = [];
    if (!l.item_no) p.push('item no.');
    if (!l.description) p.push('description');
    if (!this.master.isDiscipline(l.discipline)) p.push('discipline');
    if (!this.master.isUnit(l.unit)) p.push('unit');
    if (!(typeof l.qty === 'number' && l.qty > 0)) p.push('quantity > 0');
    return p;
  }

  // Step 2 -> Step 3. Locks the BOQ rev and opens its estimate.
  async handover(user, id) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'extract');
      const cur = this.editableRev(t);
      const errs = [];
      if (!t.consultant_id) errs.push('Consultant is not set.');
      if (!t.scope.description) errs.push('Scope description is empty.');
      if (!t.scope.disciplines.length) errs.push('Pick at least one discipline.');
      if (!cur || !cur.lines.length) errs.push('The BOQ has no lines.');
      if (cur) {
        const seen = new Set();
        for (const l of cur.lines) {
          const p = this.lineProblems(l);
          if (p.length) errs.push('Item ' + (l.item_no || '(no number)') + ': missing/invalid ' + p.join(', ') + '.');
          if (l.item_no && seen.has(l.item_no)) errs.push('Item no. ' + l.item_no + ' is used twice.');
          seen.add(l.item_no);
        }
      }
      if (errs.length) throw new RuleError('Cannot hand over yet:\n• ' + errs.slice(0, 12).join('\n• ') + (errs.length > 12 ? '\n• … and ' + (errs.length - 12) + ' more' : ''));

      // Compare with the previous (locked) revision.
      const prev = cur.rev > 0 ? this.boq(id, cur.rev - 1) : null;
      const prevMap = new Map((prev ? prev.lines : []).map((l) => [l.line_id, l]));
      const same = (a, b) => a.description === b.description && a.discipline === b.discipline && a.unit === b.unit && a.qty === b.qty && a.item_no === b.item_no;
      cur.lines.forEach((l) => { const p = prevMap.get(l.line_id); l.change = !p ? 'new' : same(l, p) ? 'unchanged' : 'changed'; });
      cur.removed_line_ids = prev ? prev.lines.filter((p) => !cur.lines.some((l) => l.line_id === p.line_id)).map((p) => p.line_id) : [];
      cur.locked = true;
      cur.locked_at = this.stamp();
      this.store.writeJson(this.f(id, 'boq/rev-' + cur.rev + '.json'), cur);

      // Open the estimate. Unchanged lines keep their selected quote from the last estimate.
      let carry = null;
      for (let r = cur.rev - 1; r >= 0 && !carry; r--) carry = this.estimate(id, r);
      const carryMap = new Map((carry ? carry.lines : []).map((l) => [l.line_id, l]));
      const est = {
        schema: 1, boq_rev: cur.rev, status: 'in_progress', items_status: 'in_progress', currency: t.currency,
        design: t.scope.design_in_scope ? { status: 'in_progress', lines: carry && carry.design ? carry.design.lines : [] } : null,
        fx: carry ? carry.fx : [],
        markups: carry ? carry.markups : { overhead_pct: 0, contingency_pct: 0, margin_pct: 0 },
        lines: cur.lines.map((l) => {
          const c = carryMap.get(l.line_id);
          const keep = c && l.change === 'unchanged' && c.selected_quote_id;
          return { line_id: l.line_id, selected_quote_id: keep ? c.selected_quote_id : null, selection_reason: keep ? c.selection_reason : null };
        }),
        totals: null, returned: null, created_at: this.stamp(),
      };
      this.computeEstimate(t, cur, est);
      this.store.writeJson(this.f(id, 'estimate/rev-' + cur.rev + '.json'), est);

      t.step = 'estimation';
      this.save(t);
      const counts = { new: 0, changed: 0, unchanged: 0 };
      cur.lines.forEach((l) => counts[l.change]++);
      this.log(id, user, 'handed_over_to_estimation', { boq_rev: cur.rev, from: 'extract', to: 'estimation', changes: { ...counts, removed: cur.removed_line_ids.length }, design_in_scope: !!est.design, notify: est.design ? ['PROC', 'TECH'] : ['PROC'] });
      return t;
    });
  }

  // ---------- Step 3: Cost estimation ----------
  // dept: who may act. editing: the department's own part must still be open.
  estimationContext(user, id, dept = 'PROC', editing = true) {
    this.requireDept(user, ...[].concat(dept));
    const t = this.load(id);
    this.requireStatus(t, 'tendering');
    this.requireStep(t, 'estimation');
    const boq = this.boq(id, t.boq_current_rev);
    const est = this.estimate(id, t.boq_current_rev);
    if (editing && user.department === 'PROC' && est.items_status === 'complete') throw new RuleError('Procurement already completed the item estimate. Waiting for Technical (design estimate).');
    if (editing && user.department === 'TECH') {
      if (!est.design) throw new RuleError('Engineering design is not in the scope of this tender.');
      if (est.design.status === 'complete') throw new RuleError('Technical already completed the design estimate. Waiting for Procurement.');
    }
    return { t, boq, est };
  }

  // When both parts (items, and design if in scope) are complete, the tender moves to Submission.
  finishIfReady(t, est, user) {
    if (est.items_status !== 'complete' || (est.design && est.design.status !== 'complete')) return false;
    est.status = 'complete';
    est.completed_at = this.stamp();
    this.saveEstimate(t, est);
    t.step = 'submission';
    this.save(t);
    this.log(t.id, user, 'estimate_completed', { boq_rev: est.boq_rev, tender_price: est.totals.tender_price, currency: t.currency, from: 'estimation', to: 'submission', notify: ['BD'] });
    return true;
  }

  async saveDesign(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id, 'TECH');
      if (!Array.isArray(input.lines)) throw new RuleError('Design lines are missing.');
      const lines = input.lines.map((l, i) => {
        const amount = Number(l.amount);
        const description = String(l.description || '').trim();
        if (!description) throw new RuleError('Design line ' + (i + 1) + ': description is mandatory.');
        if (!this.master.isDiscipline(l.discipline)) throw new RuleError('Design line ' + (i + 1) + ': pick a discipline.');
        if (!(amount > 0)) throw new RuleError('Design line ' + (i + 1) + ': amount must be greater than 0.');
        return { id: 'D-' + pad(i + 1, 3), discipline: l.discipline, description, amount: round2(amount) };
      });
      est.design.lines = lines;
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'design_saved', { lines: lines.length, total: est.totals.design_cost });
      return est;
    });
  }

  async completeDesign(user, id) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id, 'TECH');
      if (!est.design.lines.length) throw new RuleError('Add at least one design line before completing the design estimate.');
      this.computeEstimate(t, boq, est);
      est.design.status = 'complete';
      est.design.completed_at = this.stamp();
      this.saveEstimate(t, est);
      this.log(id, user, 'design_completed', { total: est.totals.design_cost, waiting_for: est.items_status === 'complete' ? null : 'PROC' });
      this.finishIfReady(t, est, user);
      return t;
    });
  }
  saveEstimate(t, est) { this.store.writeJson(this.f(t.id, 'estimate/rev-' + est.boq_rev + '.json'), est); }

  rate(est, currency, tenderCurrency) {
    if (currency === tenderCurrency) return 1;
    const r = (est.fx || []).find((x) => x.from === currency);
    return r ? r.rate : null;
  }

  // Candidate quotes for one line, with prices converted to the tender currency.
  candidates(t, est, lineId, quotes) {
    return quotes
      .filter((q) => q.lines.some((l) => l.line_id === lineId))
      .map((q) => {
        const unit = q.lines.find((l) => l.line_id === lineId).unit_price;
        const rate = this.rate(est, q.currency, t.currency);
        return { quote_id: q.id, vendor_id: q.vendor_id, currency: q.currency, unit_price: unit, rate, unit_cost: rate === null ? null : round2(unit * rate) };
      });
  }

  // Is a reason required for this selection? Returns the reason text needed, or null.
  reasonNeeded(cands, selectedId) {
    const min = this.master.settings.min_quotes_per_line;
    const why = [];
    if (cands.length < min) why.push('only ' + cands.length + ' of ' + min + ' required quotes');
    const sel = cands.find((c) => c.quote_id === selectedId);
    const lowest = Math.min(...cands.map((c) => c.unit_cost));
    if (sel && sel.unit_cost > lowest + 0.005) why.push('not the lowest price');
    return why.length ? why.join(' and ') : null;
  }

  // Recalculate every line cost and the totals (in place).
  computeEstimate(t, boq, est) {
    const quotes = this.quotes(t.id);
    const qty = new Map(boq.lines.map((l) => [l.line_id, l.qty]));
    let cost = 0;
    let missing = 0;
    for (const l of est.lines) {
      const cands = this.candidates(t, est, l.line_id, quotes);
      l.quotes_count = cands.length;
      l.fx_missing = [...new Set(cands.filter((c) => c.unit_cost === null).map((c) => c.currency))];
      const sel = cands.find((c) => c.quote_id === l.selected_quote_id);
      if (!sel) { l.selected_quote_id = null; l.unit_cost = null; l.total_cost = null; missing++; continue; }
      l.unit_cost = sel.unit_cost;
      l.total_cost = sel.unit_cost === null ? null : round2(sel.unit_cost * qty.get(l.line_id));
      l.reason_needed = cands.every((c) => c.unit_cost !== null) ? this.reasonNeeded(cands, sel.quote_id) : null;
      if (l.total_cost === null) missing++; else cost += l.total_cost;
    }
    const itemsCost = round2(cost);
    const designCost = est.design ? round2(est.design.lines.reduce((sum, l) => sum + l.amount, 0)) : 0;
    cost = itemsCost + designCost;
    const m = est.markups;
    const overhead = round2(cost * m.overhead_pct / 100);
    const contingency = round2(cost * m.contingency_pct / 100);
    const margin = round2((cost + overhead + contingency) * m.margin_pct / 100);
    est.totals = { items_cost: itemsCost, design_cost: designCost, cost: round2(cost), overhead, contingency, margin, tender_price: round2(cost + overhead + contingency + margin), lines_missing: missing };
    return est;
  }

  estimateView(t) {
    const est = this.estimate(t.id, t.boq_current_rev);
    if (!est) return null;
    const quotes = this.quotes(t.id);
    return { ...est, candidates: Object.fromEntries(est.lines.map((l) => [l.line_id, this.candidates(t, est, l.line_id, quotes)])) };
  }

  async addQuote(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      this.master.company(input.vendor_id, 'vendor', 'Vendor');
      if (!validDate(input.date)) throw new RuleError('Quote date is mandatory.');
      if (input.date > this.today()) throw new RuleError('Quote date cannot be in the future.');
      if (!this.master.isCurrency(input.currency)) throw new RuleError('Quote currency must be picked from the list.');
      if (!Array.isArray(input.lines) || !input.lines.length) throw new RuleError('The quote must price at least one BOQ line.');
      const ids = new Set(boq.lines.map((l) => l.line_id));
      const lines = [];
      for (const l of input.lines) {
        if (!ids.has(l.line_id)) throw new RuleError('Line ' + l.line_id + ' is not in BOQ Rev ' + boq.rev + '.');
        const price = Number(l.unit_price);
        if (!(price > 0)) throw new RuleError('Unit prices must be greater than 0.');
        if (lines.some((x) => x.line_id === l.line_id)) throw new RuleError('A line is priced twice in the same quote.');
        lines.push({ line_id: l.line_id, unit_price: price });
      }
      const quotes = this.quotes(id);
      const doc = file ? this.addDoc(id, user, 'vendor_quote', file) : null;
      const q = {
        id: 'QT-' + pad(quotes.reduce((mx, x) => Math.max(mx, Number(x.id.slice(3))), 0) + 1, 4),
        vendor_id: input.vendor_id, date: input.date, currency: input.currency, ref: String(input.ref || '').trim(),
        doc_id: doc && doc.id, boq_rev: boq.rev, lines, added_by: user.id, added_at: this.stamp(),
      };
      quotes.push(q);
      this.store.writeJson(this.f(id, 'quotes.json'), quotes);
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'quote_added', { quote_id: q.id, vendor_id: q.vendor_id, currency: q.currency, lines: lines.length });
      return q;
    });
  }

  async deleteQuote(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      const quotes = this.quotes(id);
      const q = quotes.find((x) => x.id === input.quote_id);
      if (!q) throw new RuleError('Quote not found.');
      if (q.boq_rev !== boq.rev) throw new RuleError('Quotes from earlier revisions are kept for the record and cannot be deleted.');
      if (est.lines.some((l) => l.selected_quote_id === q.id)) throw new RuleError('This quote is selected on a line. Select another quote first.');
      this.store.writeJson(this.f(id, 'quotes.json'), quotes.filter((x) => x.id !== q.id));
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'quote_deleted', { quote_id: q.id, reason: String(input.reason || '').trim() });
      return q;
    });
  }

  async setFx(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      if (!Array.isArray(input.rates)) throw new RuleError('Exchange rates are missing.');
      const rates = [];
      for (const r of input.rates) {
        if (!this.master.isCurrency(r.from) || r.from === t.currency) throw new RuleError('Invalid currency in exchange rates.');
        if (!(Number(r.rate) > 0)) throw new RuleError('Exchange rate for ' + r.from + ' must be greater than 0.');
        if (!validDate(r.date)) throw new RuleError('Exchange rate date for ' + r.from + ' is mandatory.');
        if (r.date > this.today()) throw new RuleError('Exchange rate date for ' + r.from + ' cannot be in the future.');
        if (rates.some((x) => x.from === r.from)) throw new RuleError(r.from + ' appears twice.');
        rates.push({ from: r.from, to: t.currency, rate: Number(r.rate), date: r.date });
      }
      est.fx = rates;
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'fx_set', { rates });
      return est;
    });
  }

  async setMarkups(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      const m = {};
      for (const k of ['overhead_pct', 'contingency_pct', 'margin_pct']) {
        const v = Number(input[k]);
        if (!(Number.isFinite(v) && v >= 0 && v <= 100)) throw new RuleError(k.replace('_pct', '') + ' % must be between 0 and 100.');
        m[k] = v;
      }
      est.markups = m;
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'markups_set', m);
      return est;
    });
  }

  async selectQuote(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      const line = est.lines.find((l) => l.line_id === input.line_id);
      if (!line) throw new RuleError('Line not found in the estimate.');
      const cands = this.candidates(t, est, line.line_id, this.quotes(id));
      const sel = cands.find((c) => c.quote_id === input.quote_id);
      if (!sel) throw new RuleError('That quote does not price this line.');
      const noRate = cands.filter((c) => c.rate === null).map((c) => c.currency);
      if (noRate.length) throw new RuleError('Add the exchange rate for ' + [...new Set(noRate)].join(', ') + ' first, so quotes can be compared.');
      const needed = this.reasonNeeded(cands, sel.quote_id);
      const reason = String(input.reason || '').trim();
      if (needed && !reason) throw new RuleError('A reason is mandatory for this selection (' + needed + ').');
      line.selected_quote_id = sel.quote_id;
      line.selection_reason = needed ? reason : null;
      this.computeEstimate(t, boq, est);
      this.saveEstimate(t, est);
      this.log(id, user, 'quote_selected', { line_id: line.line_id, quote_id: sel.quote_id, reason: line.selection_reason, reason_needed: needed });
      return est;
    });
  }

  async completeEstimate(user, id) {
    return this.store.withLock(id, () => {
      const { t, boq, est } = this.estimationContext(user, id);
      this.computeEstimate(t, boq, est);
      const item = new Map(boq.lines.map((l) => [l.line_id, l.item_no]));
      const errs = [];
      for (const l of est.lines) {
        if (!l.selected_quote_id) errs.push('Item ' + item.get(l.line_id) + ': no quote selected.');
        else if (l.fx_missing.length) errs.push('Item ' + item.get(l.line_id) + ': exchange rate missing for ' + l.fx_missing.join(', ') + '.');
        else if (l.reason_needed && !l.selection_reason) errs.push('Item ' + item.get(l.line_id) + ': reason needed (' + l.reason_needed + ').');
      }
      if (errs.length) throw new RuleError('Estimate is not complete:\n• ' + errs.slice(0, 12).join('\n• ') + (errs.length > 12 ? '\n• … and ' + (errs.length - 12) + ' more' : ''));
      est.items_status = 'complete';
      this.saveEstimate(t, est);
      this.log(id, user, 'items_estimate_completed', { boq_rev: boq.rev, items_cost: est.totals.items_cost, waiting_for: est.design && est.design.status !== 'complete' ? 'TECH' : null });
      this.finishIfReady(t, est, user);
      return t;
    });
  }

  async returnToBd(user, id, input) {
    return this.store.withLock(id, () => {
      const { t, est } = this.estimationContext(user, id, ['PROC', 'TECH'], false);
      if (user.department === 'TECH' && !est.design) throw new RuleError('Engineering design is not in the scope of this tender.');
      if (blank(input.comment)) throw new RuleError('A comment is mandatory: tell BD what is missing or unclear.');
      est.status = 'returned_to_bd';
      est.returned = { by: user.id, at: this.stamp(), comment: input.comment.trim() };
      this.saveEstimate(t, est);
      t.step = 'extract';
      this.save(t);
      this.log(id, user, 'returned_to_bd', { boq_rev: est.boq_rev, comment: input.comment.trim(), from: 'estimation', to: 'extract', notify: ['BD'] });
      return t;
    });
  }

  // ---------- Step 4: Submission ----------
  async submit(user, id, input, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering');
      this.requireStep(t, 'submission');
      const est = this.estimate(id, t.boq_current_rev);
      if (!est || est.status !== 'complete') throw new RuleError('The latest BOQ revision has no completed estimate.');
      if (!validDate(input.date)) throw new RuleError('Submission date is mandatory.');
      if (input.date > this.today()) throw new RuleError('Submission date cannot be in the future.');
      if (input.date > t.dates.submission_deadline) throw new RuleError('Submission date is after the deadline. Change the deadline first (with the reason).');
      if (!file) throw new RuleError('Proof of submission (file) is mandatory.');
      const doc = this.addDoc(id, user, 'submission_proof', file);
      t.dates.submitted = input.date;
      t.submission = { date: input.date, proof_doc_id: doc.id, boq_rev: t.boq_current_rev, tender_price: est.totals.tender_price, currency: t.currency, by: user.id };
      t.status = 'submitted';
      this.save(t);
      this.log(id, user, 'status_changed', { from: 'tendering', to: 'submitted', date: input.date, doc_id: doc.id, tender_price: est.totals.tender_price });
      return t;
    });
  }

  // ---------- Status decisions (BD only) ----------
  async hold(user, id, input) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering', 'submitted');
      const r = this.master.reason('hold', input.reason_code);
      if (blank(input.note)) throw new RuleError('A note is mandatory to put the tender on hold.');
      t.hold = { reason_code: r.code, note: input.note.trim(), since: this.today(), previous_step: t.step, previous_status: t.status };
      const from = t.status;
      t.status = 'on_hold';
      this.save(t);
      this.log(id, user, 'status_changed', { from, to: 'on_hold', reason_code: r.code, note: t.hold.note, step: t.step });
      return t;
    });
  }

  async resume(user, id, input) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'on_hold');
      if (blank(input.note)) throw new RuleError('A resume note is mandatory.');
      const h = t.hold;
      const step = input.resume_step || h.previous_step;
      if (!STEPS.includes(step)) throw new RuleError('Pick the step to resume at.');
      if (STEPS.indexOf(step) > STEPS.indexOf(h.previous_step)) throw new RuleError('Cannot resume at a later step than where the tender was (' + STEP_LABELS[h.previous_step] + ').');
      const status = step === h.previous_step ? h.previous_status : 'tendering';
      let newRev = null;
      if (step === 'extract' && t.boq_current_rev !== null && this.boq(id, t.boq_current_rev).locked) {
        newRev = this.createRev(t, user, 'rework', 'Resumed from hold: ' + input.note.trim());
      }
      if (step === 'estimation' && h.previous_step !== 'estimation') {
        // Going back from submission to estimation: reopen the completed estimate.
        const est = this.estimate(id, t.boq_current_rev);
        est.status = 'in_progress';
        est.items_status = 'in_progress';
        if (est.design) est.design.status = 'in_progress';
        this.saveEstimate(t, est);
      }
      const held = daysBetween(h.since, this.today());
      t.status = status;
      t.step = step;
      t.hold = null;
      if (status === 'tendering' && h.previous_status === 'submitted') { t.submission = null; t.dates.submitted = null; }
      this.save(t);
      this.log(id, user, 'status_changed', { from: 'on_hold', to: status, resume_step: step, note: input.note.trim(), hold_reason_code: h.reason_code, hold_days: held, new_boq_rev: newRev });
      return t;
    });
  }

  async close(user, id, input) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'tendering', 'submitted', 'on_hold');
      const r = this.master.reason('close', input.reason_code);
      if (blank(input.note)) throw new RuleError('A note is mandatory to close the tender.');
      const from = t.status;
      t.close = { reason_code: r.code, note: input.note.trim(), date: this.today(), step: t.step, previous_status: from };
      t.status = 'closed';
      t.hold = null;
      this.save(t);
      this.log(id, user, 'status_changed', { from, to: 'closed', reason_code: r.code, note: t.close.note });
      return t;
    });
  }

  async award(user, id, input, file) {
    this.requireDept(user, 'BD');
    return this.store.withLock(id, () => {
      const t = this.load(id);
      this.requireStatus(t, 'submitted');
      if (!file) throw new RuleError('The Letter of Award (LOA) file is mandatory.');
      const value = Number(input.value);
      if (!(value > 0)) throw new RuleError('Award value is mandatory and must be greater than 0.');
      const currency = input.currency || t.currency;
      if (!this.master.isCurrency(currency)) throw new RuleError('Award currency must be picked from the list.');
      if (!validDate(input.date)) throw new RuleError('Award date is mandatory.');
      if (input.date < t.dates.submitted) throw new RuleError('Award date cannot be before the submission date.');
      if (input.date > this.today()) throw new RuleError('Award date cannot be in the future.');
      const rev = input.boq_rev === undefined || input.boq_rev === '' ? t.boq_current_rev : Number(input.boq_rev);
      const est = this.estimate(id, rev);
      if (!est || est.status !== 'complete') throw new RuleError('The awarded BOQ revision must have a completed estimate.');
      const doc = this.addDoc(id, user, 'loa', file);
      t.award = { loa_doc_id: doc.id, value, currency, date: input.date, boq_rev: rev, note: String(input.note || '').trim() };
      t.status = 'awarded';
      t.step = 'handed_over';
      this.save(t);
      const handoff = this.buildAwardHandoff(t, user);
      this.store.writeJson(this.f(id, 'handoff/award.json'), handoff);
      this.log(id, user, 'status_changed', { from: 'submitted', to: 'awarded', value, currency, date: input.date, boq_rev: rev, doc_id: doc.id, handoff: 'handoff/award.json' });
      return t;
    });
  }

  // The package the Award stage receives. A snapshot: later stages never edit tender files.
  buildAwardHandoff(t, user) {
    const boq = this.boq(t.id, t.award.boq_rev);
    const est = this.estimate(t.id, t.award.boq_rev);
    const quotes = this.quotes(t.id);
    const usedQuotes = new Set(est.lines.map((l) => l.selected_quote_id));
    return {
      schema: 1,
      from_stage: 'tender',
      to_stage: 'award',
      status: 'waiting',
      created_at: this.stamp(),
      created_by: user.id,
      tender_id: t.id,
      tender: {
        name: t.name, client_id: t.client_id, client_ref: t.client_ref, consultant_id: t.consultant_id,
        bd_owner_id: t.bd_owner_id, currency: t.currency, scope: t.scope, dates: t.dates,
      },
      award: t.award,
      submitted: t.submission,
      boq: { rev: boq.rev, lines: boq.lines.map(({ change, ...l }) => l) },
      estimate: { boq_rev: est.boq_rev, design: est.design, fx: est.fx, markups: est.markups, totals: est.totals, lines: est.lines.map((l) => ({ line_id: l.line_id, selected_quote_id: l.selected_quote_id, unit_cost: l.unit_cost, total_cost: l.total_cost, selection_reason: l.selection_reason })) },
      vendor_quotes: quotes.filter((q) => usedQuotes.has(q.id)),
      documents: this.docs(t.id).map((d) => ({ ...d, path: path.posix.join('tenders', t.id, 'documents', d.file) })),
      consumed_by: null,
    };
  }

  // A closed tender is final. A re-tender is a new tender linked to it, with its data copied.
  async retender(user, id, input) {
    this.requireDept(user, 'BD');
    const old = this.load(id);
    this.requireStatus(old, 'closed');
    if (!validDate(input.submission_deadline)) throw new RuleError('Submission deadline of the new tender is mandatory.');
    const ref = String(input.client_ref || '').trim();
    if (!ref) throw new RuleError("Client's reference of the new tender is mandatory.");
    const oldDocs = this.docs(id).filter((d) => ['tender_invitation', 'tender_document', 'addendum'].includes(d.type));
    if (!oldDocs.length) throw new RuleError('The old tender has no tender documents to copy.');
    const fs = require('fs');
    const files = oldDocs.map((d) => ({ originalname: d.name, buffer: fs.readFileSync(this.store.p(this.f(id, 'documents/' + d.file))) }));
    return this.create(user, {
      name: input.name || old.name, client_id: old.client_id, client_ref: ref,
      submission_deadline: input.submission_deadline, currency: old.currency, linked_tender_id: id,
    }, files).then((t) => this.store.withLock(t.id, () => {
      t.consultant_id = old.consultant_id;
      t.scope = JSON.parse(JSON.stringify(old.scope));
      if (old.boq_current_rev !== null) {
        const b = this.boq(id, old.boq_current_rev);
        t.next_line_seq = 1;
        const lines = b.lines.map(({ line_id, change, ...l }) => l);
        this.save(t);
        this.writeLines(t, user, lines, 'boq_copied');
      }
      this.save(t);
      this.log(id, user, 'retendered_as', { new_tender_id: t.id });
      return t;
    }));
  }
}

module.exports = { TenderService, STEPS, STEP_LABELS, STATUSES, FINAL, DOC_TYPES };
