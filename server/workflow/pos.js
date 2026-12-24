'use strict';
// Stages 5–9: purchase orders, one per package and vendor (docs/stage-05-po.md). Added to ProjectService.
//
// When the Project Manager approves a package in RFQ, a DRAFT PO is made for each vendor of that package:
//   PO-<project no.>-<package>-<vendor code>-R<rev>      e.g. PO-2605-VLV-EVG-R00
// Each revision goes through:
//   draft    Procurement completes the PO data, may change unit prices and terms (an item / model change
//            needs Technical first), downloads the PDF, sends it (upload of the file sent)
//   review   the vendor (answer recorded by Procurement), Project Control and the CPO, IN PARALLEL;
//            approved only when all three approve the same revision
//   approved the Project Manager: client approval not needed (reason) or sent to the client
//   client   the client's answer (recorded by the Project Manager)
//   to_ack   Procurement sends the approved PO for the vendor's acknowledgement (mandatory)
//   ack      the vendor acknowledges (signed file) -> binding; asks for an edit -> new revision
//   binding  handed over: the PM acknowledges receipt (Procurement's part ends); after that,
//            changes only as a Request for Variation (vendor -> PM -> Procurement):
//            an addendum (price, quantity, delivery, payment, incoterm; never the item) approved by the PM
// Any change before the acknowledgement is a NEW REVISION that goes round again from the draft:
//   vendor comments, a Project Control / CPO / client rejection for price, terms or PO data, an edit request.
// A vendor that refuses to supply, or a rejection for "vendor" / "technical", cancels the PO and sends its
// package back to RFQ (Procurement -> Technical -> PM); the new approval makes the next PO.
// Nothing is overwritten: every revision keeps its lines, terms, data and every decision.
//
// File: projects/<PRJ>/pos.json  { schema: 2, project_id, pos: [Po] }

const { RuleError, NotFoundError, ForbiddenError } = require('./errors');
const { COUNTRIES, cleanDelivery, cleanPayment } = require('./terms');

const PO_STATUS = {
  draft: 'Draft: Procurement', review: 'With the vendor, Project Control and the CPO', approved: 'Approved: client decision (PM)',
  client: 'With the client', to_ack: 'Approved and signed: send for the vendor\'s acknowledgement', ack: 'Waiting for the vendor\'s acknowledgement',
  binding: 'Binding', superseded: 'Superseded by the next revision', rejected: 'Rejected: next revision', cancelled: 'Cancelled: package back to RFQ',
};
const FIELDS = ['type', 'site', 'care_of', 'client_contract_no', 'vat'];
const FIELD_LABEL = { type: 'PO type', site: 'delivery site', care_of: 'care-of party', client_contract_no: 'client contract no.', vat: 'VAT' };
const DEVIATIONS = [['price', 'Price'], ['quantity', 'Quantity'], ['delivery', 'Delivery'], ['payment', 'Payment terms'], ['incoterm', 'Incoterm'], ['item', 'Item / model'], ['data', 'PO data'], ['other', 'Other']];
const RFV_CHANGES = [['price', 'Price'], ['quantity', 'Quantity'], ['delivery', 'Delivery'], ['payment', 'Payment terms'], ['incoterm', 'Incoterm']];
const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP'];
const TERMS = ['delivery', 'payment_terms', 'incoterm', 'origin', 'validity'];
const OPEN = ['draft', 'review', 'approved', 'client', 'to_ack', 'ack'];
const blank = (s) => s === undefined || s === null || String(s).trim() === '';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pad2 = (n) => String(n).padStart(2, '0');
const clone = (x) => JSON.parse(JSON.stringify(x));
const isPdf = (f) => f && Buffer.from(f.buffer).subarray(0, 5).toString('latin1') === '%PDF-';
const cur = (s) => s.revisions[s.revisions.length - 1];

