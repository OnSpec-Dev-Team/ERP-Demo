'use strict';
// Writes test-data/vendor-answers/: six fake vendor letters (answers on a PO sent, acknowledgements,
// a Request for Variation) for the POs in the sample data (npm run seed), to upload in the POs tab.
// Each letter ends with the exact values to enter.
//   node scripts/make-test-vendor-answers.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const PDFDocument = require('pdfkit');
const { seed } = require('./seed');

const OUT = path.join(__dirname, '..', 'test-data', 'vendor-answers');
const money = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function letter(file, { vendor, address, ref, po, prj, total, result, body, enter, subject, intro }) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: (subject || 'Acknowledgement of purchase order') + ' ' + po, Author: vendor } });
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
    doc.font('Helvetica-Bold').text('Subject: ' + (subject || 'Acknowledgement of purchase order') + ' ' + po + (total ? ' (' + total + ')' : ''));
    doc.moveDown().font('Helvetica');
    doc.text(intro || 'We acknowledge receipt of the above purchase order. Our answer:');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(14).fillColor(['ACCEPTED', 'ACKNOWLEDGED', 'ADDENDUM SIGNED'].includes(result) ? '#2f855a' : '#b7791f').text(result);
    doc.moveDown().font('Helvetica').fontSize(10).fillColor('#000');
    for (const b of body) { doc.text(b); doc.moveDown(0.5); }
    doc.moveDown(1.5).text('Signed and stamped: ____________________     Sales Manager (fake)');
    // What to type in the demo
    doc.moveDown(2);
    const y = doc.y;
    doc.rect(56, y, 483, 18 + enter.length * 15).fill('#eef3f7');
    doc.fillColor('#1f4e79').font('Helvetica-Bold').fontSize(9).text('ENTER IN THE DEMO (POs tab of the project)', 64, y + 6);
    doc.fillColor('#000').font('Helvetica').fontSize(9);
    enter.forEach(([k, v], i) => doc.text((k + ': ' + v).replace(/→/g, '->'), 64, y + 20 + i * 15, { width: 467 }));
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
  for (const p of prj.list()) for (const x of prj.posView(prj.load(p.id)) || []) all[x.label] = { ...x, prj: p.id + ' ' + p.name };
  fs.rmSync(dir, { recursive: true, force: true });
  const get = (n) => { if (!all[n]) throw new Error('No PO ' + n + ' in the sample data.'); return all[n]; };
  const tot = (x) => Object.entries(x.revisions[x.revisions.length - 1].totals.by_currency).map(([c, n]) => money(n) + ' ' + c).join(' + ');
  const v = (n) => { const x = get(n); return { po: x.label, prj: x.prj, total: tot(x) }; };

  const letters = [
    ['VENDOR-01-PRJ-2605-PIL-Accepted.pdf', { vendor: 'Precision Instruments Ltd (fake)', address: '1 Sample Road, Testford, United Kingdom', ref: 'PIL-ACK-5521', ...v('PO-2605-INS-PIL-R00'),
      result: 'ACCEPTED', body: ['We accept the purchase order as sent: items, quantities, prices, delivery and payment terms.', 'The flow meter ships with its factory calibration certificate.'],
      enter: [['PO', 'PO-2605-INS-PIL-R00 (sent, waiting for the vendor)'], ['Action', 'Record the vendor\'s answer'], ['Answer', 'Accepted'], ['File', 'this letter'], ['Next', 'Approved once the CPO approves too (Project Control already did)']] }],
    ['VENDOR-02-PRJ-2605-CCS-Comments-price-delivery.pdf', { vendor: 'Cairo Cables & Switchgear (fake)', address: '10th of Ramadan City, Egypt', ref: 'CCS-OA-26-0877', ...v('PO-2605-CBL-CCS-R00'),
      result: 'COMMENTS', body: ['We cannot accept the purchase order as sent:', '1. Price: +4% on the LV power cable (copper price increase since our offer).', '2. Delivery: no longer ex-stock; 3 weeks from the PO.', 'Please send a revised PO.'],
      enter: [['PO', 'PO-2605-CBL-CCS-R00 (answer overdue)'], ['Action', 'Record the vendor\'s answer'], ['Answer', 'Comments: changes asked'], ['Changes', 'Price, Delivery'], ['File', 'this letter'], ['Comment', 'Cable +4% (copper); 3 weeks, not ex-stock'], ['Next', 'R01 for Procurement, then to all three again']] }],
    ['VENDOR-03-PRJ-2608-CCS-Acknowledged.pdf', { vendor: 'Cairo Cables & Switchgear (fake)', address: '10th of Ramadan City, Egypt', ref: 'CCS-OA-26-0881', ...v('PO-2608-CBL-CCS-R00'),
      result: 'ACKNOWLEDGED', body: ['We return the purchase order signed and stamped as our acknowledgement.', 'Order confirmation number CCS-OA-26-0881.'],
      enter: [['PO', 'PO-2608-CBL-CCS-R00 (acknowledgement overdue)'], ['Action', 'Record the acknowledgement'], ['Vendor', 'Acknowledged'], ['File', 'this letter'], ['Next', 'Binding']] }],
    ['VENDOR-04-PRJ-2607-EVG-Edit-before-ack.pdf', { vendor: 'EuroValve GmbH (fake)', address: 'Industriestrasse 1, Musterstadt, Germany', ref: 'EV-OA-26-1140', ...v('PO-2607-VLV-EVG-R00'),
      result: 'EDIT ASKED', body: ['Before signing, please correct the purchase order:', 'Payment terms: 30% advance against an advance payment guarantee, 70% on delivery.'],
      enter: [['PO', 'PO-2607-VLV-EVG-R00 (send it for acknowledgement first)'], ['Action', 'Record the acknowledgement'], ['Vendor', 'Asks for an edit'], ['File', 'this letter'], ['Comment', '30% advance with guarantee, 70% on delivery'], ['Next', 'R01: full round again (vendor, PC, CPO, client, acknowledgement)']] }],
    ['VENDOR-05-PRJ-2609-SLP-Refused.pdf', { vendor: 'Steel Line Piping (fake)', address: 'Industrial Zone, 6th of October City, Egypt', ref: 'SLP-REF-26-0412', ...v('PO-2609-VLV-SLP-R00'),
      result: 'REFUSED', body: ['We regret we cannot supply the butterfly valves DN300 PN10 within the delivery time of the PO.', 'Our foundry is fully booked until the end of the second quarter.'],
      enter: [['PO', 'PO-2609-VLV-SLP-R00 (send it first)'], ['Action', 'Record the vendor\'s answer'], ['Answer', 'Refused to supply'], ['Reason', 'No capacity / out of stock'], ['File', 'optional'], ['Comment', 'Foundry booked until Q2'], ['Next', 'PO cancelled; Valves back to RFQ']] }],
    ['VENDOR-06-PRJ-2610-PIL-Request-for-variation.pdf', { vendor: 'Precision Instruments Ltd (fake)', address: '1 Sample Road, Testford, United Kingdom', ref: 'PIL-RFV-5731', ...v('PO-2610-INS-PIL-R00'),
      result: 'REQUEST FOR VARIATION', body: ['Regarding our binding purchase order, we request:', '1. Quantity: 4 radar level transmitters instead of 3 (the spare asked by your site team).', '2. Delivery: 10 weeks instead of 8 for the full quantity.'],
      enter: [['PO', 'PO-2610-INS-PIL-R00 (binding)'], ['Action', 'Project Manager: Log a Request for Variation'], ['Changes', 'Quantity, Delivery'], ['File', 'this letter'], ['Comment', '4 instead of 3; 10 weeks'], ['Next', 'PM sends it to Procurement → addendum signed by the vendor → PM approves (-A01)']] }],
    // Addenda signed by the vendor (Procurement attaches one when submitting the addendum to the PM; optional).
    ['ADDENDUM-01-PRJ-2610-SLP-Valves-delivery.pdf', { vendor: 'Steel Line Piping (fake)', address: 'Industrial Zone, 6th of October City, Egypt', ref: 'SLP-ADD-26-0450', ...v('PO-2610-VLV-SLP-R00'), total: '',
      subject: 'Addendum A01 to purchase order', intro: 'We sign and stamp this addendum to the binding purchase order. All other terms stay unchanged.', result: 'ADDENDUM SIGNED',
      body: ['Delivery: 10 weeks from PO acknowledgement (was 8 weeks), because of the casting delay at our foundry.', 'Price, quantities, incoterm and payment terms: unchanged.'],
      enter: [['PO', 'PO-2610-VLV-SLP-R00, RFV-01 (delivery)'], ['Before', 'Project Manager: Send to Procurement'], ['Procurement', 'Delivery 10 weeks from PO acknowledgement → Submit the addendum'], ['File', 'this addendum (optional)'], ['Next', 'Project Manager approves → PO-2610-VLV-SLP-R00-A01']] }],
    ['ADDENDUM-02-PRJ-2610-PIL-Instruments-qty-delivery.pdf', { vendor: 'Precision Instruments Ltd (fake)', address: '1 Sample Road, Testford, United Kingdom', ref: 'PIL-ADD-5740', ...v('PO-2610-INS-PIL-R00'), total: '',
      subject: 'Addendum A01 to purchase order', intro: 'Following our request for variation PIL-RFV-5731, we sign and stamp this addendum. All other terms stay unchanged.', result: 'ADDENDUM SIGNED',
      body: ['Quantity: 4 radar level transmitters (was 3), same unit price.', 'Delivery: 10 weeks from PO acknowledgement (was 8 weeks) for the full quantity.'],
      enter: [['PO', 'PO-2610-INS-PIL-R00 (log RFV first with VENDOR-06)'], ['Procurement', 'Quantity 4; delivery 10 weeks from PO acknowledgement → Submit the addendum'], ['File', 'this addendum (optional)'], ['Next', 'Project Manager approves → PO-2610-INS-PIL-R00-A01']] }],
    ['ADDENDUM-03-PRJ-2611-CCS-Cables-price-qty.pdf', { vendor: 'Cairo Cables & Switchgear (fake)', address: '10th of Ramadan City, Egypt', ref: 'CCS-ADD-26-0902', ...v('PO-2611-CBL-CCS-R00'), total: '',
      subject: 'Addendum A01 to purchase order', intro: 'We sign and stamp this addendum to the binding purchase order. All other terms stay unchanged.', result: 'ADDENDUM SIGNED',
      body: ['LV power cable: unit price 11.87 (copper surcharge), quantity 340 m (+40 m for the revised cable route).'],
      enter: [['PO', 'PO-2611-CBL-CCS-R00, RFV-01 (with the PM: approve or return)'], ['If returned', 'Procurement submits again with this addendum'], ['File', 'this addendum (optional)'], ['Next', 'Project Manager approves → -A01']] }],
    ['ADDENDUM-00-Any-PO-fill-in.pdf', { vendor: 'Any vendor (fake)', address: 'Vendor address', ref: 'ADD-____', po: 'PO-______-R__', prj: 'any project (for example PRJ-2602)', total: '',
      subject: 'Addendum to purchase order', intro: 'We sign and stamp this addendum to the binding purchase order. All other terms stay unchanged.', result: 'ADDENDUM SIGNED',
      body: ['Change agreed: ______________________________________________', '(price / quantity / delivery / payment / incoterm, as logged in the Request for Variation)'],
      enter: [['Use', 'Any binding PO with a Request for Variation sent to Procurement'], ['Procurement', 'Enter the changed values → Submit the addendum'], ['File', 'this addendum (optional)'], ['Next', 'Project Manager approves → -A01']] }],
  ];
  for (const [f, d] of letters) await letter(f, d);
  fs.writeFileSync(path.join(OUT, 'README.md'), '# Fake vendor letters and signed addenda (POs)\n\nFor the POs in the sample data (`npm run seed`). Upload in the project\'s **POs** tab. Each file ends with the values to enter. Every upload is optional; an uploaded file is listed in the project\'s History.\n\n| File | PO | Letter |\n|---|---|---|\n' +
    letters.map(([f, d]) => '| `' + f + '` | ' + d.po + ' | ' + d.result.toLowerCase() + d.enter.filter(([k]) => k === 'Changes').map(([, x]) => ': ' + x).join('') + ' |').join('\n') + '\n\nRemake: `node scripts/make-test-vendor-answers.js`\n');
  console.log('Written to test-data/vendor-answers:\n  ' + letters.map(([f]) => f).join('\n  '));
}
main().catch((e) => { console.error(e); process.exit(1); });
