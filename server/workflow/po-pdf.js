'use strict';
// The PO as a PDF (Stage 7: what the Project Manager sends to the client; any revision can be exported).
// Built from po.json only: header, PO data, items by package, vendor terms, totals, approval trail.

const PDFDocument = require('pdfkit');
const { deliveryText, paymentText } = require('./terms');

const money = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pad = (n) => String(n).padStart(2, '0');
const ACCENT = '#1f4e79';
// The reference printed on every page and stored in the PDF's keywords, so an uploaded copy
// (the one the Project Manager downloaded and sent) can be matched to its PO revision.
const MARK = 'ERP-DEMO-PO-REF:';
const poRef = (number, rev) => number + ' Rev ' + pad(rev);
const fileRef = (number, rev) => MARK + number + '/R' + pad(rev);
// Returns { found: 'PO-…/R00' | null } from a PDF buffer.
function readRef(buf) {
  const m = Buffer.from(buf).toString('latin1').match(/ERP-DEMO-PO-REF:(PO-[A-Z0-9+-]+)\/R(\d+)/);
  return m ? { number: m[1], rev: Number(m[2]) } : null;
}
const TINT = '#eef3f7';
// OnSpec logo (dark version, for the white page) at the top left of every PO.
const LOGO = require('path').join(__dirname, '..', '..', 'public', 'brand', 'onspec-dark.png');
const LOGO_H = 24; const LOGO_W = Math.round(LOGO_H * 628 / 120);
function brandHeader(doc) {
  doc.image(LOGO, 36, 38, { height: LOGO_H });
  const x = 36 + LOGO_W + 14;
  doc.moveTo(x - 7, 36).lineTo(x - 7, 66).lineWidth(0.8).strokeColor('#b8c4d2').stroke();
  doc.font('Helvetica-Bold').fontSize(18).fillColor(ACCENT).text('PURCHASE ORDER', x, 36, { lineBreak: false });
  doc.font('Helvetica').fontSize(9).fillColor('black').text('Procurement (demo)', x, 56, { lineBreak: false });
}