const methods = {
  posFile(id) { return this.store.readJson(this.f(id, 'pos.json'), null); },
  writePos(id, f) { this.store.writeJson(this.f(id, 'pos.json'), f); },
  poLabel(s, rev) { return s.number + '-R' + pad2(rev === undefined ? cur(s).rev : rev); },
  vendorCode(vid) {
    const c = this.master.companies.find((x) => x.id === vid) || {};
    return c.code || String(c.name || vid).replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  },
  checkDate(v, what) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || Number.isNaN(Date.parse(v))) throw new RuleError(what + ': pick a date.');
    return v;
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

  // Who must act now, for placement ("Your work").
  poActors(id) {
    const f = this.posFile(id);
    const a = new Set();
    if (!f) return [];
    for (const s of f.pos) {
      if (s.status === 'cancelled') continue;
      const r = cur(s);
      if (r.status === 'draft') a.add(r.tech_check && !r.tech_check.result ? 'TECH' : 'PROC');
      if (r.status === 'review') { if (!r.vendor) a.add('PROC'); if (!r.pc) a.add('PC'); if (!r.cpo) a.add('CPO'); }
      if (['approved', 'client'].includes(r.status)) a.add('PM');
      if (['to_ack', 'ack'].includes(r.status)) a.add('PROC');
      if (r.status === 'binding' && !s.received) a.add('PM');
      const v = (s.rfv || []).find((x) => !['refused', 'attached'].includes(x.status));
      if (v) a.add(v.status === 'proc' ? 'PROC' : 'PM');
    }
    return [...a];
  },

  // Counts for lists, banners and "Your work".
  poCounts(id) {
    const f = this.posFile(id);
    if (!f) return null;
    const c = { total: 0, draft: 0, tech: 0, review: 0, vendor: 0, pc: 0, cpo: 0, approved: 0, client: 0, client_overdue: 0, to_ack: 0, ack: 0, ack_overdue: 0, review_overdue: 0, binding: 0, to_receive: 0, cancelled: 0, rfv_pm: 0, rfv_proc: 0 };
    const today = this.today();
    for (const s of f.pos) {
      if (s.status === 'cancelled') { c.cancelled++; continue; }
      c.total++;
      const r = cur(s);
      if (r.status === 'draft') { if (r.tech_check && !r.tech_check.result) c.tech++; else c.draft++; }
      if (r.status === 'review') { c.review++; if (!r.vendor) { c.vendor++; if (r.sent.expected_by < today) c.review_overdue++; } if (!r.pc) c.pc++; if (!r.cpo) c.cpo++; }
      if (r.status === 'approved') c.approved++;
      if (r.status === 'client') { c.client++; if (r.client.expected_by < today) c.client_overdue++; }
      if (r.status === 'to_ack') c.to_ack++;
      if (r.status === 'ack') { c.ack++; if (r.ack_sent.expected_by < today) c.ack_overdue++; }
      if (r.status === 'binding') { c.binding++; if (!s.received) c.to_receive++; }
      for (const v of s.rfv || []) { if (['logged', 'pm_review'].includes(v.status)) c.rfv_pm++; if (v.status === 'proc') c.rfv_proc++; }
    }
    return c;
  },

  // Answers past their expected date: [{ po, kind: vendor|client|ack, date, who }] (deadline notifications).
  poOverdue(id) {
    const f = this.posFile(id);
    const today = this.today();
    const out = [];
    for (const s of (f && f.pos) || []) {
      if (s.status === 'cancelled') continue;
      const r = cur(s); const po = this.poLabel(s);
      if (r.status === 'review' && !r.vendor && r.sent.expected_by < today) out.push({ po, kind: 'vendor', date: r.sent.expected_by, who: 'PROC' });
      if (r.status === 'client' && r.client.expected_by < today) out.push({ po, kind: 'client', date: r.client.expected_by, who: 'PM' });
      if (r.status === 'ack' && r.ack_sent.expected_by < today) out.push({ po, kind: 'ack', date: r.ack_sent.expected_by, who: 'PROC' });
    }
    return out;
  },

  // What the screens show: every PO with its revisions, status label and the effective terms after addenda.
  posView(p) {
    const f = this.posFile(p.id);
    if (!f) return null;
    const today = this.today();
    return f.pos.map((s) => {
      const r = cur(s);
      return {
        ...s, label: this.poLabel(s), status: s.status === 'cancelled' ? 'cancelled' : r.status,
        status_label: s.status === 'cancelled' ? PO_STATUS.cancelled : r.status === 'draft' && r.tech_check && !r.tech_check.result ? 'Draft: Technical checks the item change' : r.status === 'binding' && !s.received ? 'Binding: PM to acknowledge receipt' : PO_STATUS[r.status],
        overdue: (r.status === 'review' && !r.vendor && r.sent.expected_by < today) || (r.status === 'client' && r.client.expected_by < today) || (r.status === 'ack' && r.ack_sent.expected_by < today),
        revisions: s.revisions.map((x) => ({ ...x, label: this.poLabel(s, x.rev), status_label: PO_STATUS[x.status], signatures: this.poSignatures(s, x, p.client_id) })),
        effective: r.status === 'binding' ? this.effective(s) : null,
      };
    });
  },

  // The binding revision with every attached addendum applied.
  effective(s) {
    const r = cur(s);
    const e = { lines: clone(r.lines), terms: clone(r.terms) };
    for (const a of s.addenda || []) this.applyChanges(e, a.changes);
    e.totals = this.totals(e.lines);
    return e;
  },
  applyChanges(e, ch) {
    for (const [lid, x] of Object.entries(ch.lines || {})) {
      const l = e.lines.find((y) => y.line_id === lid);
      if (!l) continue;
      if (x.unit_price !== undefined) l.unit_price = x.unit_price;
      if (x.qty !== undefined) l.qty = x.qty;
      l.total = round2(l.unit_price * l.qty); l.cost = round2(l.total * l.rate);
    }
    for (const k of TERMS) if (ch.terms && ch.terms[k] !== undefined) e.terms[k] = clone(ch.terms[k]);
  },
  totals(lines) {
    const by = {};
    for (const l of lines) by[l.currency] = round2((by[l.currency] || 0) + l.total);
    return { by_currency: by, cost: round2(lines.reduce((t, l) => t + l.cost, 0)), est_cost: round2(lines.reduce((t, l) => t + (l.est_cost || 0), 0)) };
  },

  // ---------- made when the Project Manager approves a package ----------
  // One PO per vendor of the package, for the lines not already on a live PO. A PO of the same package and
  // vendor that was cancelled earlier continues with its next revision (same number).
  createPackagePos(user, p, q) {
    const f = this.posFile(p.id) || { schema: 2, project_id: p.id, pos: [] };
    const v = q.revisions[q.revisions.length - 1];
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    const covered = new Set(f.pos.filter((s) => s.status !== 'cancelled').flatMap((s) => cur(s).lines.map((l) => l.line_id)));
    const byVendor = new Map();
    for (const lid of Object.keys(v.items)) {
      if (covered.has(lid) || !byLine.has(lid)) continue;
      const vid = v.items[lid].vendor_id;
      if (!byVendor.has(vid)) byVendor.set(vid, []);
      byVendor.get(vid).push(lid);
    }
    // PO data: start from the last PO of the project that has it, so Procurement does not type it again.
    const known = [...f.pos].reverse().map((s) => cur(s).fields).find((x) => x && FIELDS.every((k) => !blank(x[k])));
    const made = [];
    for (const [vid, lids] of byVendor) {
      const rate = (c) => (c === p.currency ? 1 : (v.fx.find((x) => x.from === c) || {}).rate || 1);
      const lines = lids.map((lid) => {
        const l = byLine.get(lid); const it = v.items[lid];
        const total = round2(it.unit_price * l.qty);
        return { line_id: lid, item_no: l.item_no, description: l.description, qty: l.qty, unit: l.unit, unit_price: it.unit_price, currency: it.currency,
          rate: rate(it.currency), total, cost: round2(total * rate(it.currency)), est_cost: l.est_total_cost || 0,
          model: (it.offered && it.offered.make_model) || '', offered: it.offered || null };
      });
      const t = v.vendors[vid] || {};
      const rev = {
        rev: 0, status: 'draft', why: 'approved', created_at: this.stamp(), created_by: user.id, cbe_rev: v.rev,
        lines, terms: { offer_ref: t.offer_ref, offer_date: t.offer_date, delivery: clone(t.delivery), payment_terms: clone(t.payment_terms), incoterm: t.incoterm, origin: t.origin, validity: t.validity },
        fields: known ? clone(known) : { type: null, site: null, care_of: null, client_contract_no: '', vat: null },
        totals: this.totals(lines), tech_check: null, sent: null, vendor: null, pc: null, cpo: null, client: null, ack_sent: null, ack: null,
      };
      const number = 'PO-' + p.id.replace(/^PRJ-/, '') + '-' + q.code + '-' + this.vendorCode(vid);
      let s = f.pos.find((x) => x.number === number);
      if (s) { // re-approved after its cancellation: next revision of the same PO
        rev.rev = cur(s).rev + 1; rev.why = 're_approved'; rev.from_rev = cur(s).rev;
        s.status = 'live'; s.cancel_history = (s.cancel_history || []).concat(s.cancel ? [s.cancel] : []); s.cancel = null;
        s.revisions.push(rev);
      } else {
        s = { number, package: q.code, package_name: q.name, vendor_id: vid, status: 'live', created_at: this.stamp(), revisions: [rev], rfv: [], addenda: [], cancel: null };
        f.pos.push(s);
      }
      made.push(s);
    }
    this.writePos(p.id, f);
    if (made.length) this.log(p.id, user, 'po_drafts_created', { package: q.code, pos: made.map((s) => ({ label: this.poLabel(s), vendor_id: s.vendor_id })), notify: ['PROC'] });
    return made;
  },

  // The project's step once RFQ is under way: rfq (a package not approved), po (POs in progress), shipping (all binding).
  poStep(p) {
    const r = this.rfqFile(p.id);
    if (!r || !['rfq', 'po', 'shipping'].includes(p.step)) return;
    const from = p.step;
    let to = 'po';
    if (!Object.values(r.packages).every((q) => q.status === 'approved')) to = 'rfq';
    else {
      const f = this.posFile(p.id);
      const live = f ? f.pos.filter((s) => s.status !== 'cancelled') : [];
      const lines = new Set(live.filter((s) => cur(s).status === 'binding' && s.received).flatMap((s) => cur(s).lines.map((l) => l.line_id)));
      const all = Object.values(r.packages).every((q) => Object.keys(q.revisions[q.revisions.length - 1].items).every((lid) => lines.has(lid)));
      if (all && live.length) to = 'shipping';
    }
    p.step = to; p.stage = { rfq: 'rfq', po: 'po', shipping: 'shipping' }[to];
    return from !== to ? { from, to } : null;
  },

  poContext(user, id, number, depts, statuses) {
    this.requireDept(user, ...depts);
    const p = this.load(id);
    this.requireStatus(p, 'active');
    const f = this.posFile(id);
    const s = f && f.pos.find((x) => x.number === number);
    if (!s) throw new NotFoundError('PO ' + (number || '') + ' not found.');
    if (s.status === 'cancelled') throw new RuleError(s.number + ' is cancelled: its package went back to RFQ.');
    const r = cur(s);
    if (statuses && !statuses.includes(r.status)) throw new RuleError(this.poLabel(s) + ' is "' + PO_STATUS[r.status] + '".');
    return { p, f, s, r };
  },
  finish(user, p, f, event, extra) {
    this.writePos(p.id, f);
    const step = this.poStep(p);
    this.save(p);
    if (event) this.log(p.id, user, event, extra);
    if (step && step.to === 'shipping') this.log(p.id, user, 'pos_all_binding', { from: step.from, to: 'shipping', notify: ['PM', 'PROC'] });
  },

  // A new revision for Procurement, copied from the current one. The current one is closed.
  newRev(user, s, why, closeAs = 'superseded') {
    const r = cur(s);
    r.status = closeAs; r.closed_at = this.stamp();
    const n = { ...clone(r), rev: r.rev + 1, status: 'draft', why, from_rev: r.rev, created_at: this.stamp(), created_by: user.id,
      tech_check: null, sent: null, vendor: null, pc: null, cpo: null, client: null, ack_sent: null, ack: null, closed_at: undefined };
    delete n.closed_at;
    s.revisions.push(n);
    return n;
  },

  // The PO is cancelled and its package goes back to RFQ. Other open POs of the same package are cancelled
  // too (the package is quoted again); binding POs stay.
  cancelToRfq(user, p, f, s, by, info) {
    const r = this.rfqFile(p.id);
    const q = r.packages[s.package];
    const at = this.stamp();
    const gone = [];
    for (const x of f.pos.filter((y) => y.package === s.package && y.status !== 'cancelled' && cur(y).status !== 'binding')) {
      cur(x).status = 'cancelled'; cur(x).closed_at = at;
      x.status = 'cancelled';
      x.cancel = { by, ...info, at, why: x === s ? info.why : 'package_back_to_rfq', by_po: x === s ? null : this.poLabel(s) };
      gone.push(this.poLabel(x));
    }
    if (q.status === 'approved') {
      this.nextRev(q, q.revisions[q.revisions.length - 1]);
      q.draft.reopen = { by, po: this.poLabel(s), vendor_id: s.vendor_id, why: info.why, reason_code: info.reason_code || null, comment: info.comment || '', at };
    }
    this.writeRfq(p.id, r);
    this.finish(user, p, f, 'po_cancelled', { po: this.poLabel(s), pos: gone, package: s.package, by, why: info.why, reason_code: info.reason_code || null, comment: info.comment || '', notify: ['PROC', 'TECH', 'PM'] });
  },

  // ---------- Procurement: edit the draft (PO data, unit prices, item / model, terms) ----------
  async savePoDraft(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PROC'], ['draft']);
      const fields = input.fields || {};
      for (const k of FIELDS) {
        if (fields[k] === undefined) continue;
        const v = blank(fields[k]) ? (k === 'client_contract_no' ? '' : null) : String(fields[k]).trim();
        if (v) this.checkField(k, v);
        r.fields[k] = v;
      }
      // Item / model as approved: the CBE result, or the previous revision Technical accepted.
      const prev = r.rev > 0 ? s.revisions[r.rev - 1] : null;
      for (const [lid, x] of Object.entries(input.lines || {})) {
        const l = r.lines.find((y) => y.line_id === lid);
        if (!l) throw new RuleError('Item ' + lid + ' is not on ' + this.poLabel(s) + '.');
        if (x.unit_price !== undefined) {
          const n = Number(x.unit_price);
          if (!(n > 0)) throw new RuleError('Item ' + l.item_no + ': the unit price must be more than 0.');
          l.unit_price = round2(n); l.total = round2(l.unit_price * l.qty); l.cost = round2(l.total * l.rate);
        }
        if (x.model !== undefined) l.model = String(x.model || '').trim().slice(0, 120);
      }
      const t = input.terms || {};
      const who = this.master.companyName(s.vendor_id);
      if (t.delivery !== undefined) r.terms.delivery = cleanDelivery(t.delivery, who);
      if (t.payment_terms !== undefined) r.terms.payment_terms = cleanPayment(t.payment_terms, who);
      if (t.incoterm !== undefined) { if (!INCOTERMS.includes(t.incoterm)) throw new RuleError('Pick the incoterm from the list.'); r.terms.incoterm = t.incoterm; }
      if (t.origin !== undefined) { if (!COUNTRIES.includes(t.origin)) throw new RuleError('Pick the country of origin from the list.'); r.terms.origin = t.origin; }
      if (t.validity !== undefined) r.terms.validity = this.checkDate(t.validity, 'Validity');
      r.totals = this.totals(r.lines);
      // A changed item / model needs Technical before the revision is sent.
      const base = new Map((prev || r).lines.map((l) => [l.line_id, (prev ? l.model : (l.offered && l.offered.make_model) || '')]));
      const changed = r.lines.filter((l) => (l.model || '') !== (base.get(l.line_id) || ''));
      if (!changed.length) r.tech_check = null;
      else {
        const key = changed.map((l) => l.line_id + '=' + l.model).join('|');
        if (!r.tech_check || r.tech_check.key !== key) {
          r.tech_check = { key, items: changed.map((l) => ({ line_id: l.line_id, item_no: l.item_no, model: l.model, was: base.get(l.line_id) || '' })), result: null };
          this.finish(user, p, f, 'po_tech_requested', { po: this.poLabel(s), items: r.tech_check.items, notify: ['TECH'] });
          return r;
        }
      }
      this.finish(user, p, f, null);
      return r;
    });
  },

  // ---------- Technical: an item / model change in a draft ----------
  async poTechCheck(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['TECH'], ['draft']);
      if (!r.tech_check || r.tech_check.result) throw new RuleError('Nothing waits for Technical on ' + this.poLabel(s) + '.');
      if (!['accepted', 'not_accepted'].includes(input.result)) throw new RuleError('Choose: technically acceptable or not.');
      const comment = String(input.comment || '').trim();
      if (input.result === 'not_accepted' && !comment) throw new RuleError('A comment is mandatory: why is the offered item not acceptable?');
      Object.assign(r.tech_check, { result: input.result, comment, by: user.id, at: this.stamp() });
      this.finish(user, p, f, 'po_tech_checked', { po: this.poLabel(s), result: input.result, comment, notify: ['PROC'] });
      return r;
    });
  },

  // ---------- Procurement: send the revision to the vendor, Project Control and the CPO at once ----------
  async sendPo(user, id, input, file) {
    const { readRef } = require('./po-pdf');
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PROC'], ['draft']);
      const miss = FIELDS.filter((k) => blank(r.fields[k])).map((k) => FIELD_LABEL[k]);
      if (miss.length) throw new RuleError('Cannot send yet: ' + miss.join(', ') + ' missing.');
      if (r.tech_check && r.tech_check.result !== 'accepted') throw new RuleError(r.tech_check.result ? 'Technical did not accept the item / model change: put back the approved item, or change it and ask Technical again.' : 'The item / model change waits for Technical.');
      const date = this.checkDate(input.sent_date, 'Sent date');
      const due = this.checkDate(input.expected_by, 'Vendor answer expected by');
      if (date > this.today()) throw new RuleError('The sent date cannot be in the future.');
      if (due < date) throw new RuleError('"Vendor answer expected by" cannot be before the sent date.');
      const label = this.poLabel(s);
      if (!file) throw new RuleError('Upload the PO PDF sent to the vendor (Download PDF of ' + label + ').');
      if (!isPdf(file)) throw new RuleError('The PO sent must be a PDF file.');
      const ref = readRef(file.buffer);
      if (ref && (ref.number !== s.number || ref.rev !== r.rev)) throw new RuleError('This file is ' + ref.number + '-R' + pad2(ref.rev) + ', not ' + label + '. Download the PDF of ' + label + ' and upload that one.');
      const doc = this.addProjectDoc(id, user, 'po_sent', file, { po: label, ref_check: ref ? 'matched' : 'not_found' });
      r.sent = { date, expected_by: due, note: String(input.note || '').trim(), doc_id: doc.id, ref_check: ref ? 'matched' : 'not_found', by: user.id, at: this.stamp() };
      r.status = 'review';
      this.finish(user, p, f, 'po_sent', { po: label, vendor_id: s.vendor_id, sent_date: date, expected_by: due, value: r.totals.by_currency, doc_id: doc.id, notify: ['PC', 'CPO'] });
      return r;
    });
  },

  // All three approved the same revision: the Project Manager decides on the client.
  reviewDone(user, p, f, s, r) {
    if (r.status === 'review' && r.vendor && r.vendor.result === 'accepted' && r.pc && r.cpo) {
      r.status = 'approved';
      this.log(p.id, user, 'po_approved_all', { po: this.poLabel(s), notify: ['PM'] });
    }
  },

  // ---------- Project Control / CPO: approve or reject (in parallel with the vendor) ----------
  async poReview(user, id, input) {
    const role = user.department;
    if (!['PC', 'CPO'].includes(role)) throw new ForbiddenError('Only Project Control or the CPO approve POs.');
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, [role], ['review']);
      const k = role.toLowerCase();
      if (r[k]) throw new RuleError((role === 'PC' ? 'Project Control' : 'The CPO') + ' already decided on ' + this.poLabel(s) + '.');
      const ok = input.result === 'approved';
      if (!ok && input.result !== 'rejected') throw new RuleError('Choose: approve or reject.');
      const d = { result: input.result, comment: String(input.comment || '').trim(), by: user.id, at: this.stamp() };
      const label = this.poLabel(s);
      if (ok) {
        r[k] = d;
        this.log(id, user, 'po_review', { po: label, role, result: 'approved', comment: d.comment });
        this.reviewDone(user, p, f, s, r);
        this.finish(user, p, f, null);
        return r;
      }
      const reason = this.master.reason('po_reject', input.reason_code);
      if (reason.client_only) throw new RuleError('"' + reason.label + '" is a client reason.');
      if (!d.comment) throw new RuleError('A comment is mandatory when rejecting: say what must change.');
      d.reason_code = reason.code; d.route = reason.route;
      r[k] = d;
      if (reason.route === 'rfq') { this.cancelToRfq(user, p, f, s, role, { why: 'rejected', reason_code: reason.code, comment: d.comment }); return r; }
      this.newRev(user, s, role.toLowerCase() + '_rejected', 'rejected');
      this.finish(user, p, f, 'po_review', { po: label, role, result: 'rejected', reason_code: reason.code, comment: d.comment, next: this.poLabel(s), notify: ['PROC'] });
      return r;
    });
  },

  // ---------- Procurement: the vendor's answer on the revision sent ----------
  async poVendorAnswer(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PROC'], ['review']);
      if (r.vendor) throw new RuleError('The vendor\'s answer on ' + this.poLabel(s) + ' is already recorded.');
      const result = input.result;
      if (!['accepted', 'comments', 'refused'].includes(result)) throw new RuleError('Choose the vendor\'s answer: accepted, comments (changes asked), or refused.');
      const date = this.checkDate(input.date, 'Answer date');
      if (date > this.today()) throw new RuleError('The answer date cannot be in the future.');
      if (date < r.sent.date) throw new RuleError('The answer date cannot be before the PO was sent (' + r.sent.date + ').');
      if (!file && result !== 'refused') throw new RuleError('Attach the vendor\'s answer (signed PO, letter or e-mail): required unless the vendor refuses.');
      const comment = String(input.comment || '').trim();
      const a = { result, date, comment, by: user.id, at: this.stamp() };
      if (result === 'comments') {
        const devs = [...new Set(input.deviations || [])];
        if (!devs.length) throw new RuleError('Tick what the vendor wants changed.');
        for (const d of devs) if (!DEVIATIONS.some(([c]) => c === d)) throw new RuleError('Pick the changes from the list.');
        if (!comment) throw new RuleError('Describe the vendor\'s comments.');
        a.deviations = devs;
      }
      if (result === 'refused') {
        a.reason_code = this.master.reason('vendor_reject', input.reason_code).code;
        if (!comment) throw new RuleError('A comment is mandatory when the vendor refuses.');
      }
      const label = this.poLabel(s);
      const doc = file ? this.addProjectDoc(id, user, 'po_vendor_answer', file, { po: label }) : null;
      a.doc_id = doc ? doc.id : null;
      r.vendor = a;
      this.log(id, user, 'po_vendor_answer', { po: label, vendor_id: s.vendor_id, result, date, deviations: a.deviations, reason_code: a.reason_code, comment, doc_id: a.doc_id });
      if (result === 'accepted') { this.reviewDone(user, p, f, s, r); this.finish(user, p, f, null); }
      else if (result === 'comments') { this.newRev(user, s, 'vendor_comments', 'superseded'); this.finish(user, p, f, 'po_new_rev', { po: label, next: this.poLabel(s), why: 'vendor_comments', notify: ['PC', 'CPO'] }); }
      else this.cancelToRfq(user, p, f, s, 'VENDOR', { why: 'refused', reason_code: a.reason_code, comment });
      return r;
    });
  },

  // ---------- Project Manager: client approval ----------
  async poClientNotNeeded(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PM'], ['approved']);
      const reason = this.master.reason('client_not_needed', input.reason_code);
      r.client = { needed: false, reason_code: reason.code, note: String(input.note || '').trim(), by: user.id, at: this.stamp() };
      r.status = 'to_ack';
      this.finish(user, p, f, 'po_client_not_needed', { po: this.poLabel(s), reason_code: reason.code, note: r.client.note, notify: ['PROC'] });
      return r;
    });
  },
  async poSendToClient(user, id, input, file) {
    const { readRef } = require('./po-pdf');
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PM'], ['approved']);
      const sent = this.checkDate(input.sent_date, 'Sent date');
      const due = this.checkDate(input.expected_by, 'Answer expected by');
      if (sent > this.today()) throw new RuleError('The sent date cannot be in the future.');
      if (due < sent) throw new RuleError('"Answer expected by" cannot be before the sent date.');
      const label = this.poLabel(s);
      if (!file) throw new RuleError('Upload the PO PDF you sent to the client (Download PDF of ' + label + ').');
      if (!isPdf(file)) throw new RuleError('The PO sent to the client must be a PDF file.');
      const ref = readRef(file.buffer);
      if (ref && (ref.number !== s.number || ref.rev !== r.rev)) throw new RuleError('This file is ' + ref.number + '-R' + pad2(ref.rev) + ', not ' + label + '. Download the PDF of ' + label + ' and upload that one.');
      const doc = this.addProjectDoc(id, user, 'po_client', file, { po: label, ref_check: ref ? 'matched' : 'not_found' });
      r.client = { needed: true, sent_date: sent, expected_by: due, note: String(input.note || '').trim(), doc_id: doc.id, ref_check: ref ? 'matched' : 'not_found', by: user.id, at: this.stamp(), answer: null };
      r.status = 'client';
      this.finish(user, p, f, 'po_sent_to_client', { po: label, sent_date: sent, expected_by: due, doc_id: doc.id });
      return r;
    });
  },
  async poClientAnswer(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PM'], ['client']);
      const ok = ['approved', 'approved_comments'].includes(input.result);
      if (!ok && input.result !== 'rejected') throw new RuleError('Choose the client\'s answer: approved, approved with comments, or rejected.');
      const date = this.checkDate(input.date, 'Answer date');
      if (date > this.today()) throw new RuleError('The answer date cannot be in the future.');
      if (date < r.client.sent_date) throw new RuleError('The answer date cannot be before the PO was sent (' + r.client.sent_date + ').');
      if (!file && input.result !== 'rejected') throw new RuleError('Attach the client\'s answer (letter, e-mail or signed PO): required when the client approves.');
      const comment = String(input.comment || '').trim();
      if (input.result !== 'approved' && !comment) throw new RuleError(input.result === 'rejected' ? 'A comment is mandatory: what does the client want changed?' : 'Write the client\'s comments.');
      const reason = input.result === 'rejected' ? this.master.reason('po_reject', input.reason_code) : null;
      const label = this.poLabel(s);
      const doc = file ? this.addProjectDoc(id, user, 'client_answer', file, { po: label }) : null;
      r.client.answer = { result: input.result, date, comment, doc_id: doc ? doc.id : null, reason_code: reason ? reason.code : null, by: user.id, at: this.stamp() };
      this.log(id, user, 'po_client_answer', { po: label, result: input.result, date, comment, reason_code: reason && reason.code, doc_id: r.client.answer.doc_id });
      if (ok) { r.status = 'to_ack'; this.finish(user, p, f, null); this.log(id, user, 'po_to_ack', { po: label, notify: ['PROC'] }); return r; }
      // The Project Manager's request to Procurement, routed by the client's reason.
      if (reason.route === 'rfq') { this.cancelToRfq(user, p, f, s, 'CLIENT', { why: 'client_rejected', reason_code: reason.code, comment }); return r; }
      this.newRev(user, s, 'client_rejected', 'rejected');
      this.finish(user, p, f, 'po_new_rev', { po: label, next: this.poLabel(s), why: 'client_rejected', reason_code: reason.code, comment, notify: ['PROC'] });
      return r;
    });
  },

  // ---------- Procurement: the vendor's acknowledgement (mandatory) ----------
  async poSendForAck(user, id, input, file) {
    const { readRef } = require('./po-pdf');
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PROC'], ['to_ack']);
      const date = this.checkDate(input.sent_date, 'Sent date');
      const due = this.checkDate(input.expected_by, 'Acknowledgement expected by');
      if (date > this.today()) throw new RuleError('The sent date cannot be in the future.');
      if (due < date) throw new RuleError('"Acknowledgement expected by" cannot be before the sent date.');
      const label = this.poLabel(s);
      if (!file) throw new RuleError('Upload the PO sent for acknowledgement (PDF of ' + label + ').');
      if (!isPdf(file)) throw new RuleError('The PO sent must be a PDF file.');
      const ref = readRef(file.buffer);
      if (ref && (ref.number !== s.number || ref.rev !== r.rev)) throw new RuleError('This file is ' + ref.number + '-R' + pad2(ref.rev) + ', not ' + label + '. Download the PDF of ' + label + ' and upload that one.');
      const doc = this.addProjectDoc(id, user, 'po_for_ack', file, { po: label, ref_check: ref ? 'matched' : 'not_found' });
      r.ack_sent = { date, expected_by: due, note: String(input.note || '').trim(), doc_id: doc.id, by: user.id, at: this.stamp() };
      r.status = 'ack';
      this.finish(user, p, f, 'po_sent_for_ack', { po: label, vendor_id: s.vendor_id, sent_date: date, expected_by: due, doc_id: doc.id });
      return r;
    });
  },
  async poAck(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, s, r } = this.poContext(user, id, input.number, ['PROC'], ['ack']);
      if (!['acknowledged', 'edit'].includes(input.result)) throw new RuleError('Choose: acknowledged by the vendor, or the vendor asks for an edit.');
      const date = this.checkDate(input.date, 'Date');
      if (date > this.today()) throw new RuleError('The date cannot be in the future.');
      if (date < r.ack_sent.date) throw new RuleError('The date cannot be before the PO was sent for acknowledgement (' + r.ack_sent.date + ').');
      const comment = String(input.comment || '').trim();
      const label = this.poLabel(s);
      if (input.result === 'acknowledged') {
        if (!file) throw new RuleError('Attach the vendor\'s acknowledgement (the PO signed and stamped by the vendor).');
        const doc = this.addProjectDoc(id, user, 'po_ack', file, { po: label });
        r.ack = { result: 'acknowledged', date, comment, doc_id: doc.id, by: user.id, at: this.stamp() };
        r.status = 'binding'; s.binding_at = this.stamp();
        this.finish(user, p, f, 'po_binding', { po: label, vendor_id: s.vendor_id, date, doc_id: doc.id, notify: ['PM'] }); // handed over: PM acknowledges receipt
        return r;
      }
      if (!comment) throw new RuleError('Say what the vendor wants changed.');
      const doc = file ? this.addProjectDoc(id, user, 'po_vendor_answer', file, { po: label }) : null;
      r.ack = { result: 'edit', date, comment, doc_id: doc ? doc.id : null, by: user.id, at: this.stamp() };
      this.newRev(user, s, 'ack_edit', 'superseded');
      this.finish(user, p, f, 'po_new_rev', { po: label, next: this.poLabel(s), why: 'ack_edit', comment, notify: ['PC', 'CPO', 'PM'] });
      return r;
    });
  },

  // Fake signatures (demo): every approval signs the revision automatically.
  // [{ side, signer, date (YYYY-MM-DD) | null, note }]: date null = not signed yet.
  poSignatures(s, r, clientId) {
    const d = (x) => (x ? String(x).slice(0, 10) : null);
    const vendor = this.master.companyName(s.vendor_id);
    const out = [
      { side: 'Vendor (draft accepted)', signer: 'Authorised signatory · ' + vendor, date: r.vendor && r.vendor.result === 'accepted' ? r.vendor.date : null },
      { side: 'Project Control', signer: 'Project Control', date: r.pc && r.pc.result === 'approved' ? d(r.pc.at) : null },
      { side: 'CPO', signer: 'CPO', date: r.cpo && r.cpo.result === 'approved' ? d(r.cpo.at) : null },
    ];
    if (r.client && r.client.needed) out.push({ side: 'Client', signer: 'Client representative · ' + this.master.companyName(clientId), date: r.client.answer && r.client.answer.result !== 'rejected' ? r.client.answer.date : null });
    out.push({ side: 'Vendor acknowledgement', signer: 'Authorised signatory · ' + vendor, date: r.ack && r.ack.result === 'acknowledged' ? r.ack.date : null, note: 'signed and stamped' });
    return out;
  },

  // Handover: after the vendor's acknowledgement the PM acknowledges receipt of the PO from Procurement.
  // From then on the PM deals with the vendor (Requests for Variation).
  async poReceive(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s } = this.poContext(user, id, input.number, ['PM'], ['binding']);
      if (s.received) throw new RuleError(this.poLabel(s) + ' was already received on ' + String(s.received.at).slice(0, 10) + '.');
      s.received = { by: user.id, at: this.stamp(), note: String(input.note || '').trim() };
      this.finish(user, p, f, 'po_received', { po: this.poLabel(s), vendor_id: s.vendor_id, note: s.received.note, notify: ['PROC'] });
      return s;
    });
  },

  // ---------- Request for Variation and addendum (after the acknowledgement) ----------
  rfvContext(user, id, input, depts, status) {
    const c = this.poContext(user, id, input.number, depts, ['binding']);
    const v = (c.s.rfv || []).find((x) => x.no === Number(input.rfv));
    if (!v) throw new NotFoundError('Request for Variation ' + (input.rfv || '') + ' not found on ' + c.s.number + '.');
    if (v.status !== status) throw new RuleError('RFV-' + pad2(v.no) + ' is "' + v.status + '".');
    return { ...c, v };
  },
  async logRfv(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, s } = this.poContext(user, id, input.number, ['PM'], ['binding']);
      if (!s.received) throw new RuleError('Acknowledge receipt of ' + this.poLabel(s) + ' from Procurement first.');
      if ((s.rfv || []).some((x) => !['refused', 'attached'].includes(x.status))) throw new RuleError('A Request for Variation is already open on ' + this.poLabel(s) + ': finish it first.');
      const changes = [...new Set(input.changes || [])];
      if (!changes.length) throw new RuleError('Tick what the vendor wants to change.');
      for (const c of changes) if (!RFV_CHANGES.some(([k]) => k === c)) throw new RuleError('An item / model change is not a variation: it needs a new PO through RFQ.');
      const date = this.checkDate(input.date, 'Request date');
      if (date > this.today()) throw new RuleError('The request date cannot be in the future.');
      const comment = String(input.comment || '').trim();
      if (!comment) throw new RuleError('Describe the vendor\'s request.');
      if (!file) throw new RuleError('Attach the vendor\'s request (letter or e-mail).');
      const doc = this.addProjectDoc(id, user, 'rfv', file, { po: this.poLabel(s) });
      s.rfv = s.rfv || [];
      const v = { no: s.rfv.length + 1, status: 'logged', changes, date, comment, doc_id: doc.id, by: user.id, at: this.stamp(), decision: null, draft: null, returns: [] };
      s.rfv.push(v);
      this.finish(user, p, f, 'rfv_logged', { po: this.poLabel(s), rfv: v.no, changes, comment, doc_id: doc.id });
      return v;
    });
  },
  async rfvDecision(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, v } = this.rfvContext(user, id, input, ['PM'], 'logged');
      const comment = String(input.comment || '').trim();
      if (input.result === 'refused') {
        const reason = this.master.reason('rfv_refuse', input.reason_code);
        if (!comment) throw new RuleError('A comment is mandatory when refusing the request.');
        v.decision = { result: 'refused', reason_code: reason.code, comment, by: user.id, at: this.stamp() };
        v.status = 'refused';
        this.finish(user, p, f, 'rfv_refused', { po: this.poLabel(s), rfv: v.no, reason_code: reason.code, comment });
        return v;
      }
      if (input.result !== 'to_procurement') throw new RuleError('Choose: refuse the request, or send it to Procurement for an addendum.');
      v.decision = { result: 'to_procurement', comment, by: user.id, at: this.stamp() };
      v.status = 'proc';
      v.draft = { lines: {}, terms: {} };
      this.finish(user, p, f, 'rfv_to_procurement', { po: this.poLabel(s), rfv: v.no, comment, notify: ['PROC'] });
      return v;
    });
  },
  // Procurement drafts the addendum: only what the request names (price, quantity, delivery, payment, incoterm).
  async saveAddendum(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, v } = this.rfvContext(user, id, input, ['PROC'], 'proc');
      const e = this.effective(s);
      const who = this.master.companyName(s.vendor_id);
      for (const [lid, x] of Object.entries(input.lines || {})) {
        const l = e.lines.find((y) => y.line_id === lid);
        if (!l) throw new RuleError('Item ' + lid + ' is not on ' + s.number + '.');
        const d = v.draft.lines[lid] || {};
        if (x.unit_price !== undefined && x.unit_price !== '' && x.unit_price !== null) {
          if (!v.changes.includes('price')) throw new RuleError('The request is not about price.');
          const n = Number(x.unit_price); if (!(n > 0)) throw new RuleError('Item ' + l.item_no + ': the unit price must be more than 0.');
          if (round2(n) !== l.unit_price) d.unit_price = round2(n); else delete d.unit_price;
        }
        if (x.qty !== undefined && x.qty !== '' && x.qty !== null) {
          if (!v.changes.includes('quantity')) throw new RuleError('The request is not about quantity.');
          const n = Number(x.qty); if (!(n > 0)) throw new RuleError('Item ' + l.item_no + ': the quantity must be more than 0.');
          if (n !== l.qty) d.qty = n; else delete d.qty;
        }
        if (Object.keys(d).length) v.draft.lines[lid] = d; else delete v.draft.lines[lid];
      }
      const t = input.terms || {};
      const need = (k, c) => { if (!v.changes.includes(c)) throw new RuleError('The request is not about ' + c + '.'); };
      if (t.delivery) { need('delivery', 'delivery'); v.draft.terms.delivery = cleanDelivery(t.delivery, who); }
      if (t.payment_terms) { need('payment_terms', 'payment'); v.draft.terms.payment_terms = cleanPayment(t.payment_terms, who); }
      if (t.incoterm) { need('incoterm', 'incoterm'); if (!INCOTERMS.includes(t.incoterm)) throw new RuleError('Pick the incoterm from the list.'); v.draft.terms.incoterm = t.incoterm; }
      if (input.note !== undefined) v.draft.note = String(input.note || '').trim();
      this.finish(user, p, f, null);
      return v;
    });
  },
  async submitAddendum(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, f, s, v } = this.rfvContext(user, id, input, ['PROC'], 'proc');
      if (!Object.keys(v.draft.lines).length && !Object.keys(v.draft.terms).length) throw new RuleError('The addendum changes nothing yet.');
      if (!file) throw new RuleError('Attach the addendum signed by the vendor.');
      const doc = this.addProjectDoc(id, user, 'addendum', file, { po: this.poLabel(s), rfv: v.no });
      v.submitted = { doc_id: doc.id, by: user.id, at: this.stamp() };
      v.status = 'pm_review';
      this.finish(user, p, f, 'addendum_submitted', { po: this.poLabel(s), rfv: v.no, doc_id: doc.id, notify: ['PM'] });
      return v;
    });
  },
  async addendumDecision(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, f, s, v } = this.rfvContext(user, id, input, ['PM'], 'pm_review');
      const comment = String(input.comment || '').trim();
      if (input.result === 'returned') {
        if (!comment) throw new RuleError('A comment is mandatory when returning the addendum.');
        v.returns.push({ comment, by: user.id, at: this.stamp() });
        v.status = 'proc';
        this.finish(user, p, f, 'addendum_returned', { po: this.poLabel(s), rfv: v.no, comment, notify: ['PROC'] });
        return v;
      }
      if (input.result !== 'approved') throw new RuleError('Choose: approve the addendum, or return it to Procurement.');
      const before = this.effective(s).totals;
      s.addenda = s.addenda || [];
      const a = { no: s.addenda.length + 1, rfv: v.no, changes: clone(v.draft), doc_id: v.submitted.doc_id, approved_by: user.id, at: this.stamp(), comment };
      a.label = this.poLabel(s) + '-A' + pad2(a.no);
      s.addenda.push(a);
      a.value_before = before.by_currency; a.value_after = this.effective(s).totals.by_currency;
      v.status = 'attached'; v.addendum = a.label;
      this.finish(user, p, f, 'addendum_attached', { po: this.poLabel(s), rfv: v.no, addendum: a.label, value_before: a.value_before, value_after: a.value_after, comment, notify: ['PROC', 'PC'] });
      return a;
    });
  },
};

module.exports = { installPos: (cls) => Object.assign(cls.prototype, methods), PO_STATUS, DEVIATIONS, RFV_CHANGES };
