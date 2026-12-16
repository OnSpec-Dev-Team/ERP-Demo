'use strict';
// Writes test-data/po/: sample PO PDFs (exported by the app itself from a seeded copy of the
// data) and fake client answer letters to upload with "Record the client's answer".
//   node scripts/make-test-po.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const PDFDocument = require('pdfkit');
const { seed } = require('./seed');

const OUT = path.join(__dirname, '..', 'test-data', 'po');

function letter(file, { ref, date, po, result, body }) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const out = fs.createWriteStream(path.join(OUT, file));
    doc.pipe(out);
    doc.font('Helvetica-Bold').fontSize(16).text('Red Sea Petrochem (fake)');
    doc.font('Helvetica').fontSize(9).fillColor('#666').text('Projects Directorate · 12 Fake Street, Cairo · demo only, not a real organisation');
    doc.moveDown(1.5).fillColor('#000').fontSize(10);
    doc.text('Ref: ' + ref); doc.text('Date: ' + date); doc.moveDown();
    doc.text('To: Project Manager, Demo EPC Contractor (fake)');
    doc.moveDown();
    doc.font('Helvetica-Bold').text('Subject: Approval of purchase order ' + po);
    doc.moveDown().font('Helvetica');
    doc.text('With reference to your transmittal of the above purchase order for our review, please note our decision:');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(13).text(result);
    doc.moveDown().font('Helvetica').fontSize(10);
    for (const b of body) { doc.text(b); doc.moveDown(0.6); }
    doc.moveDown(2).text('Engineer in charge (fake)');
    doc.moveDown(3).fontSize(8).fillColor('#999').text('FAKE DATA for the ERP demo. No real client, project or purchase order.');
    doc.end();
    out.on('finish', resolve);
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-po-'));
  const { prj } = await seed(dir);
  const files = [];
  for (const p of prj.list().filter((x) => x.po)) {
    const full = prj.load(p.id);
    const po = prj.poView(full);
    for (const r of po.revisions) {
      const name = po.number + '_Rev_' + String(r.rev).padStart(2, '0') + '_' + r.status + '.pdf';
      fs.writeFileSync(path.join(OUT, name), await prj.poPdf(p.id, r.rev));
      files.push(name);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  await letter('CLIENT-01-Approved.pdf', { ref: 'RSP/PRJ/2026/0412', date: 'see the answer date you record', po: 'PO-PRJ-2606-01 Rev 00', result: 'APPROVED', body: ['The purchase order is approved as submitted. You may proceed with issuing it to the vendors.'] });
  await letter('CLIENT-02-Approved-with-comments.pdf', { ref: 'RSP/PRJ/2026/0413', date: 'see the answer date you record', po: 'PO-PRJ-2606-01 Rev 00', result: 'APPROVED WITH COMMENTS', body: ['1. Submit the factory acceptance test procedure of the dosing skid 4 weeks before the test.', '2. Gas detectors shall be delivered with calibration certificates.', 'The comments shall be passed to the vendors with the purchase order.'] });
  await letter('CLIENT-03-Rejected-vendor-not-on-list.pdf', { ref: 'RSP/PRJ/2026/0414', date: 'see the answer date you record', po: 'PO-PRJ-2606-01 Rev 00', result: 'REJECTED', body: ['The vendor proposed for the gas detectors is not on the approved vendor list of the contract (Appendix V).', 'Please propose a vendor from the approved list and resubmit.'] });
  await letter('CLIENT-04-Rejected-VAT.pdf', { ref: 'RSP/PRJ/2026/0415', date: 'see the answer date you record', po: 'PO-PRJ-2606-01 Rev 00', result: 'REJECTED', body: ['The VAT treatment is wrong: this contract is zero-rated (contract clause 14.3). Correct the PO and resubmit.'] });
  console.log('Written to test-data/po:\n  ' + files.concat(['CLIENT-01..04 letters']).join('\n  '));
}
main().catch((e) => { console.error(e); process.exit(1); });
