'use strict';
// Stage 5: PO / Contract and Stage 6: PO approvals (docs/stage-05-po.md). Added to ProjectService.
//
// One PO per project, generated from the approved CBE result of every package (nothing re-entered).
//   PM releases it (all packages approved)  ->  Procurement completes the PO data and sends it
//   ->  Project Control approves  ->  CPO approves  ->  waits for client approval (Stage 7).
// A rejection (reason from a list + comment) is routed by its reason:
//   rfq: the approver ticks the packages concerned; only those reopen as a new CBE revision
//        (Procurement -> Technical -> PM). When all are approved again PM releases PO Rev n+1.
//   po:  Procurement edits the PO itself (Rev n+1) and sends it to Project Control again.
// Nothing is overwritten: every PO revision keeps its lines, terms, data and both decisions.
//
// File: projects/<PRJ>/po.json  { schema, project_id, number, revisions: [PoRev] }

const { RuleError, ForbiddenError } = require('./errors');

const PO_STATUS = { proc: 'Procurement: complete the PO', pc: 'Project Control approval', cpo: 'CPO approval', approved: 'Approved: client approval to decide', client: 'With the client', released: 'Released: vendor POs (Stage 8)', rejected: 'Rejected', withdrawn: 'Withdrawn: a vendor rejected its PO' };
const PO_WHO = { proc: 'PROC', pc: 'PC', cpo: 'CPO', approved: 'PM', client: 'PM' };
const FIELDS = ['type', 'site', 'care_of', 'client_contract_no', 'vat'];
const blank = (s) => s === undefined || s === null || String(s).trim() === '';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const clone = (x) => JSON.parse(JSON.stringify(x));

