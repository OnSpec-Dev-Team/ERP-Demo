'use strict';
// Stage 4: RFQ & evaluation (docs/stage-04-rfq.md). Added to ProjectService.
//
// One RFQ per released package. Vendor communication (sending RFQs, offers, negotiation) happens
// OUTSIDE the demo. Procurement comes back with the CBE result: a vendor per item (items can be split
// across vendors) and each vendor's commercial terms. Every submission is a revision (Rev 0, 1, 2…):
//   Procurement submits  ->  Technical reviews (TBE: accept / reject)  ->  PM final approval (approve / return)
// A rejection or a return opens the next revision for Procurement, starting from the last one.
// Each approved package gets its draft PO(s) at once (Stage 5, pos.js).
//
// File: projects/<PRJ>/rfq.json  { schema, packages: { <code>: Rfq } }
//   Rfq = { code, name, package_rev, status: cbe|tbe|pm|approved, rev, draft, revisions: [...] }

const { RuleError } = require('./errors');
const { COUNTRIES, cleanDelivery, cleanPayment, cleanOffered } = require('./terms');

const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP'];
const RFQ_STATUS = { cbe: 'Procurement: CBE result', tbe: 'Technical review (TBE)', pm: 'PM final approval', approved: 'Approved' };
const WHO = { cbe: 'PROC', tbe: 'TECH', pm: 'PM' };
const blank = (s) => s === undefined || s === null || String(s).trim() === '';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));
// The offer file is optional (demo): uploaded or not, the result can be sent.
const VENDOR_FIELDS = ['offer_ref', 'offer_date', 'delivery', 'payment_terms', 'incoterm', 'origin', 'validity'];

