'use strict';
// Builds the sample BOQ Excel files in test-data/boq/ (fake data), using the app's own template.
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { buildTemplate, parseBoq } = require('../server/workflow/boq-excel');
const lists = require('../seed/master/lists.json');

const P = 'piping', M = 'mechanical', E = 'electrical', C = 'civil', I = 'instrumentation';

const pump = [
  ['1.1', 'GRP pipe DN400 PN10, buried', P, 'm', 850],
  ['1.2', 'GRP fittings DN400 (bends, tees, reducers)', P, 'set', 1],
  ['1.3', 'Ductile iron pipe DN300 inside pump house', P, 'm', 60],
  ['2.1', 'Butterfly valve DN400 PN16, gear operated', P, 'nos', 6],
  ['2.2', 'Non-return valve DN300 PN16', P, 'nos', 3],
  ['2.3', 'Air release valve DN100', P, 'nos', 4],
  ['3.1', 'Horizontal split-case pump 250 m3/h at 60 m, with motor', M, 'nos', 3],
  ['3.2', 'Surge vessel 10 m3, carbon steel', M, 'nos', 1],
  ['3.3', 'Overhead crane 5 t, single girder', M, 'nos', 1],
  ['4.1', 'MCC panel with VFDs for 3 pumps', E, 'lot', 1],
  ['4.2', 'LV cable 4x185 mm2 Cu/XLPE/SWA/PVC', E, 'm', 420],
  ['5.1', 'Electromagnetic flow meter DN400', I, 'nos', 1],
  ['5.2', 'Pressure transmitter 0–16 bar', I, 'nos', 4],
  ['6.1', 'Reinforced concrete for pump house', C, 'm3', 310],
  ['6.2', 'Excavation and backfill for pipeline', C, 'm3', 2400],
];

// Rev 1 of the same tender: client addendum.
const pumpRev1 = pump
  .filter((l) => l[0] !== '3.3')                                     // crane removed
  .map((l) => l[0] === '1.1' ? ['1.1', l[1], P, 'm', 920]           // qty changed
    : l[0] === '3.1' ? ['3.1', 'Horizontal split-case pump 280 m3/h at 65 m, with motor', M, 'nos', 3] // description changed
    : l);
pumpRev1.push(['5.3', 'Level transmitter, ultrasonic, for wet well', I, 'nos', 2]); // new line

const pipeline = [];
const dns = [600, 500, 400, 300, 250, 200];
dns.forEach((dn, i) => {
  const s = i + 1;
  pipeline.push([s + '.1', 'HDPE pipe PE100 SDR17 DN' + dn, P, 'm', 1500 - i * 180]);
  pipeline.push([s + '.2', 'HDPE electrofusion fittings DN' + dn, P, 'set', 1]);
  pipeline.push([s + '.3', 'Gate valve DN' + dn + ' PN16 with chamber', P, 'nos', 4 + i]);
  pipeline.push([s + '.4', 'Washout valve assembly DN' + Math.round(dn / 4), P, 'nos', 2 + i]);
  pipeline.push([s + '.5', 'Trench excavation and bedding for DN' + dn, C, 'm3', 3000 - i * 300]);
});
pipeline.push(['7.1', 'Precast valve chambers', C, 'nos', 30]);
pipeline.push(['7.2', 'Road crossing by thrust boring', C, 'm', 140]);
pipeline.push(['8.1', 'Cathodic protection for steel sections', E, 'ls', 1]);
pipeline.push(['8.2', 'Pipeline marker posts and warning tape', P, 'lot', 1]);
pipeline.push(['9.1', 'Hydrotest and disinfection', P, 'ls', 1]);

// Labels instead of codes (Piping, Metre, ...): the import accepts both.
const tanks = [
  ['1.1', 'Glass-fused steel tank 5,000 m3, with roof', 'Mechanical', 'Number', 2],
  ['1.2', 'Tank internal ladder and handrails, galvanised', 'Mechanical', 'Set', 2],
  ['2.1', 'Duplex SS pipe DN200 for tank inlet/outlet', 'Piping', 'Metre', 140],
  ['2.2', 'Carbon steel pipe DN250, epoxy lined', 'Piping', 'Metre', 220],
  ['2.3', 'Pipe supports, galvanised steel', 'Piping', 'Kilogram', 3800],
  ['3.1', 'Sodium hypochlorite dosing skid, 2 duty + 1 standby', 'Mechanical', 'Set', 1],
  ['3.2', 'Chemical storage tank HDPE 10 m3', 'Mechanical', 'Number', 2],
  ['4.1', 'Residual chlorine analyser', 'Instrumentation', 'Number', 2],
  ['4.2', 'Radar level transmitter', 'Instrumentation', 'Number', 2],
  ['4.3', 'PLC and SCADA integration', 'Instrumentation', 'Lump sum', 1],
  ['5.1', 'Instrument cable 2x1.5 mm2 screened', 'Electrical', 'Metre', 900],
  ['5.2', 'Lighting and small power for valve house', 'Electrical', 'Lot', 1],
  ['6.1', 'Tank foundation ring beam, reinforced concrete', 'Civil', 'Cubic metre', 260],
  ['6.2', 'Waterproofing membrane for valve house roof', 'Civil', 'Square metre', 180],
  ['6.3', 'Structural steel for pipe bridge', 'Civil', 'Ton', 12.5],
];

// Deliberate mistakes, to see the import warnings.
const errors = [
  ['1.1', 'UPVC pipe DN160 PN10', P, 'm', 300],
  ['', 'UPVC fittings DN160 (item no. missing)', P, 'set', 1],
  ['1.3', 'Check valve DN160 (unknown unit "pcs")', P, 'pcs', 5],
  ['2.1', 'Submersible pump 50 m3/h (quantity is text)', M, 'nos', 'three'],
  ['2.2', 'Pump guide rails (unknown discipline "plumbing")', 'plumbing', 'set', 2],
  ['3.1', 'Control panel (unit missing)', E, '', 1],
  ['3.2', 'Cable tray 300 mm (quantity missing)', E, 'm', ''],
  ['4.1', 'Wet well concrete', C, 'm3', '1,250'],
];

const files = [
  ['BOQ-01-Pump-Station-Rev0.xlsx', pump],
  ['BOQ-02-Pump-Station-Rev1-addendum.xlsx', pumpRev1],
  ['BOQ-03-Transmission-Pipeline-large.xlsx', pipeline],
  ['BOQ-04-Storage-Tanks-labels.xlsx', tanks],
  ['BOQ-05-With-errors.xlsx', errors],
];

(async () => {
  const dir = path.join(__dirname, '..', 'test-data', 'boq');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, rows] of files) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildTemplate(lists));
    const ws = wb.getWorksheet('BOQ');
    ws.spliceRows(2, 2); // drop the template's example lines
    rows.forEach((r, i) => { ws.getRow(i + 2).values = r; });
    const buf = await wb.xlsx.writeBuffer();
    fs.writeFileSync(path.join(dir, name), Buffer.from(buf));
    const { lines, warnings } = await parseBoq(Buffer.from(buf), lists);
    console.log(name, '->', lines.length, 'lines,', warnings.length, 'warnings', warnings.length ? '\n   ' + warnings.join('\n   ') : '');
  }
})();
