'use strict';
// Writes test-data/vendor-answers/: five fake vendor acknowledgement letters (accepted, or accepted with
// deviations) for the vendor POs in the sample data (npm run seed), to upload with
// "Record the vendor's answer" (Stage 8). Each letter ends with the exact values to enter.
//   node scripts/make-test-vendor-answers.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const PDFDocument = require('pdfkit');
const { seed } = require('./seed');

const OUT = path.join(__dirname, '..', 'test-data', 'vendor-answers');
const money = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function letter(file, { vendor, address, ref, po, prj, total, result, body, enter }) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: 'Acknowledgement of ' + po, Author: vendor } });
    const out = fs.createWriteStream(path.join(OUT, file));
    doc.pipe(out);
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#1f4e79').text(vendor);
    doc.font('Helvetica').fontSize(9).fillColor('#666').text(address + ' · demo only, not a real company');
    doc.moveTo(56, doc.y + 6).lineTo(539, doc.y + 6).strokeColor('#1f4e79').stroke();
    doc.moveDown(1.5).fillColor('#000').fontSize(10);
    doc.text('Our ref: ' + ref);
    doc.text('Date: the answer date you record (on or after the issue date)');
    doc.moveDown();
    doc.text('To: Procurement, Demo EPC Contractor (fake)');
    doc.text('Project: ' + prj);
    doc.moveDown();
    doc.font('Helvetica-Bold').text('Subject: Acknowledgement of purchase order ' + po + ' (' + total + ')');
    doc.moveDown().font('Helvetica');
    doc.text('We acknowledge receipt of the above purchase order. Our answer:');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(14).fillColor(result.startsWith('ACCEPTED WITH') ? '#b7791f' : '#2f855a').text(result);
    doc.moveDown().font('Helvetica').fontSize(10).fillColor('#000');
    for (const b of body) { doc.text(b); doc.moveDown(0.5); }
    doc.moveDown(1.5).text('Signed and stamped: ____________________     Sales Manager (fake)');
    // What to type in the demo
    doc.moveDown(2);
    const y = doc.y;
    doc.rect(56, y, 483, 18 + enter.length * 15).fill('#eef3f7');
    doc.fillColor('#1f4e79').font('Helvetica-Bold').fontSize(9).text('ENTER IN THE DEMO (Vendor POs tab > Record the vendor\'s answer)', 64, y + 6);
    doc.fillColor('#000').font('Helvetica').fontSize(9);
    enter.forEach(([k, v], i) => doc.text(k + ': ' + v, 64, y + 20 + i * 15, { width: 467 }));
    doc.moveDown(2).fontSize(8).fillColor('#999').text('FAKE DATA for the ERP demo. No real vendor, project or purchase order.', 56);
    doc.end();
    out.on('finish', resolve);
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-va-'));
  const { prj } = await seed(dir);
  const all = {};
  for (const p of prj.list()) for (const x of prj.vpoView(prj.load(p.id)) || []) all[x.number] = { ...x, prj: p.id + ' ' + p.name };
  fs.rmSync(dir, { recursive: true, force: true });
  const get = (n) => { if (!all[n]) throw new Error('No vendor PO ' + n + ' in the sample data.'); return all[n]; };
  const tot = (x) => Object.entries(x.totals).map(([c, n]) => money(n) + ' ' + c).join(' + ');
  const v = (n) => { const x = get(n); return { po: x.label, prj: x.prj, total: tot(x) }; };

  const letters = [
    ['VENDOR-01-PRJ-2607-EVG-Accepted.pdf', { vendor: 'EuroValve GmbH (fake)', address: 'Industriestrasse 1, Musterstadt, Germany', ref: 'EV-OA-26-1140', ...v('PO-2607-EVG-VLV'),
      result: 'ACCEPTED', body: ['We accept the purchase order as issued: items, quantities, prices, delivery and payment terms.', 'Order confirmation number EV-OA-26-1140. Delivery as per the PO.'],
      enter: [['PO', 'PO-2607-EVG-VLV Rev 00 (issue it first)'], ['Answer', 'Accepted'], ['File', 'this letter'], ['Comment', 'optional, e.g. Order confirmation EV-OA-26-1140']] }],
    ['VENDOR-02-PRJ-2607-CCS-Deviation-delivery.pdf', { vendor: 'Cairo Cables & Switchgear (fake)', address: '10th of Ramadan City, Egypt', ref: 'CCS-OA-26-0877', ...v('PO-2607-CCS-CBL'),
      result: 'ACCEPTED WITH DEVIATIONS', body: ['We accept the purchase order with one deviation:', '1. Delivery: the cable is no longer ex-stock. 200 m within 1 week, the remaining 200 m within 5 weeks of the PO.', 'All other terms accepted.'],
      enter: [['PO', 'PO-2607-CCS-CBL Rev 00 (issue it first)'], ['Answer', 'Accepted with deviations'], ['Deviations', 'Delivery'], ['File', 'this letter'], ['Comment', '200 m in 1 week, 200 m in 5 weeks (not ex-stock)'], ['Next', 'Project Manager decides (no Technical: item not changed)']] }],
    ['VENDOR-03-PRJ-2608-CCS-Deviation-price-payment.pdf', { vendor: 'Cairo Cables & Switchgear (fake)', address: '10th of Ramadan City, Egypt', ref: 'CCS-OA-26-0881', ...v('PO-2608-CCS-ELP+CBL'),
      result: 'ACCEPTED WITH DEVIATIONS', body: ['We accept the purchase order with the following deviations:', '1. Price: +4% on the LV power cable (copper price increase since our offer).', '2. Payment terms: 40% advance instead of 30%, balance on delivery.', 'Items, quantities and delivery accepted.'],
      enter: [['PO', 'PO-2608-CCS-ELP+CBL Rev 00 (already issued, overdue)'], ['Answer', 'Accepted with deviations'], ['Deviations', 'Price, Payment terms'], ['File', 'this letter'], ['Comment', 'Cable +4% (copper); 40% advance instead of 30%'], ['Next', 'Project Manager decides']] }],
    ['VENDOR-04-PRJ-2608-PIL-Accepted-with-comment.pdf', { vendor: 'Precision Instruments Ltd (fake)', address: '1 Sample Road, Testford, United Kingdom', ref: 'PIL-ACK-5702', ...v('PO-2608-PIL-INS'),
      result: 'ACCEPTED', body: ['We accept the purchase order without deviation.', 'Comment: the flow meters will be shipped with factory calibration certificates; please send the final tag numbers within 2 weeks.'],
      enter: [['PO', 'PO-2608-PIL-INS Rev 00 (issue it first)'], ['Answer', 'Accepted'], ['File', 'this letter'], ['Comment', 'Calibration certificates included; send tag numbers within 2 weeks']] }],
    ['VENDOR-05-PRJ-2609-SLP-Deviation-item-incoterm.pdf', { vendor: 'Steel Line Piping (fake)', address: 'Industrial Zone, 6th of October City, Egypt', ref: 'SLP-OA-26-0412', ...v('PO-2609-SLP-VLV'),
      result: 'ACCEPTED WITH DEVIATIONS', body: ['We accept the purchase order with the following deviations:', '1. Item / model: we supply butterfly valves DN300 PN16 (model SLP-BV-16) instead of PN10, at the same price.', '2. Incoterm: EXW our works instead of DAP site.'],
      enter: [['PO', 'PO-2609-SLP-VLV Rev 00 (issue it first)'], ['Answer', 'Accepted with deviations'], ['Deviations', 'Item / model, Incoterm'], ['File', 'this letter'], ['Comment', 'PN16 model SLP-BV-16 instead of PN10, same price; EXW instead of DAP'], ['Next', 'Technical first (item / model), then the Project Manager']] }],
  ];
  for (const [f, d] of letters) await letter(f, d);
  fs.writeFileSync(path.join(OUT, 'README.md'), '# Fake vendor answers (Stage 8)\n\nFor the vendor POs in the sample data (`npm run seed`). Upload with **Vendor POs → Record the vendor\'s answer**. Each letter ends with the values to enter.\n\n| File | Vendor PO | Answer |\n|---|---|---|\n' +
    letters.map(([f, d]) => '| `' + f + '` | ' + d.po + ' | ' + d.result.toLowerCase() + d.enter.filter(([k]) => k === 'Deviations').map(([, x]) => ': ' + x).join('') + ' |').join('\n') + '\n\nRemake: `node scripts/make-test-vendor-answers.js`\n');
  console.log('Written to test-data/vendor-answers:\n  ' + letters.map(([f]) => f).join('\n  '));
}
main().catch((e) => { console.error(e); process.exit(1); });