// Layout helpers shared by the project PO and the vendor PO.
function kit(doc, W) {
  const bottom = () => doc.page.height - 50;
  const ensure = (h) => { if (doc.y + h > bottom()) doc.addPage(); };
  const heading2 = (rows) => { for (const [k, v] of rows) { ensure(14); const y = doc.y; doc.font('Helvetica-Bold').fontSize(8.5).fillColor('black').text(k, 36, y, { width: 110 }); doc.font('Helvetica').fontSize(8.5).text(v, 146, y, { width: W - 110 }); doc.y = Math.max(doc.y, y + 12) + 2; } };
  const heading = (t) => { ensure(40); doc.moveDown(0.6).font('Helvetica-Bold').fontSize(11).fillColor(ACCENT).text(t, 36).fillColor('black').moveDown(0.2); };

  // table(cols: [{h, w, align}], rows: [[cells]], opts: {bold: rowIndexes, tint: rowIndexes})
  function table(cols, rows, opts = {}) {
    const x0 = 36;
    // style.span: the first cell spans every column but the last (package sub-header rows).
    const drawRow = (cells, header, style = {}) => {
      doc.font(header || style.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      const wOf = (i) => (style.span && i === 0 ? W - cols[cols.length - 1].w : cols[i].w);
      if (style.span) cells = [cells[0], ...cols.slice(1, -1).map(() => null), cells[cells.length - 1]];
      const hs = cells.map((c, i) => (c === null ? 0 : doc.heightOfString(String(c ?? ''), { width: wOf(i) - 8 })));
      const h = Math.max(...hs) + 8;
      if (doc.y + h > bottom()) { doc.addPage(); if (!header) drawRow(cols.map((c) => c.h), true); }
      const y = doc.y;
      if (header || style.tint) doc.rect(x0, y, W, h).fill(TINT).fillColor('black');
      let x = x0;
      cells.forEach((c, i) => {
        if (c === null) { x += cols[i].w; return; }
        doc.font(header || style.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('black')
          .text(String(c ?? ''), x + 4, y + 4, { width: wOf(i) - 8, align: cols[i].align || 'left' });
        x += cols[i].w;
      });
      doc.moveTo(x0, y + h).lineTo(x0 + W, y + h).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
      doc.x = x0; doc.y = y + h;
    };
    drawRow(cols.map((c) => c.h), true);
    rows.forEach((row) => drawRow(row.cells || row, false, row.style || {}));
  }
  return { bottom, ensure, heading2, heading, table };
}

// Render po.json revision `rev` (null = current) of project p. `m` = master data.
function render(p, po, rev, m, rfq) {
  const r = rev === null || rev === undefined ? po.revisions[po.revisions.length - 1] : po.revisions.find((x) => x.rev === Number(rev));
  if (!r) return null;
  const label = (list, code) => ((m.lists[list] || []).find((x) => x.code === code) || { label: code || '–' }).label;
  const reason = (code) => (m.reasons.po_reject.find((x) => x.code === code) || { label: code }).label;
  const company = (id) => m.companyName(id);
  const user = (id) => (m.users.find((u) => u.id === id) || { name: id }).name;
  const REF = poRef(po.number, r.rev);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: REF, Subject: 'Purchase order ' + REF + ' · ' + p.id, Keywords: fileRef(po.number, r.rev), Author: 'ERP Demo (fake data)' } });
  const W = doc.page.width - 72;
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  const { ensure, heading2, heading, table } = kit(doc, W);

  // Header
  brandHeader(doc);
  doc.font('Helvetica-Bold').fontSize(13).text(po.number + '  Rev ' + pad(r.rev), 36, 36, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(9).text('Status: ' + ({ proc: 'Draft (Procurement)', pc: 'Project Control approval', cpo: 'CPO approval', approved: 'Internally approved', client: 'Sent to the client', released: 'Approved', rejected: 'Rejected (superseded)' }[r.status] || r.status), 36, 54, { width: W, align: 'right' });
  doc.moveTo(36, 72).lineTo(36 + W, 72).lineWidth(1.2).strokeColor(ACCENT).stroke();
  doc.y = 80;

  const F = r.fields || {};
  const half = W / 2;
  const kv = [
    ['Project', p.id + ' · ' + p.name], ['PO type', F.type ? label('po_types', F.type) : '–'],
    ['Client', company(p.client_id)], ['Client contract / order no.', F.client_contract_no || '–'],
    ['Delivery site', F.site ? label('delivery_sites', F.site) : '–'], ['Care of', F.care_of ? label('care_of', F.care_of) : '–'],
    ['Currency', p.currency], ['VAT', F.vat ? label('vat', F.vat) : '–'],
  ];
  for (let i = 0; i < kv.length; i += 2) {
    const y = doc.y;
    [kv[i], kv[i + 1]].forEach(([k, v], j) => {
      doc.font('Helvetica-Bold').fontSize(8.5).text(k, 36 + j * half, y, { width: 130 });
      doc.font('Helvetica').fontSize(8.5).text(v, 36 + j * half + 130, y, { width: half - 140 });
    });
    doc.y = y + 14;
  }

  // References: where every part of this PO comes from (tender → award → packages → offers / TBE / approvals).
  heading('References');
  const docRef = (id) => (id ? id : '–');
  const refRows = [
    ['PO', REF + (r.edit_of !== undefined ? '  (edit of Rev ' + pad(r.edit_of) + ', PO data)' : '') + '  ·  made ' + String(r.created_at).slice(0, 10)],
    ['Tender / award', p.tender_id + ' (client tender ref. ' + (p.client_ref || '–') + ')  ·  awarded ' + ((p.contract && p.contract.award_date) || '–') + ', letter of award ' + docRef(p.contract && p.contract.loa_doc_id) + '  ·  contract value ' + money(p.contract && p.contract.value) + ' ' + p.currency],
  ];
  const prev = po.revisions.filter((x) => x.rev < r.rev);
  if (prev.length) refRows.push(['Supersedes', prev.map((x) => { const d = (x.client && x.client.answer && x.client.answer.result === 'rejected') ? { ...x.client.answer, by: 'Client' } : (x.cpo && x.cpo.result === 'rejected') ? { ...x.cpo, by: 'CPO' } : (x.pc && x.pc.result === 'rejected') ? { ...x.pc, by: 'Project Control' } : null;
    return poRef(po.number, x.rev) + (d ? ': rejected by ' + d.by + ' (' + reason(d.reason_code) + (d.doc_id ? ', ' + d.doc_id : '') + ')' : ''); }).join('\n')]);
  heading2(refRows);
  const pkgRows = Object.entries(r.source).map(([code, src]) => {
    const q = rfq && rfq.packages[code]; const cv = q && q.revisions.find((x) => x.rev === src.cbe_rev);
    const offers = r.vendors.filter((v) => v.package === code).map((v) => company(v.vendor_id) + ': ' + (v.offer_ref || '–') + ' (' + (v.offer_date || '') + ', ' + docRef(v.offer_doc_id) + ')').join('\n');
    const tbe = cv && cv.tbe ? cv.tbe.result + ' ' + String(cv.tbe.at).slice(0, 10) + (cv.tbe.doc_id ? ', ' + cv.tbe.doc_id : '') : '–';
    const pm = cv && cv.pm ? cv.pm.result + ' ' + String(cv.pm.at).slice(0, 10) : '–';
    return [src.name + '\n' + p.id + '-' + code + ' · package Rev ' + src.package_rev, 'CBE Rev ' + src.cbe_rev, offers, tbe, pm];
  });
  doc.moveDown(0.3);
  table([{ h: 'Package', w: 170 }, { h: 'CBE', w: 60 }, { h: 'Vendor offers (ref., date, file)', w: 300 }, { h: 'TBE (Technical)', w: 120 }, { h: 'Final approval (PM)', w: W - 650 }], pkgRows);

  heading('Items (approved CBE result per package)');
  const rows = [];
  for (const [code, src] of Object.entries(r.source)) {
    rows.push({ cells: [src.name + '  (' + p.id + '-' + code + ', approved CBE Rev ' + src.cbe_rev + ')', '', '', '', '', '', '', money(r.totals.by_package[code])], style: { tint: true, bold: true, span: true } });
    for (const l of r.lines.filter((x) => x.package === code)) {
      const o = l.offered;
      const desc = l.description + (o && o.as === 'alternative' ? '\nAlternative offered: ' + o.description : '') + (o && o.make_model ? '\nMake / model: ' + o.make_model : '');
      rows.push([l.item_no, desc, String(l.qty) + ' ' + l.unit, company(l.vendor_id), money(l.unit_price), l.currency + (l.currency !== p.currency ? ' @ ' + l.rate : ''), money(l.total), money(l.cost)]);
    }
  }
  rows.push({ cells: ['', 'PO value', '', '', '', '', '', money(r.totals.cost) + ' ' + p.currency], style: { bold: true } });
  table([{ h: 'Item', w: 45 }, { h: 'Description', w: 250 }, { h: 'Qty', w: 60, align: 'right' }, { h: 'Vendor', w: 140 }, { h: 'Unit price', w: 70, align: 'right' }, { h: 'Currency', w: 60 }, { h: 'Total', w: 72, align: 'right' }, { h: 'Cost (' + p.currency + ')', w: W - 697, align: 'right' }], rows);

  heading('Vendor terms');
  table([{ h: 'Package', w: 90 }, { h: 'Vendor', w: 120 }, { h: 'Offer', w: 95 }, { h: 'Delivery', w: 115 }, { h: 'Payment terms', w: 175 }, { h: 'Incoterm', w: 50 }, { h: 'Origin', w: 70 }, { h: 'Valid until', w: W - 715 }],
    r.vendors.map((v) => [r.source[v.package].name, company(v.vendor_id), (v.offer_ref || '') + '\n' + (v.offer_date || ''), deliveryText(v.delivery), paymentText(v.payment_terms), v.incoterm || '', v.origin || '', v.validity || '']));

  heading('Approvals');
  const dec = (d) => (d ? d.result + ' · ' + user(d.by) + ' · ' + String(d.at).slice(0, 16).replace('T', ' ') + (d.reason_code ? '\n' + reason(d.reason_code) + ': ' + d.comment : d.comment ? '\n' + d.comment : '') : '–');
  table([{ h: 'Step', w: 160 }, { h: 'Decision', w: W - 160 }], [
    ['Packages (Technical TBE + Project Manager)', 'Approved: ' + Object.values(r.source).map((x) => x.name + ' Rev ' + x.cbe_rev).join(', ')],
    ['Sent by Procurement', r.submitted_at ? user(r.submitted_by) + ' · ' + r.submitted_at.slice(0, 16).replace('T', ' ') : '–'],
    ['Project Control', dec(r.pc)],
    ['CPO', dec(r.cpo)],
  ].concat(r.client ? [['Client', !r.client.needed ? 'Not needed: ' + ((m.reasons.client_not_needed || []).find((x) => x.code === r.client.reason_code) || { label: r.client.reason_code }).label
    : 'Sent ' + r.client.sent_date + (r.client.doc_id ? ' (' + r.client.doc_id + ')' : '') + ', answer expected by ' + r.client.expected_by + (r.client.answer ? '\n' + r.client.answer.result + ' · ' + r.client.answer.date + (r.client.answer.doc_id ? ' (' + r.client.answer.doc_id + ')' : '') + (r.client.answer.reason_code ? ' · ' + reason(r.client.answer.reason_code) : '') + (r.client.answer.comment ? ': ' + r.client.answer.comment : '') : '')]] : []));

  ensure(30);
  doc.moveDown(1).font('Helvetica-Oblique').fontSize(8).fillColor('#555555')
    .text('Simulation document: all names, references and figures are fake and used only to test the ERP demo.', 36, doc.y, { width: W });
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const y = doc.page.height - 30;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor('#555555')
      .text(REF + '  ·  ' + p.id + ' ' + p.name + '  ·  ' + fileRef(po.number, r.rev), 36, y, { width: W - 80, lineBreak: false })
      .text('Page ' + (i + 1) + ' of ' + range.count, 36, y, { width: W, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

// The vendor PO (Stage 8): one vendor's items, prices and terms from the released project PO.
function renderVendor(p, x, m) {
  const label = (list, code) => ((m.lists[list] || []).find((y) => y.code === code) || { label: code || '–' }).label;
  const company = (id) => m.companyName(id);
  const REF = poRef(x.number, x.rev);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: REF, Subject: 'Purchase order ' + REF + ' · ' + p.id, Keywords: fileRef(x.number, x.rev), Author: 'ERP Demo (fake data)' } });
  const W = doc.page.width - 72;
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const { ensure, heading2, heading, table } = kit(doc, W);

  brandHeader(doc);
  doc.font('Helvetica-Bold').fontSize(13).text(REF, 36, 36, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(9).text('To: ' + company(x.vendor_id), 36, 54, { width: W, align: 'right' });
  doc.moveTo(36, 72).lineTo(36 + W, 72).lineWidth(1.2).strokeColor(ACCENT).stroke();
  doc.y = 80;
  const F = x.fields || {};
  heading2([
    ['Vendor', company(x.vendor_id)],
    ['Project', p.id + ' · ' + p.name + ' (client: ' + company(p.client_id) + ')'],
    ['Packages', x.packages.map((c) => x.source[c].name + ' (' + p.id + '-' + c + ', CBE Rev ' + x.source[c].cbe_rev + ')').join(', ')],
    ['From project PO', poRef(x.from_po.number, x.from_po.rev)],
    ['PO type / VAT', label('po_types', F.type) + ' · ' + label('vat', F.vat)],
    ['Deliver to', label('delivery_sites', F.site) + ', care of ' + label('care_of', F.care_of)],
  ].concat(x.replaces && x.replaces.length ? [['Replaces', x.replaces.join(', ') + ' (cancelled)']] : []));

  heading('Items');
  const rows = x.lines.map((l) => {
    const o = l.offered;
    const desc = l.description + (o && o.as === 'alternative' ? '\nAlternative offered: ' + o.description : '') + (o && o.make_model ? '\nMake / model: ' + o.make_model : '');
    return [l.item_no, desc, String(l.qty) + ' ' + l.unit, money(l.unit_price), l.currency, money(l.total)];
  });
  for (const [c, t] of Object.entries(x.totals)) rows.push({ cells: ['', 'Total ' + c, '', '', c, money(t)], style: { bold: true } });
  table([{ h: 'Item', w: 50 }, { h: 'Description', w: 400 }, { h: 'Qty', w: 80, align: 'right' }, { h: 'Unit price', w: 90, align: 'right' }, { h: 'Currency', w: 60 }, { h: 'Total', w: W - 680, align: 'right' }], rows);

  heading('Terms (as offered and approved)');
  table([{ h: 'Package', w: 110 }, { h: 'Offer', w: 110 }, { h: 'Delivery', w: 150 }, { h: 'Payment terms', w: 220 }, { h: 'Incoterm', w: 60 }, { h: 'Origin', w: W - 650 }],
    x.terms.map((v) => [x.source[v.package].name, (v.offer_ref || '') + '\n' + (v.offer_date || ''), deliveryText(v.delivery), paymentText(v.payment_terms), v.incoterm || '', v.origin || '']));

  ensure(90);
  doc.moveDown(1.2).font('Helvetica-Bold').fontSize(9).fillColor('black').text('Please sign, stamp and return this PO as your acknowledgement. State any deviation in writing.', 36);
  const y = doc.y + 30;
  doc.font('Helvetica').fontSize(8.5).text('For the EPC Contractor: ____________________', 36, y).text('Vendor acknowledgement: ____________________   Date: __________', 36 + W / 2, y);
  doc.moveDown(2).font('Helvetica-Oblique').fontSize(8).fillColor('#555555').text('Simulation document: all names, references and figures are fake and used only to test the ERP demo.', 36, doc.y, { width: W });
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const fy = doc.page.height - 30;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor('#555555')
      .text(REF + '  ·  ' + company(x.vendor_id) + '  ·  ' + fileRef(x.number, x.rev), 36, fy, { width: W - 80, lineBreak: false })
      .text('Page ' + (i + 1) + ' of ' + range.count, 36, fy, { width: W, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

const methods = {
  async vendorPoPdf(id, number, rev) {
    const p = this.load(id);
    const f = this.vpoFile(id);
    const x = f && f.pos.find((y) => y.number === number && y.rev === Number(rev));
    if (!x) throw new (require('./errors').NotFoundError)('Vendor PO ' + number + ' Rev ' + rev + ' not found.');
    return renderVendor(p, x, this.master);
  },
  // PDF of a PO revision (null = current). Resolves to a Buffer.
  async poPdf(id, rev) {
    const p = this.load(id);
    const po = this.poFile(id);
    if (!po) throw new (require('./errors').NotFoundError)('This project has no PO.');
    const out = render(p, po, rev, this.master, this.rfqFile(id));
    if (!out) throw new (require('./errors').NotFoundError)('PO revision ' + rev + ' not found.');
    return out;
  },
};

module.exports = { installPoPdf: (cls) => Object.assign(cls.prototype, methods), readRef, poRef };
