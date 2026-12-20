'use strict';
// Stage 8: PO issue & vendor acknowledgement (docs/stage-08-issue.md). Added to ProjectService.
//
// When a project PO revision is released (client approved / not needed), one PO per vendor is made
// from it: only that vendor's items, prices and terms. Number PO-<project no.>-<vendor code>-<packages>.
//   to_issue (Procurement: upload the signed PDF sent, issue date, answer expected by)
//   -> issued (waiting for the vendor; overdue after the expected date)
//   -> Procurement records the vendor's answer with its date; the vendor's file is required unless it rejects:
//        accepted                 -> binding (all binding: Stage 9, handover to the Project Manager)
//        accepted with deviations -> Technical first if item / model deviates, then the Project Manager:
//                                    accepted -> binding (deviations recorded); not accepted -> as rejected
//        rejected                 -> cancelled
// Cancelled: the vendor PO's packages go back to RFQ (Procurement -> Technical -> PM), then a new project
// PO revision goes through Project Control, the CPO and the client again. On release, only the items
// not on a live vendor PO get a new vendor PO; the other vendors' POs stay as they are.
// Same vendor and packages again: same number, next revision (Rev 01). Nothing is overwritten.
//
// File: projects/<PRJ>/vendor-pos.json  { schema, project_id, pos: [VendorPo] }

const { RuleError, NotFoundError } = require('./errors');

const VPO_STATUS = { to_issue: 'To issue', issued: 'Issued: waiting for the vendor', tech: 'Deviations: Technical review', pm: 'Deviations: Project Manager decides', binding: 'Binding', cancelled: 'Cancelled' };
const VPO_WHO = { to_issue: 'PROC', issued: 'PROC', tech: 'TECH', pm: 'PM' };
const DEVIATIONS = [['delivery', 'Delivery'], ['price', 'Price'], ['payment', 'Payment terms'], ['quantity', 'Quantity'], ['item', 'Item / model'], ['incoterm', 'Incoterm'], ['other', 'Other']];
const LIVE = (x) => x.status !== 'cancelled';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pad2 = (n) => String(n).padStart(2, '0');
const clone = (x) => JSON.parse(JSON.stringify(x));