const methods = {
  poFile(id) { return this.store.readJson(this.f(id, 'po.json'), null); },
  writePo(id, po) { this.store.writeJson(this.f(id, 'po.json'), po); },
  poCurrent(id) { const po = this.poFile(id); return po && po.revisions.length ? po.revisions[po.revisions.length - 1] : null; },
  poActors(id) { const c = this.poCurrent(id); return c && PO_WHO[c.status] ? [PO_WHO[c.status]] : []; },
  poLabel(po, rev) { return po.number + ' Rev ' + String(rev).padStart(2, '0'); },

  poView(p) {
    const po = this.poFile(p.id);
    if (!po) return null;
    const revisions = po.revisions.map((r) => ({ ...r, label: this.poLabel(po, r.rev), status_label: PO_STATUS[r.status], with: PO_WHO[r.status] || null }));
    return { number: po.number, current: revisions[revisions.length - 1], revisions };
  },

  // Build a PO revision from the approved revision of every package.
  buildPoRev(p, r, rev, prevFields) {
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    const lines = []; const vendors = []; const source = {};
    let cost = 0; let est = 0;
    const byVendor = {}; const byPackage = {};
    for (const q of this.rfqView(p)) {
      const v = r.packages[q.code].revisions[r.packages[q.code].revisions.length - 1];
      source[q.code] = { name: q.name, cbe_rev: v.rev, package_rev: q.package_rev };
      const rate = (c) => (c === p.currency ? 1 : (v.fx.find((x) => x.from === c) || {}).rate);
      for (const lid of q.items) {
        const l = byLine.get(lid); const it = v.items[lid];
        const total = round2(it.unit_price * l.qty);
        const c = round2(total * rate(it.currency));
        cost += c; est += l.est_total_cost || 0;
        byVendor[it.vendor_id] = round2((byVendor[it.vendor_id] || 0) + c);
        byPackage[q.code] = round2((byPackage[q.code] || 0) + c);
        lines.push({ line_id: lid, item_no: l.item_no, description: l.description, qty: l.qty, unit: l.unit, package: q.code, cbe_rev: v.rev,
          vendor_id: it.vendor_id, unit_price: it.unit_price, currency: it.currency, rate: rate(it.currency), total, cost: c, est_cost: l.est_total_cost || 0, offered: it.offered || null });
      }
      for (const [vid, t] of Object.entries(v.vendors)) vendors.push({ package: q.code, cbe_rev: v.rev, vendor_id: vid, ...clone(t) });
    }
    return {
      rev, status: 'proc', created_at: this.stamp(), source, lines, vendors,
      totals: { cost: round2(cost), est_cost: round2(est), diff: round2(cost - est), contract_value: p.contract.value, by_vendor: byVendor, by_package: byPackage },
      fields: prevFields ? clone(prevFields) : { type: null, site: null, care_of: null, client_contract_no: '', vat: null },
      submitted_at: null, submitted_by: null, pc: null, cpo: null, client: null,
    };
  },

  // ---------- PM: Release PO (every package approved) ----------
  async releasePo(user, id) {
    this.requireDept(user, 'PM');
    return this.store.withLock(id, () => {
      const p = this.load(id);
      this.requireStatus(p, 'active');
      if (p.step !== 'ready_for_po') throw new RuleError('The PO can be released only when every package is approved by the Project Manager.');
      const r = this.rfqFile(id);
      if (!r || !Object.values(r.packages).every((q) => q.status === 'approved')) throw new RuleError('Every package must be approved first.');
      const po = this.poFile(id) || { schema: 1, project_id: id, number: 'PO-' + id + '-01', revisions: [] };
      const prev = po.revisions[po.revisions.length - 1];
      const rev = this.buildPoRev(p, r, po.revisions.length, prev && prev.fields);
      rev.created_by = user.id;
      po.revisions.push(rev);
      this.writePo(id, po);
      p.step = 'po'; p.stage = 'po';
      this.save(p);
      this.log(id, user, 'po_released', { po: po.number, rev: rev.rev, packages: Object.fromEntries(Object.entries(rev.source).map(([k, v]) => [k, v.cbe_rev])), cost: rev.totals.cost, currency: p.currency, from: 'ready_for_po', to: 'po', notify: ['PROC'] });
      return rev;
    });
  },

  poContext(user, id, depts, status) {
    this.requireDept(user, ...depts);
    const p = this.load(id);
    this.requireStatus(p, 'active');
    if (p.step !== 'po') throw new RuleError('The project has no PO in progress.');
    const po = this.poFile(id);
    const cur = po.revisions[po.revisions.length - 1];
    if (cur.status !== status) throw new RuleError(this.poLabel(po, cur.rev) + ' is at "' + PO_STATUS[cur.status] + '".');
    return { p, po, cur };
  },

  checkField(k, v) {
    const L = this.master.lists;
    const pick = (list, what) => { if (!L[list].some((x) => x.code === v)) throw new RuleError('Pick the ' + what + ' from the list.'); };
    if (k === 'type') pick('po_types', 'PO type');
    if (k === 'site') pick('delivery_sites', 'delivery site');
    if (k === 'care_of') pick('care_of', 'care-of party');
    if (k === 'vat') pick('vat', 'VAT status');
    if (k === 'client_contract_no' && String(v).length > 60) throw new RuleError('Client contract no.: 60 characters at most.');
  },

  // ---------- Procurement: complete the PO data (partial saves allowed) ----------
  async savePo(user, id, input) {
    return this.store.withLock(id, () => {
      const { po, cur } = this.poContext(user, id, ['PROC'], 'proc');
      for (const k of FIELDS) {
        if (input[k] === undefined) continue;
        const v = blank(input[k]) ? (k === 'client_contract_no' ? '' : null) : String(input[k]).trim();
        if (v) this.checkField(k, v);
        cur.fields[k] = v;
      }
      this.writePo(id, po);
      return cur;
    });
  },

  async submitPo(user, id) {
    return this.store.withLock(id, () => {
      const { p, po, cur } = this.poContext(user, id, ['PROC'], 'proc');
      const LABEL = { type: 'PO type', site: 'delivery site', care_of: 'care-of party', client_contract_no: 'client contract no.', vat: 'VAT' };
      const miss = FIELDS.filter((k) => blank(cur.fields[k])).map((k) => LABEL[k]);
      if (miss.length) throw new RuleError('Cannot send to Project Control yet: ' + miss.join(', ') + ' missing.');
      cur.status = 'pc'; cur.submitted_at = this.stamp(); cur.submitted_by = user.id;
      this.writePo(id, po);
      p.stage = 'approval';
      this.save(p);
      this.log(id, user, 'po_submitted', { po: po.number, rev: cur.rev, cost: cur.totals.cost, currency: p.currency, notify: ['PC'] });
      return cur;
    });
  },

  // ---------- Project Control, then CPO: approve or reject ----------
  async poDecision(user, id, input) {
    const role = user.department;
    if (!['PC', 'CPO'].includes(role)) throw new ForbiddenError('Only Project Control or the CPO approve POs.');
    return this.store.withLock(id, () => {
      const { p, po, cur } = this.poContext(user, id, [role], role === 'PC' ? 'pc' : 'cpo');
      const ok = input.result === 'approved';
      if (!ok && input.result !== 'rejected') throw new RuleError('Choose: approve or reject.');
      const d = { result: input.result, comment: String(input.comment || '').trim(), by: user.id, at: this.stamp() };
      const label = this.poLabel(po, cur.rev);
      if (ok) {
        cur[role.toLowerCase()] = d;
        if (role === 'PC') cur.status = 'cpo';
        else { cur.status = 'approved'; p.step = 'client_approval'; p.stage = 'client'; }
        this.writePo(id, po);
        this.save(p);
        this.log(id, user, 'po_approved', { po: po.number, rev: cur.rev, role, comment: d.comment, notify: role === 'PC' ? ['CPO'] : ['PM', 'PROC'] });
        if (role === 'CPO') this.log(id, user, 'po_completed', { po: po.number, rev: cur.rev, from: 'po', to: 'client_approval', notify: ['PM'] });
        return cur;
      }
      const reason = this.master.reason('po_reject', input.reason_code);
      if (reason.client_only) throw new RuleError('"' + reason.label + '" is a client reason.');
      if (!d.comment) throw new RuleError('A comment is mandatory when rejecting: say what must change.');
      this.routeRejection(user, p, po, cur, role, d, reason, input, (x) => { cur[role.toLowerCase()] = x; });
      return cur;
    });
  },

  // A rejection (Project Control, CPO or the client) is routed by its reason. `set` stores the decision.
  //   rfq: the ticked packages reopen as a new CBE revision (Procurement -> Technical -> PM); PM then releases Rev n+1.
  //   po:  Rev n+1 is made at once for Procurement, who fixes the PO data and sends it to Project Control again.
  routeRejection(user, p, po, cur, by, d, reason, input, set) {
    const id = p.id;
    const label = this.poLabel(po, cur.rev);
    d.reason_code = reason.code; d.route = reason.route;
    const from = p.step;
    if (reason.route === 'rfq') {
      const codes = [...new Set(input.packages || [])];
      if (!codes.length) throw new RuleError('Tick the package(s) the rejection is about: only those go back to Procurement, Technical and the Project Manager.');
      for (const c of codes) if (!cur.source[c]) throw new RuleError('Package ' + c + ' is not in ' + label + '.');
      const locked = this.lockedPackages(id);
      for (const c of codes) if (locked.has(c)) throw new RuleError(cur.source[c].name + ' is already on vendor PO ' + this.vpoLabel(locked.get(c)) + ': it cannot go back to RFQ from here.');
      d.packages = codes;
      set(d); cur.status = 'rejected';
      const r = this.rfqFile(id);
      for (const c of codes) {
        const q = r.packages[c];
        this.nextRev(q, q.revisions[q.revisions.length - 1]);
        q.draft.reopen = { by, po: po.number, po_rev: cur.rev, reason_code: reason.code, comment: d.comment, at: d.at };
      }
      this.writeRfq(id, r);
      this.writePo(id, po);
      p.step = 'rfq'; p.stage = 'rfq';
      this.save(p);
      this.log(id, user, 'po_rejected', { po: po.number, rev: cur.rev, role: by, reason_code: reason.code, route: 'rfq', packages: codes, comment: d.comment, from, to: 'rfq', notify: ['PROC', 'TECH', 'PM'] });
    } else {
      set(d); cur.status = 'rejected';
      const next = { ...clone(cur), rev: cur.rev + 1, status: 'proc', created_at: d.at, created_by: user.id, edit_of: cur.rev, submitted_at: null, submitted_by: null, pc: null, cpo: null, client: null };
      po.revisions.push(next);
      this.writePo(id, po);
      p.step = 'po'; p.stage = 'po';
      this.save(p);
      this.log(id, user, 'po_rejected', { po: po.number, rev: cur.rev, role: by, reason_code: reason.code, route: 'po', comment: d.comment, next_rev: next.rev, from, to: 'po', notify: ['PROC'] });
    }
  },

  // ---------- Stage 7: Client approval (Project Manager) ----------
  clientContext(user, id, status) {
    this.requireDept(user, 'PM');
    const p = this.load(id);
    this.requireStatus(p, 'active');
    if (p.step !== 'client_approval') throw new RuleError('The PO is not at client approval.');
    const po = this.poFile(id);
    const cur = po.revisions[po.revisions.length - 1];
    if (cur.status !== status) throw new RuleError(this.poLabel(po, cur.rev) + ' is at "' + PO_STATUS[cur.status] + '".');
    return { p, po, cur };
  },
  checkDate(v, what) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || Number.isNaN(Date.parse(v))) throw new RuleError(what + ': pick a date.');
    return v;
  },
  released(user, p, po, cur, how) {
    cur.status = 'released';
    this.writePo(p.id, po);
    p.step = 'ready_for_issue'; p.stage = 'issue';
    this.log(p.id, user, 'po_ready_for_issue', { po: po.number, rev: cur.rev, how, from: 'client_approval', to: 'ready_for_issue', notify: ['PROC'] });
    this.createVendorPos(user, p, po, cur);
    this.save(p);
  },

  // Client approval not needed for this PO: reason from the list.
  async clientNotNeeded(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, po, cur } = this.clientContext(user, id, 'approved');
      const r = this.master.reason('client_not_needed', input.reason_code);
      cur.client = { needed: false, reason_code: r.code, note: String(input.note || '').trim(), by: user.id, at: this.stamp() };
      this.log(id, user, 'client_not_needed', { po: po.number, rev: cur.rev, reason_code: r.code, note: cur.client.note });
      this.released(user, p, po, cur, 'not_needed');
      return cur;
    });
  },

  // Sent to the client: the Project Manager uploads the PO PDF that was sent (downloaded from the PO tab,
  // possibly signed / stamped). Its printed reference is checked against this revision.
  async sendToClient(user, id, input, file) {
    const { readRef, poRef } = require('./po-pdf');
    return this.store.withLock(id, () => {
      const { p, po, cur } = this.clientContext(user, id, 'approved');
      const sent = this.checkDate(input.sent_date, 'Sent date');
      const due = this.checkDate(input.expected_by, 'Answer expected by');
      if (sent > this.today()) throw new RuleError('The sent date cannot be in the future.');
      if (due < sent) throw new RuleError('"Answer expected by" cannot be before the sent date.');
      const label = poRef(po.number, cur.rev);
      if (!file) throw new RuleError('Upload the PO PDF you sent to the client (Download PDF of ' + label + ', signed / stamped if needed).');
      if (Buffer.from(file.buffer).subarray(0, 5).toString('latin1') !== '%PDF-') throw new RuleError('The PO sent to the client must be a PDF file.');
      const ref = readRef(file.buffer);
      if (ref && (ref.number !== po.number || ref.rev !== cur.rev)) throw new RuleError('This file is ' + poRef(ref.number, ref.rev) + ', not ' + label + '. Download the PDF of ' + label + ' and upload that one.');
      const ref_check = ref ? 'matched' : 'not_found';
      const doc = this.addProjectDoc(id, user, 'po_pdf', file, { po_rev: cur.rev, ref: label, ref_check });
      cur.client = { needed: true, sent_date: sent, expected_by: due, note: String(input.note || '').trim(), doc_id: doc.id, ref: label, ref_check, by: user.id, at: this.stamp(), answer: null };
      cur.status = 'client';
      this.writePo(id, po);
      this.save(p);
      this.log(id, user, 'po_sent_to_client', { po: po.number, rev: cur.rev, sent_date: sent, expected_by: due, doc_id: doc.id, ref_check, note: cur.client.note });
      return cur;
    });
  },

  // The client's answer, recorded by the Project Manager (the client's file is required unless it rejects).
  async clientAnswer(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, po, cur } = this.clientContext(user, id, 'client');
      const ok = ['approved', 'approved_comments'].includes(input.result);
      if (!ok && input.result !== 'rejected') throw new RuleError('Choose the client\'s answer: approved, approved with comments, or rejected.');
      const date = this.checkDate(input.date, 'Answer date');
      if (date > this.today()) throw new RuleError('The answer date cannot be in the future.');
      if (date < cur.client.sent_date) throw new RuleError('The answer date cannot be before the PO was sent (' + cur.client.sent_date + ').');
      if (!file && input.result !== 'rejected') throw new RuleError('Attach the client\'s answer (letter, email or signed PO): required when the client approves.');
      const comment = String(input.comment || '').trim();
      if (input.result !== 'approved' && !comment) throw new RuleError(input.result === 'rejected' ? 'A comment is mandatory: what does the client want changed?' : 'Write the client\'s comments.');
      const reason = input.result === 'rejected' ? this.master.reason('po_reject', input.reason_code) : null;
      if (reason && reason.route === 'rfq' && !(input.packages || []).length) throw new RuleError('Tick the package(s) the rejection is about: only those go back to Procurement, Technical and the Project Manager.');
      const doc = file ? this.addProjectDoc(id, user, 'client_answer', file, { po_rev: cur.rev }) : null;
      const d = { result: input.result, date, comment, doc_id: doc ? doc.id : null, by: user.id, at: this.stamp() };
      if (ok) {
        cur.client.answer = d;
        this.log(id, user, 'client_answer', { po: po.number, rev: cur.rev, result: d.result, date, comment, doc_id: d.doc_id });
        this.released(user, p, po, cur, d.result);
        return cur;
      }
      this.log(id, user, 'client_answer', { po: po.number, rev: cur.rev, result: 'rejected', date, comment, doc_id: d.doc_id });
      this.routeRejection(user, p, po, cur, 'CLIENT', d, reason, input, (x) => { cur.client.answer = x; });
      return cur;
    });
  },
};

module.exports = { installPo: (cls) => Object.assign(cls.prototype, methods), PO_STATUS };