const methods = {
  rfqFile(id) { return this.store.readJson(this.f(id, 'rfq.json'), null); },
  writeRfq(id, r) { this.store.writeJson(this.f(id, 'rfq.json'), r); },
  pdocs(id) { return this.store.readJson(this.f(id, 'documents/index.json'), []); },

  addProjectDoc(id, user, type, file, link = {}) {
    if (!file || !file.buffer || !file.buffer.length) throw new RuleError('The file is empty.');
    const index = this.pdocs(id);
    const docId = 'PDOC-' + String(index.length + 1).padStart(4, '0');
    const rel = 'files/' + docId + '_' + String(file.originalname || 'file').replace(/[^\w.\-]+/g, '_').slice(0, 80);
    this.store.writeFile(this.f(id, 'documents/' + rel), file.buffer);
    const entry = { id: docId, type, name: file.originalname, file: rel, size: file.buffer.length, uploaded_by: user.id, uploaded_at: this.stamp(), ...link };
    index.push(entry);
    this.store.writeJson(this.f(id, 'documents/index.json'), index);
    return entry;
  },

  // Create an RFQ (Rev 0 draft) for each released package that has none yet. Vendors start from the
  // tender estimate (same vendor per item); Procurement changes them after dealing with vendors.
  createRfqs(p, pk) {
    const r = this.rfqFile(p.id) || { schema: 1, project_id: p.id, packages: {} };
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    for (const rel of pk.released.filter((x) => !x.cancelled)) {
      if (r.packages[rel.code] && r.packages[rel.code].package_rev === rel.rev) continue;
      const items = {};
      for (const lid of rel.items) {
        const l = byLine.get(lid);
        items[lid] = { vendor_id: l.est_vendor_id || '', unit_price: null, currency: p.currency };
      }
      r.packages[rel.code] = { code: rel.code, name: rel.name, package_rev: rel.rev, items: rel.items, status: 'cbe', rev: 0, draft: { items, vendors: {}, fx: [], note: '' }, revisions: [] };
    }
    for (const code of Object.keys(r.packages)) {
      if (!pk.released.some((x) => x.code === code && !x.cancelled)) delete r.packages[code];
    }
    this.writeRfq(p.id, r);
    return r;
  },

  // Who must act on the RFQs now (for placement).
  rfqActors(id) {
    const r = this.rfqFile(id);
    if (!r) return [];
    return [...new Set(Object.values(r.packages).map((x) => WHO[x.status]).filter(Boolean))];
  },

  rfqContext(user, id, code, dept, status) {
    this.requireDept(user, dept);
    const p = this.load(id);
    this.requireStatus(p, 'active');
    if (p.step !== 'rfq') throw new RuleError('The project is not at RFQ & evaluation.');
    const r = this.rfqFile(id);
    const q = r && r.packages[code];
    if (!q) throw new RuleError('Package ' + code + ' has no RFQ.');
    if (q.status !== status) throw new RuleError('Package ' + q.name + ' is at "' + RFQ_STATUS[q.status] + '", not "' + RFQ_STATUS[status] + '".');
    return { p, r, q };
  },

  // Costs of a draft/revision in the project currency, per item and per vendor.
  rfqTotals(p, q, data) {
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    const rate = (c) => (c === p.currency ? 1 : ((data.fx || []).find((x) => x.from === c) || {}).rate || null);
    let cost = 0; let est = 0; let missing = 0;
    const vendors = {};
    for (const lid of q.items) {
      const l = byLine.get(lid);
      const it = data.items[lid] || {};
      est += l.est_total_cost || 0;
      const r = it.unit_price && it.currency ? rate(it.currency) : null;
      if (!it.vendor_id || !it.unit_price || r === null) { missing += 1; continue; }
      const c = round2(it.unit_price * l.qty * r);
      cost += c;
      vendors[it.vendor_id] = round2((vendors[it.vendor_id] || 0) + c);
    }
    return { cost: round2(cost), est_cost: round2(est), diff: round2(cost - est), lines_missing: missing, by_vendor: vendors };
  },

  rfqView(p) {
    const r = this.rfqFile(p.id);
    if (!r) return null;
    const order = this.master.lists.package_categories.map((c) => c.code);
    return Object.values(r.packages).sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).map((q) => ({
      ...q, status_label: RFQ_STATUS[q.status], with: WHO[q.status] || null,
      totals: this.rfqTotals(p, q, q.status === 'cbe' ? q.draft : q.revisions[q.revisions.length - 1]),
      revisions: q.revisions.map((v) => ({ ...v, totals: this.rfqTotals(p, q, v) })),
    }));
  },

  // ---------- Procurement: CBE result (partial saves allowed) ----------
  async saveCbe(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, r, q } = this.rfqContext(user, id, input.code, 'PROC', 'cbe');
      const d = q.draft;
      for (const [lid, it] of Object.entries(input.items || {})) {
        if (!q.items.includes(lid)) throw new RuleError('Item ' + lid + ' is not in package ' + q.name + '.');
        const cur = d.items[lid];
        if (it.vendor_id !== undefined) {
          if (it.vendor_id) this.master.company(it.vendor_id, 'vendor', 'Vendor');
          cur.vendor_id = it.vendor_id || '';
        }
        if (it.unit_price !== undefined) {
          const n = blank(it.unit_price) ? null : Number(it.unit_price);
          if (n !== null && !(n > 0)) throw new RuleError('Unit price must be greater than 0.');
          cur.unit_price = n === null ? null : round2(n);
        }
        if (it.currency !== undefined) {
          if (!this.master.isCurrency(it.currency)) throw new RuleError('Unknown currency "' + it.currency + '".');
          cur.currency = it.currency;
        }
        if (it.offered !== undefined) {
          const l = p.items.find((x) => x.line_id === lid);
          cur.offered = cleanOffered(it.offered, l.description, l.item_no);
        }
      }
      for (const [vid, v] of Object.entries(input.vendors || {})) {
        const cur = d.vendors[vid] || (d.vendors[vid] = {});
        for (const k of VENDOR_FIELDS) {
          if (k === 'offer_doc_id' || v[k] === undefined) continue;
          // Delivery and payment terms are structured (terms.js). Drafts may be half-filled; Send checks them fully.
          if (k === 'delivery' || k === 'payment_terms') { cur[k] = v[k] && typeof v[k] === 'object' ? JSON.parse(JSON.stringify(v[k])) : null; continue; }
          if (k === 'incoterm' && v[k] && !INCOTERMS.includes(v[k])) throw new RuleError('Unknown incoterm "' + v[k] + '".');
          if (k === 'origin' && v[k] && !COUNTRIES.includes(v[k])) throw new RuleError('Pick the country of origin from the list.');
          if (['offer_date', 'validity'].includes(k) && v[k] && !validDate(v[k])) throw new RuleError('Dates must be YYYY-MM-DD.');
          cur[k] = String(v[k] || '').trim();
        }
      }
      if (input.fx) {
        const old = new Map((d.fx || []).map((x) => [x.from, x]));
        d.fx = [];
        for (const x of input.fx) {
          if (blank(x.rate)) continue;
          const rate = Number(x.rate);
          if (!(rate > 0)) throw new RuleError('Exchange rate for ' + x.from + ' must be greater than 0.');
          const o = old.get(x.from);
          d.fx.push({ from: x.from, rate, date: o && o.rate === rate ? o.date : this.today() });
        }
      }
      if (input.note !== undefined) d.note = String(input.note || '').trim();
      // Keep only vendors and rates still in use.
      const used = new Set(Object.values(d.items).map((x) => x.vendor_id).filter(Boolean));
      for (const vid of Object.keys(d.vendors)) if (!used.has(vid)) delete d.vendors[vid];
      const curs = new Set(Object.values(d.items).map((x) => x.currency));
      d.fx = d.fx.filter((x) => curs.has(x.from) && x.from !== p.currency);
      this.writeRfq(id, r);
      this.log(id, user, 'cbe_saved', { package: q.code, rev: q.rev });
      return q;
    });
  },

  async uploadOffer(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { r, q } = this.rfqContext(user, id, input.code, 'PROC', 'cbe');
      if (!input.vendor_id) throw new RuleError('Pick the vendor of this offer.');
      this.master.company(input.vendor_id, 'vendor', 'Vendor');
      if (!file) throw new RuleError('Attach the vendor offer file.');
      const doc = this.addProjectDoc(id, user, 'vendor_offer', file, { package: q.code, rev: q.rev, vendor_id: input.vendor_id });
      (q.draft.vendors[input.vendor_id] = q.draft.vendors[input.vendor_id] || {}).offer_doc_id = doc.id;
      this.writeRfq(id, r);
      this.log(id, user, 'offer_uploaded', { package: q.code, rev: q.rev, vendor_id: input.vendor_id, doc_id: doc.id, name: doc.name });
      return doc;
    });
  },

  async submitCbe(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, r, q } = this.rfqContext(user, id, input.code, 'PROC', 'cbe');
      const d = q.draft;
      const byLine = new Map(p.items.map((l) => [l.line_id, l]));
      const errs = [];
      for (const lid of q.items) {
        const it = d.items[lid];
        const no = byLine.get(lid).item_no;
        if (!it.vendor_id) errs.push('Item ' + no + ': no vendor.');
        if (!it.unit_price) errs.push('Item ' + no + ': no unit price.');
      }
      const used = [...new Set(q.items.map((lid) => d.items[lid].vendor_id).filter(Boolean))];
      const LABEL = { offer_ref: 'offer reference', offer_date: 'offer date', offer_doc_id: 'offer file', delivery: 'delivery time', payment_terms: 'payment terms', incoterm: 'incoterm', origin: 'country of origin', validity: 'offer validity date' };
      for (const vid of used) {
        const v = d.vendors[vid] || {};
        const name = this.master.companyName(vid);
        const miss = VENDOR_FIELDS.filter((k) => (k === 'delivery' || k === 'payment_terms' ? !v[k] : blank(v[k]))).map((k) => LABEL[k]);
        if (miss.length) errs.push(name + ': ' + miss.join(', ') + ' missing.');
        try { if (v.delivery) v.delivery = cleanDelivery(v.delivery, name); } catch (e) { errs.push(e.message); }
        try { if (v.payment_terms) v.payment_terms = cleanPayment(v.payment_terms, name); } catch (e) { errs.push(e.message); }
        if (v.origin && !COUNTRIES.includes(v.origin)) errs.push(name + ': pick the country of origin from the list.');
        if (v.offer_date && v.offer_date > this.today()) errs.push(this.master.companyName(vid) + ': offer date is in the future.');
        if (v.validity && v.validity < this.today()) errs.push(this.master.companyName(vid) + ': the offer has expired (validity ' + v.validity + ').');
      }
      for (const c of new Set(q.items.map((lid) => d.items[lid].currency))) {
        if (c !== p.currency && !(d.fx || []).some((x) => x.from === c)) errs.push('Exchange rate ' + c + ' → ' + p.currency + ' is missing.');
      }
      if (errs.length) throw new RuleError('Cannot send to Technical yet:\n• ' + errs.join('\n• '));
      const rev = {
        rev: q.rev, submitted_at: this.stamp(), submitted_by: user.id, note: d.note || '',
        items: JSON.parse(JSON.stringify(d.items)),
        vendors: Object.fromEntries(used.map((vid) => [vid, { ...d.vendors[vid] }])),
        fx: (d.fx || []).map((x) => ({ ...x, date: this.today() })),
        reopen: d.reopen || null, // set when Project Control / the CPO sent the package back from the PO
        tbe: null, pm: null,
      };
      q.revisions.push(rev);
      q.status = 'tbe';
      this.writeRfq(id, r);
      this.save(p);
      const t = this.rfqTotals(p, q, rev);
      this.log(id, user, 'cbe_submitted', { package: q.code, rev: q.rev, vendors: used, cost: t.cost, est_cost: t.est_cost, currency: p.currency, notify: ['TECH'] });
      return q;
    });
  },

  // ---------- Technical: TBE ----------
  async tbe(user, id, input, file) {
    return this.store.withLock(id, () => {
      const { p, r, q } = this.rfqContext(user, id, input.code, 'TECH', 'tbe');
      const ok = input.result === 'accepted';
      if (!ok && input.result !== 'rejected') throw new RuleError('Choose: technically accepted or rejected.');
      if (!ok && blank(input.comment)) throw new RuleError('A comment is mandatory when Technical rejects: tell Procurement what to fix.');
      const rev = q.revisions[q.revisions.length - 1];
      const doc = file ? this.addProjectDoc(id, user, 'tbe', file, { package: q.code, rev: rev.rev }) : null;
      rev.tbe = { result: input.result, comment: String(input.comment || '').trim(), by: user.id, at: this.stamp(), doc_id: doc && doc.id };
      if (ok) q.status = 'pm';
      else this.nextRev(q, rev);
      this.writeRfq(id, r);
      this.save(p);
      this.log(id, user, ok ? 'tbe_accepted' : 'tbe_rejected', { package: q.code, rev: rev.rev, comment: rev.tbe.comment, notify: ok ? ['PM'] : ['PROC'] });
      return q;
    });
  },

  // ---------- PM: final approval ----------
  async pmDecision(user, id, input) {
    return this.store.withLock(id, () => {
      const { p, r, q } = this.rfqContext(user, id, input.code, 'PM', 'pm');
      const ok = input.result === 'approved';
      if (!ok && input.result !== 'returned') throw new RuleError('Choose: approve or return to Procurement.');
      if (!ok && blank(input.comment)) throw new RuleError('A comment is mandatory when returning to Procurement.');
      const rev = q.revisions[q.revisions.length - 1];
      rev.pm = { result: input.result, comment: String(input.comment || '').trim(), by: user.id, at: this.stamp() };
      if (ok) q.status = 'approved';
      else this.nextRev(q, rev);
      this.writeRfq(id, r);
      this.log(id, user, ok ? 'pm_approved' : 'pm_returned', { package: q.code, rev: rev.rev, comment: rev.pm.comment, notify: ok ? ['PROC'] : ['PROC', 'TECH'] });
      // Approved: its draft PO(s), one per vendor, go to Procurement at once (Stage 5).
      if (ok) this.createPackagePos(user, p, q);
      const step = this.poStep(p);
      this.save(p);
      if (step && step.to === 'po') this.log(id, user, 'rfq_completed', { from: 'rfq', to: 'po', packages: Object.keys(r.packages).length });
      return q;
    });
  },

  // Next revision for Procurement, starting from the one just reviewed.
  nextRev(q, rev) {
    q.status = 'cbe';
    q.rev = rev.rev + 1;
    q.draft = { items: JSON.parse(JSON.stringify(rev.items)), vendors: JSON.parse(JSON.stringify(rev.vendors)), fx: rev.fx.map((x) => ({ ...x })), note: '' };
  },
};

module.exports = { installRfq: (cls) => Object.assign(cls.prototype, methods), INCOTERMS, RFQ_STATUS };