const methods = {
  vpoFile(id) { return this.store.readJson(this.f(id, 'vendor-pos.json'), null); },
  writeVpo(id, f) { this.store.writeJson(this.f(id, 'vendor-pos.json'), f); },
  vpoLabel(x) { return x.number + ' Rev ' + pad2(x.rev); },
  vendorCode(vid) {
    const c = this.master.companies.find((x) => x.id === vid) || {};
    return c.code || String(c.name || vid).replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  },
  vpoActors(id) {
    const f = this.vpoFile(id);
    return f ? [...new Set(f.pos.map((x) => VPO_WHO[x.status]).filter(Boolean))] : [];
  },
  vpoCounts(id) {
    const f = this.vpoFile(id);
    if (!f) return null;
    const live = f.pos.filter(LIVE);
    const c = { total: live.length, binding: 0, to_issue: 0, issued: 0, deviations: 0, tech: 0, pm: 0, overdue: 0, cancelled: f.pos.length - live.length };
    for (const x of live) {
      if (x.status === 'binding') c.binding++;
      else if (x.status === 'to_issue') c.to_issue++;
      else if (x.status === 'issued') { c.issued++; if (x.issue.expected_by < this.today()) c.overdue++; }
      else { c.deviations++; c[x.status]++; }
    }
    return c;
  },
  vpoView(p) {
    const f = this.vpoFile(p.id);
    if (!f) return null;
    return f.pos.map((x) => ({ ...x, label: this.vpoLabel(x), status_label: VPO_STATUS[x.status], with: VPO_WHO[x.status] || null,
      overdue: x.status === 'issued' && x.issue.expected_by < this.today() }));
  },

  // Called when a project PO revision is released: one vendor PO per vendor for every item that is not
  // already on a live vendor PO (the first release: all items).
  createVendorPos(user, p, po, cur) {
    const f = this.vpoFile(p.id) || { schema: 1, project_id: p.id, pos: [] };
    const covered = new Set(f.pos.filter(LIVE).flatMap((x) => x.lines.map((l) => l.line_id + '|' + l.vendor_id)));
    const byVendor = new Map();
    for (const l of cur.lines) {
      if (covered.has(l.line_id + '|' + l.vendor_id)) continue;
      if (!byVendor.has(l.vendor_id)) byVendor.set(l.vendor_id, []);
      byVendor.get(l.vendor_id).push(l);
    }
    const order = Object.keys(cur.source);
    // Cancelled vendor POs not replaced yet: the new POs that take over their packages point back to them.
    const open = f.pos.filter((y) => y.status === 'cancelled' && !y.replaced_by);
    const made = [];
    for (const [vid, lines] of byVendor) {
      const pkgs = [...new Set(lines.map((l) => l.package))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const number = 'PO-' + p.id.replace(/^PRJ-/, '') + '-' + this.vendorCode(vid) + '-' + pkgs.join('+');
      const rev = f.pos.filter((x) => x.number === number).length;
      const totals = {};
      for (const l of lines) totals[l.currency] = round2((totals[l.currency] || 0) + l.total);
      const x = {
        number, rev, vendor_id: vid, packages: pkgs, status: 'to_issue',
        from_po: { number: po.number, rev: cur.rev }, created_at: this.stamp(), created_by: user.id,
        lines: clone(lines), terms: clone(cur.vendors.filter((v) => v.vendor_id === vid && pkgs.includes(v.package))),
        fields: clone(cur.fields), totals, cost: round2(lines.reduce((s, l) => s + l.cost, 0)),
        source: Object.fromEntries(pkgs.map((c) => [c, cur.source[c]])),
        replaces: open.filter((y) => y.packages.some((c) => pkgs.includes(c))).map((y) => this.vpoLabel(y)),
        issue: null, ack: null, tech: null, pm: null, cancel: null,
      };
      f.pos.push(x);
      made.push(x);
    }
    for (const y of open) { const by = made.filter((x) => x.replaces.includes(this.vpoLabel(y))).map((x) => this.vpoLabel(x)); if (by.length) y.replaced_by = by; }
    this.writeVpo(p.id, f);
    if (made.length) this.log(p.id, user, 'vendor_pos_created', { po: po.number, rev: cur.rev, vendor_pos: made.map((x) => ({ label: this.vpoLabel(x), vendor_id: x.vendor_id, packages: x.packages })), notify: ['PROC'] });
    return made;
  },

  // Items already on a live vendor PO cannot go back to RFQ from a project PO rejection.
  lockedPackages(id) {
    const f = this.vpoFile(id);
    const m = new Map();
    if (f) for (const x of f.pos.filter(LIVE)) for (const c of x.packages) m.set(c, x);
    return m;
  },

  vpoContext(user, id, input, depts, status) {
    this.requireDept(user, ...depts);
    const p = this.load(id);
    this.requireStatus(p, 'active');
    const f = this.vpoFile(id);
    const x = f && f.pos.find((y) => y.number === input.number && y.rev === Number(input.rev));
    if (!x) throw new NotFoundError('Vendor PO ' + (input.number || '') + ' Rev ' + pad2(input.rev || 0) + ' not found.');
    if (!status.includes(x.status)) throw new RuleError(this.vpoLabel(x) + ' is "' + VPO_STATUS[x.status] + '".');
    return { p, f, x };
  },

  // ---------- Procurement: issue (signed PDF sent to the vendor) ----------
  async issueVendorPo(user, id, input, file) {
    const { readRef, poRef } = require('./po-pdf');
    return this.store.withLock(id, () => {
      const { p, f, x } = this.vpoContext(user, id, input, ['PROC'], ['to_issue']);
      const date = this.checkDate(input.issue_date, 'Issue date');
      const due = this.checkDate(input.expected_by, 'Answer expected by');
      if (date > this.today()) throw new RuleError('The issue date cannot be in the future.');
      if (due < date) throw new RuleError('"Answer expected by" cannot be before the issue date.');
      const label = this.vpoLabel(x);
      if (!file) throw new RuleError('Upload the PO PDF sent to the vendor (Download PDF of ' + label + ', signed / stamped).');
      if (Buffer.from(file.buffer).subarray(0, 5).toString('latin1') !== '%PDF-') throw new RuleError('The PO sent to the vendor must be a PDF file.');
      const ref = readRef(file.buffer);
      if (ref && (ref.number !== x.number || ref.rev !== x.rev)) throw new RuleError('This file is ' + poRef(ref.number, ref.rev) + ', not ' + label + '. Download the PDF of ' + label + ' and upload that one.');
      const ref_check = ref ? 'matched' : 'not_found';
      const doc = this.addProjectDoc(id, user, 'vendor_po', file, { vendor_po: label, ref_check });
      x.issue = { date, expected_by: due, note: String(input.note || '').trim(), doc_id: doc.id, ref_check, by: user.id, at: this.stamp() };
      x.status = 'issued';
      this.writeVpo(id, f);
      this.save(p);
      this.log(id, user, 'vendor_po_issued', { vendor_po: label, vendor_id: x.vendor_id, date, expected_by: due, doc_id: doc.id, ref_check });
      return x;
    });
  },

  // ---------- Procurement: the vendor's answer ----------
  async vendorAck(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, x } = this.vpoContext(user, id, input, ['PROC'], ['issued']);
      const result = input.result;
      if (!['accepted', 'deviations', 'rejected'].includes(result)) throw new RuleError('Choose the vendor\'s answer: accepted, accepted with deviations, or rejected.');
      const date = this.checkDate(input.date, 'Answer date');
      if (date > this.today()) throw new RuleError('The answer date cannot be in the future.');
      if (date < x.issue.date) throw new RuleError('The answer date cannot be before the PO was issued (' + x.issue.date + ').');
      if (!file && result !== 'rejected') throw new RuleError('Attach the vendor\'s answer (signed PO, letter or e-mail): required when the vendor accepts.');
      const comment = String(input.comment || '').trim();
      const a = { result, date, comment, by: user.id, at: this.stamp() };
      if (result === 'deviations') {
        const devs = [...new Set(input.deviations || [])];
        if (!devs.length) throw new RuleError('Tick what deviates from the PO.');
        for (const d of devs) if (!DEVIATIONS.some(([c]) => c === d)) throw new RuleError('Pick the deviations from the list.');
        if (!comment) throw new RuleError('Describe the deviations in the comment.');
        a.deviations = devs;
      }
      if (result === 'rejected') {
        a.reason_code = this.master.reason('vendor_reject', input.reason_code).code;
        if (!comment) throw new RuleError('A comment is mandatory when the vendor rejects.');
      }
      const label = this.vpoLabel(x);
      const doc = file ? this.addProjectDoc(id, user, 'vendor_ack', file, { vendor_po: label }) : null;
      a.doc_id = doc ? doc.id : null;
      x.ack = a;
      this.log(id, user, 'vendor_ack', { vendor_po: label, vendor_id: x.vendor_id, result, date, deviations: a.deviations, reason_code: a.reason_code, comment, doc_id: a.doc_id,
        notify: result === 'deviations' ? [a.deviations.includes('item') ? 'TECH' : 'PM'] : result === 'accepted' ? ['PM'] : ['PM', 'TECH'] });
      if (result === 'accepted') this.makeBinding(user, p, f, x);
      else if (result === 'deviations') { x.status = a.deviations.includes('item') ? 'tech' : 'pm'; this.writeVpo(id, f); this.save(p); }
      else this.cancelVendorPo(user, p, f, x, 'rejected', { reason_code: a.reason_code, comment });
      return x;
    });
  },

  // ---------- Technical: item / model deviations ----------
  async vendorTech(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, x } = this.vpoContext(user, id, input, ['TECH'], ['tech']);
      if (!['accepted', 'not_accepted'].includes(input.result)) throw new RuleError('Choose: technically acceptable or not.');
      const comment = String(input.comment || '').trim();
      if (input.result === 'not_accepted' && !comment) throw new RuleError('A comment is mandatory: why is the offered item not acceptable?');
      x.tech = { result: input.result, comment, by: user.id, at: this.stamp() };
      x.status = 'pm';
      this.writeVpo(id, f);
      this.save(p);
      this.log(id, user, 'vendor_tech', { vendor_po: this.vpoLabel(x), result: input.result, comment, notify: ['PM'] });
      return x;
    });
  },

  // ---------- Project Manager: decides on all deviations ----------
  async vendorPm(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, x } = this.vpoContext(user, id, input, ['PM'], ['pm']);
      if (!['accepted', 'not_accepted'].includes(input.result)) throw new RuleError('Choose: accept the deviations or not.');
      const comment = String(input.comment || '').trim();
      if (input.result === 'not_accepted' && !comment) throw new RuleError('A comment is mandatory when the deviations are not accepted.');
      if (input.result === 'accepted' && x.tech && x.tech.result === 'not_accepted' && !comment) throw new RuleError('Technical did not accept the offered item: a comment is mandatory to accept it anyway.');
      x.pm = { result: input.result, comment, by: user.id, at: this.stamp() };
      this.log(id, user, 'vendor_pm', { vendor_po: this.vpoLabel(x), result: input.result, comment, notify: ['PROC'] });
      if (input.result === 'accepted') this.makeBinding(user, p, f, x);
      else this.cancelVendorPo(user, p, f, x, 'deviations_not_accepted', { comment });
      return x;
    });
  },

  makeBinding(user, p, f, x) {
    x.status = 'binding';
    x.binding_at = this.stamp();
    this.writeVpo(p.id, f);
    const all = p.step === 'ready_for_issue' && f.pos.filter(LIVE).every((y) => y.status === 'binding');
    if (all) { p.step = 'handover'; p.stage = 'handover'; }
    this.save(p);
    this.log(p.id, user, 'vendor_po_binding', { vendor_po: this.vpoLabel(x), vendor_id: x.vendor_id, deviations: x.ack.deviations || null, notify: ['PM'] });
    if (all) this.log(p.id, user, 'vendor_pos_all_binding', { from: 'ready_for_issue', to: 'handover', count: f.pos.filter(LIVE).length, notify: ['PM'] });
  },

  // The vendor PO is cancelled and its packages go back to RFQ. A project PO revision still in progress
  // (approvals or client) is withdrawn: the next one is released after these packages are approved again.
  cancelVendorPo(user, p, f, x, why, info) {
    const label = this.vpoLabel(x);
    x.status = 'cancelled';
    x.cancel = { why, ...info, at: this.stamp(), by: user.id };
    this.writeVpo(p.id, f);
    const r = this.rfqFile(p.id);
    for (const c of x.packages) {
      const q = r.packages[c];
      if (q.status !== 'approved') continue; // already reopened by another cancellation
      this.nextRev(q, q.revisions[q.revisions.length - 1]);
      q.draft.reopen = { by: 'VENDOR', vendor_po: label, vendor_id: x.vendor_id, why, reason_code: info.reason_code || null, comment: info.comment || '', at: x.cancel.at };
    }
    this.writeRfq(p.id, r);
    const from = p.step;
    let withdrawn = null;
    const po = this.poFile(p.id);
    const cur = po && po.revisions[po.revisions.length - 1];
    if (cur && ['proc', 'pc', 'cpo', 'approved', 'client'].includes(cur.status)) {
      cur.status = 'withdrawn';
      cur.withdrawn = { by_vendor_po: label, at: x.cancel.at };
      this.writePo(p.id, po);
      withdrawn = cur.rev;
    }
    p.step = 'rfq'; p.stage = 'rfq';
    this.save(p);
    this.log(p.id, user, 'vendor_po_cancelled', { vendor_po: label, vendor_id: x.vendor_id, why, packages: x.packages, reason_code: info.reason_code, comment: info.comment, withdrawn_po_rev: withdrawn, from, to: 'rfq', notify: ['PROC', 'TECH', 'PM'] });
  },
};

module.exports = { installVendorPo: (cls) => Object.assign(cls.prototype, methods), VPO_STATUS, DEVIATIONS };
