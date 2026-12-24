'use strict';
// A package PO as a PDF (PO-<project>-<package>-<vendor>-R<rev>): what Procurement sends to the vendor,
// the Project Manager to the client, and the vendor signs as acknowledgement. Any revision can be exported.

const PDFDocument = require('pdfkit');
const { deliveryText, paymentText } = require('./terms');

const money = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pad = (n) => String(n).padStart(2, '0');
const ACCENT = '#1f4e79';
// The reference printed on every page and stored in the PDF's keywords, so an uploaded copy
// (the one the Project Manager downloaded and sent) can be matched to its PO revision.
const MARK = 'ERP-DEMO-PO-REF:';
const poRef = (number, rev) => number + '-R' + pad(rev);
const fileRef = (number, rev) => MARK + number + '/R' + pad(rev);
// Returns { found: 'PO-…/R00' | null } from a PDF buffer.
function readRef(buf) {
  const m = Buffer.from(buf).toString('latin1').match(/ERP-DEMO-PO-REF:(PO-[A-Z0-9-]+?)\/R(\d+)/);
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

// Render revision `rev` of PO s (from pos.json) of project p. `m` = master data.
function render(p, s, rev, m, sigsOf) {
  const r = s.revisions.find((x) => x.rev === Number(rev));
  if (!r) return null;
  const label = (list, code) => ((m.lists[list] || []).find((x) => x.code === code) || { label: code || '–' }).label;
  const reason = (list, code) => ((m.reasons[list] || []).find((x) => x.code === code) || { label: code }).label;
  const company = (id) => m.companyName(id);
  const user = (id) => (m.users.find((u) => u.id === id) || { name: id }).name;
  const REF = poRef(s.number, r.rev);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: REF, Subject: 'Purchase order ' + REF + ' · ' + p.id, Keywords: fileRef(s.number, r.rev), Author: 'ERP Demo (fake data)' } });
  const W = doc.page.width - 72;
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const { ensure, heading2, heading, table } = kit(doc, W);
  const STATUS = { draft: 'Draft', review: 'For approval (vendor, Project Control, CPO)', approved: 'Approved', client: 'Sent to the client', to_ack: 'Approved: for acknowledgement', ack: 'Sent for acknowledgement', binding: 'Binding', superseded: 'Superseded', rejected: 'Rejected (superseded)', cancelled: 'Cancelled' };

  brandHeader(doc);
  doc.font('Helvetica-Bold').fontSize(13).text(REF, 36, 36, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(9).text('To: ' + company(s.vendor_id) + '   ·   ' + (STATUS[r.status] || r.status), 36, 54, { width: W, align: 'right' });
  doc.moveTo(36, 72).lineTo(36 + W, 72).lineWidth(1.2).strokeColor(ACCENT).stroke();
  doc.y = 80;

  const F = r.fields || {};
  const half = W / 2;
  const kv = [
    ['Vendor', company(s.vendor_id)], ['PO type', F.type ? label('po_types', F.type) : '–'],
    ['Project', p.id + ' · ' + p.name], ['Client contract / order no.', F.client_contract_no || '–'],
    ['Package', s.package_name + ' (' + p.id + '-' + s.package + ', CBE Rev ' + r.cbe_rev + ')'], ['VAT', F.vat ? label('vat', F.vat) : '–'],
    ['Client', company(p.client_id)], ['Deliver to', (F.site ? label('delivery_sites', F.site) : '–') + (F.care_of ? ', care of ' + label('care_of', F.care_of) : '')],
  ];
  for (let i = 0; i < kv.length; i += 2) {
    const y = doc.y;
    [kv[i], kv[i + 1]].forEach(([k, v], j) => {
      doc.font('Helvetica-Bold').fontSize(8.5).text(k, 36 + j * half, y, { width: 130 });
      doc.font('Helvetica').fontSize(8.5).text(v, 36 + j * half + 130, y, { width: half - 140 });
    });
    doc.y = y + 14;
  }
  const prev = s.revisions.filter((x) => x.rev < r.rev);
  if (prev.length) {
    heading('Revision history');
    heading2(prev.map((x) => [poRef(s.number, x.rev), (STATUS[x.status] || x.status) + (x === prev[prev.length - 1] ? ' → ' + REF + ' (' + ({ vendor_comments: 'vendor comments', pc_rejected: 'Project Control', cpo_rejected: 'CPO', client_rejected: 'client', ack_edit: 'vendor edit before acknowledgement', re_approved: 'package re-approved in RFQ' }[r.why] || r.why) + ')' : '')]));
  }

  heading('Items');
  const rows = r.lines.map((l) => {
    const o = l.offered;
    const desc = l.description + (o && o.as === 'alternative' ? '\nAlternative offered: ' + o.description : '') + (l.model ? '\nMake / model: ' + l.model : '');
    return [l.item_no, desc, String(l.qty) + ' ' + l.unit, money(l.unit_price), l.currency, money(l.total)];
  });
  for (const [c, t] of Object.entries(r.totals.by_currency)) rows.push({ cells: ['', 'Total ' + c, '', '', c, money(t)], style: { bold: true } });
  table([{ h: 'Item', w: 50 }, { h: 'Description', w: 400 }, { h: 'Qty', w: 80, align: 'right' }, { h: 'Unit price', w: 90, align: 'right' }, { h: 'Currency', w: 60 }, { h: 'Total', w: W - 680, align: 'right' }], rows);

  heading('Terms');
  const T = r.terms || {};
  table([{ h: 'Offer', w: 120 }, { h: 'Delivery', w: 160 }, { h: 'Payment terms', w: 250 }, { h: 'Incoterm', w: 60 }, { h: 'Origin', w: 90 }, { h: 'Valid until', w: W - 680 }],
    [[(T.offer_ref || '') + '\n' + (T.offer_date || ''), deliveryText(T.delivery), paymentText(T.payment_terms), T.incoterm || '', T.origin || '', T.validity || '']]);

  if (r.status !== 'draft') {
    heading('Approvals');
    const dec = (d, list = 'po_reject') => (d ? d.result + ' · ' + user(d.by) + ' · ' + String(d.at).slice(0, 16).replace('T', ' ') + (d.reason_code ? '\n' + reason(list, d.reason_code) + ': ' + d.comment : d.comment ? '\n' + d.comment : '') : '–');
    const ans = (x) => (x ? x.result + ' · ' + x.date + (x.doc_id ? ' (' + x.doc_id + ')' : '') + (x.comment ? '\n' + x.comment : '') : '–');
    table([{ h: 'Step', w: 160 }, { h: 'Decision', w: W - 160 }], [
      ['Sent by Procurement', r.sent ? user(r.sent.by) + ' · ' + r.sent.date + ', answer expected by ' + r.sent.expected_by : '–'],
      ['Vendor', ans(r.vendor)], ['Project Control', dec(r.pc)], ['CPO', dec(r.cpo)],
    ].concat(r.client ? [['Client', !r.client.needed ? 'Not needed: ' + reason('client_not_needed', r.client.reason_code) : 'Sent ' + r.client.sent_date + ', answer expected by ' + r.client.expected_by + (r.client.answer ? '\n' + ans(r.client.answer) : '')]] : [])
      .concat(r.ack ? [['Vendor acknowledgement', ans(r.ack)]] : []));
  }

  // Signatures: filled automatically as each side approves (fake, demo only).
  const sigs = sigsOf ? sigsOf(r) : [];
  if (sigs.length) {
    ensure(110);
    heading('Signatures');
    const n = sigs.length, gap = 8, bw = (W - gap * (n - 1)) / n, bh = 72, y0 = doc.y + 4;
    sigs.forEach((g, i) => {
      const x = 36 + i * (bw + gap);
      doc.lineWidth(0.6).strokeColor(g.date ? '#2f855a' : '#bbbbbb').rect(x, y0, bw, bh).stroke();
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#333333').text(g.side.toUpperCase(), x + 6, y0 + 6, { width: bw - 12 });
      if (g.date) {
        doc.font('Times-Italic').fontSize(15).fillColor('#1f3a93').text(g.signer.split(' · ').pop(), x + 6, y0 + 22, { width: bw - 12, height: 20, ellipsis: true });
        doc.font('Helvetica').fontSize(7).fillColor('#2f855a').text('Signed (demo) · ' + g.date + (g.note ? ' · ' + g.note : ''), x + 6, y0 + 46, { width: bw - 12 });
        doc.fillColor('#555555').text(g.signer, x + 6, y0 + 56, { width: bw - 12, height: 10, ellipsis: true });
      } else {
        doc.font('Helvetica').fontSize(7.5).fillColor('#999999').text('Not signed yet', x + 6, y0 + 30, { width: bw - 12 });
      }
    });
    doc.x = 36; doc.y = y0 + bh + 6;
  }
  doc.moveDown(0.6).font('Helvetica-Bold').fontSize(9).fillColor('black').text('Please sign, stamp and return this PO as your acknowledgement. State any deviation in writing.', 36);
  doc.moveDown(2).font('Helvetica-Oblique').fontSize(8).fillColor('#555555').text('Simulation document: all names, references and figures are fake and used only to test the ERP demo.', 36, doc.y, { width: W });
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const fy = doc.page.height - 30;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor('#555555')
      .text(REF + '  ·  ' + p.id + ' ' + p.name + '  ·  ' + fileRef(s.number, r.rev), 36, fy, { width: W - 80, lineBreak: false })
      .text('Page ' + (i + 1) + ' of ' + range.count, 36, fy, { width: W, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

const methods = {
  // PDF of revision `rev` of PO `number`. Resolves to a Buffer.
  async poPdf(id, number, rev) {
    const { NotFoundError } = require('./errors');
    const p = this.load(id);
    const f = this.posFile(id);
    const s = f && f.pos.find((x) => x.number === number);
    if (!s) throw new NotFoundError('PO ' + number + ' not found.');
    const out = render(p, s, rev, this.master, (r) => this.poSignatures(s, r, p.client_id));
    if (!out) throw new NotFoundError(number + '-R' + pad(rev) + ' not found.');
    return out;
  },
};

module.exports = { installPoPdf: (cls) => Object.assign(cls.prototype, methods), readRef, poRef };
