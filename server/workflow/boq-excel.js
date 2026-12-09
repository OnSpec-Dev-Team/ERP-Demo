'use strict';
// BOQ Excel template: build it, and read an uploaded file back into lines.
// Template columns (row 1 = headers): Item No | Description | Discipline | Unit | Quantity

const ExcelJS = require('exceljs');

const HEADERS = ['Item No', 'Description', 'Discipline', 'Unit', 'Quantity'];

async function buildTemplate(lists) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BOQ');
  ws.columns = [
    { header: HEADERS[0], key: 'item_no', width: 10 },
    { header: HEADERS[1], key: 'description', width: 50 },
    { header: HEADERS[2], key: 'discipline', width: 16 },
    { header: HEADERS[3], key: 'unit', width: 10 },
    { header: HEADERS[4], key: 'qty', width: 12 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRow({ item_no: '1.1', description: 'Example: GRP pipe DN200 PN10', discipline: 'piping', unit: 'm', qty: 120 });
  ws.addRow({ item_no: '2.1', description: 'Example: LV cable 4x95 mm2', discipline: 'electrical', unit: 'm', qty: 450 });

  const ls = wb.addWorksheet('Lists');
  ls.columns = [{ header: 'Discipline', width: 18 }, { header: 'Unit', width: 10 }];
  ls.getRow(1).font = { bold: true };
  const n = Math.max(lists.disciplines.length, lists.units.length);
  for (let i = 0; i < n; i++) {
    ls.addRow([lists.disciplines[i] ? lists.disciplines[i].code : null, lists.units[i] ? lists.units[i].code : null]);
  }
  for (let r = 2; r <= 1000; r++) {
    ws.getCell('C' + r).dataValidation = { type: 'list', allowBlank: true, formulae: ['Lists!$A$2:$A$' + (lists.disciplines.length + 1)] };
    ws.getCell('D' + r).dataValidation = { type: 'list', allowBlank: true, formulae: ['Lists!$B$2:$B$' + (lists.units.length + 1)] };
  }
  return wb.xlsx.writeBuffer();
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.result !== undefined) return cellText(v.result);
    if (v.text !== undefined) return String(v.text);
  }
  return String(v).trim();
}

function matchCode(list, raw) {
  const s = raw.toLowerCase();
  const hit = list.find((x) => x.code.toLowerCase() === s || x.label.toLowerCase() === s);
  return hit ? hit.code : null;
}

// Returns { lines: [{item_no, description, discipline, unit, qty}], warnings: [string] }
async function parseBoq(buffer, lists) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch (e) {
    return { lines: [], warnings: ['The file is not a readable Excel (.xlsx) file.'] };
  }
  const ws = wb.getWorksheet('BOQ') || wb.worksheets[0];
  if (!ws) return { lines: [], warnings: ['The Excel file has no sheets.'] };

  const head = HEADERS.map((_, i) => cellText(ws.getRow(1).getCell(i + 1).value).toLowerCase());
  const expected = HEADERS.map((h) => h.toLowerCase());
  if (head.join('|') !== expected.join('|')) {
    return { lines: [], warnings: ['Row 1 must be the template headers: ' + HEADERS.join(' | ') + '. Download the template and copy your BOQ into it.'] };
  }

  const lines = [];
  const warnings = [];
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    if (r === 1) return;
    const item_no = cellText(row.getCell(1).value);
    const description = cellText(row.getCell(2).value);
    const discRaw = cellText(row.getCell(3).value);
    const unitRaw = cellText(row.getCell(4).value);
    const qtyRaw = cellText(row.getCell(5).value);
    if (!item_no && !description && !discRaw && !unitRaw && !qtyRaw) return;

    const discipline = discRaw ? matchCode(lists.disciplines, discRaw) : null;
    const unit = unitRaw ? matchCode(lists.units, unitRaw) : null;
    const qtyNum = Number(qtyRaw.replace(/,/g, ''));
    const qty = qtyRaw !== '' && Number.isFinite(qtyNum) ? qtyNum : null;

    if (!item_no) warnings.push('Row ' + r + ': item no. is empty.');
    if (discRaw && !discipline) warnings.push('Row ' + r + ': unknown discipline "' + discRaw + '".');
    if (unitRaw && !unit) warnings.push('Row ' + r + ': unknown unit "' + unitRaw + '".');
    if (qtyRaw !== '' && qty === null) warnings.push('Row ' + r + ': quantity "' + qtyRaw + '" is not a number.');

    lines.push({ item_no, description, discipline, unit, qty });
  });
  if (!lines.length) warnings.push('No BOQ lines were found under the header row.');
  return { lines, warnings };
}

module.exports = { buildTemplate, parseBoq, HEADERS };
