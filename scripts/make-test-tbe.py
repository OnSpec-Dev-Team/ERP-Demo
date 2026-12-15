"""Builds the sample Technical Bid Evaluation (TBE) reports in test-data/tbe/ (fake data, PDF).
Usual TBE sheet: header block, documents reviewed, compliance matrix (requirement vs offer vs
compliance), deviations and clarifications, overall result, prepared / checked / approved.
Each one matches an offer in test-data/offers/. Needs reportlab:  python scripts/make-test-tbe.py"""
import os
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

OUT = os.path.join(os.path.dirname(__file__), '..', 'test-data', 'tbe')
ss = getSampleStyleSheet()
H, B, S = ss['Title'], ss['BodyText'], ss['Heading3']
SM = B.clone('sm', fontSize=8, leading=10)
GRID = [('GRID', (0, 0), (-1, -1), 0.5, colors.grey), ('VALIGN', (0, 0), (-1, -1), 'TOP')]
TINT = colors.HexColor('#eef3f7')
MARK = {'C': ('Complies', '#d9efdc'), 'D': ('Deviation', '#fde2c8'), 'Q': ('Clarify', '#fff3bf'), 'N': ('Not compliant', '#f8d0d0')}
RESULT = {'A': ('TECHNICALLY ACCEPTABLE', '#2e7d32'), 'AC': ('ACCEPTABLE WITH COMMENTS', '#b26a00'), 'R': ('NOT ACCEPTABLE', '#c62828')}
FOOT = 'Simulation document: all company names, references and figures are fake and used only to test the ERP demo.'


def P(x, st=SM):
    return Paragraph(x, st)


def tbe(fname, t):
    doc = SimpleDocTemplate(os.path.join(OUT, fname), pagesize=landscape(A4), title=t['no'], topMargin=28, bottomMargin=28)
    W = 770
    head = Table([[P('<font size=14><b>TECHNICAL BID EVALUATION (TBE)</b></font><br/>EPC Contractor (demo) · Technical Department', B),
                   P('<para align=right>Doc. No. <b>%s</b><br/>Rev %s · %s</para>' % (t['no'], t['rev'], t['date']), B)]], colWidths=[W - 200, 200])
    head.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, 0), 1.2, colors.HexColor('#1f4e79')), ('VALIGN', (0, 0), (-1, -1), 'BOTTOM')]))
    info = [('Project', t['project']), ('Package / RFQ', t['rfq']), ('Bidder', t['vendor']), ('Offer', t['offer']),
            ('Specification', t['spec']), ('Evaluated by', 'Technical (one person per department in the demo)')]
    it = Table([[P('<b>%s</b>' % a, B), P(b, B), P('<b>%s</b>' % c, B), P(d, B)] for (a, b), (c, d) in zip(info[::2], info[1::2])],
               colWidths=[100, 285, 100, 285])
    it.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (0, -1), TINT), ('BACKGROUND', (2, 0), (2, -1), TINT)]))
    s = [head, Spacer(1, 6), it, Spacer(1, 6), Paragraph('1. Documents reviewed', S)]
    dr = [['Document', 'Received', 'Status']] + [[P(a), b, P(c)] for a, b, c in t['docs']]
    d = Table(dr, colWidths=[420, 80, 270]); d.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (-1, 0), TINT), ('FONTSIZE', (0, 0), (-1, -1), 8)]))
    s += [d, Spacer(1, 6), Paragraph('2. Compliance matrix', S)]
    rows = [['No', 'Requirement (specification / data sheet)', 'Vendor offer', 'Compliance', 'Remarks']]
    style = GRID + [('BACKGROUND', (0, 0), (-1, 0), TINT), ('FONTSIZE', (0, 0), (-1, -1), 8)]
    for i, (req, off, m, rem) in enumerate(t['matrix'], 1):
        rows.append([str(i), P(req), P(off), P('<b>%s</b>' % MARK[m][0]), P(rem)])
        style.append(('BACKGROUND', (3, i), (3, i), colors.HexColor(MARK[m][1])))
    m = Table(rows, colWidths=[25, 235, 215, 75, 220], repeatRows=1); m.setStyle(TableStyle(style))
    s += [m, Spacer(1, 6), Paragraph('3. Deviations and clarifications', S)]
    s += [Paragraph('• ' + x, B) for x in t['notes']]
    label, col = RESULT[t['result']]
    res = Table([[P('<b>Overall result</b>', B), P('<font color="%s"><b>%s</b></font><br/>%s' % (col, label, t['summary']), B)]], colWidths=[130, W - 130])
    res.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (0, 0), TINT)]))
    sig = Table([['', 'Prepared', 'Checked', 'Approved'], ['Name', t['by'][0], t['by'][1], t['by'][2]], ['Date', t['date'], t['date'], t['date']], ['Signature', '', '', '']],
                colWidths=[100, 223, 223, 224], rowHeights=[None, None, None, 26])
    sig.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (-1, 0), TINT), ('BACKGROUND', (0, 0), (0, -1), TINT), ('FONTSIZE', (0, 0), (-1, -1), 8)]))
    how = Table([[P('<b>For the tester</b>', B), P(t['howto'], B)]], colWidths=[130, W - 130])
    how.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f4f4f4'))]))
    s += [Spacer(1, 6), KeepTogether([res, Spacer(1, 6), sig, Spacer(1, 6), how]), Spacer(1, 8), Paragraph('<i>' + FOOT + '</i>', ss['Italic'])]
    doc.build(s)


BY = ('Eng. Sara Nabil (fake)', 'Eng. Karim Adel (fake)', 'Eng. Mona Samir (fake)')
T = [
 ('TBE-01-Pumps-PRJ-2602-AquaPump.pdf', dict(
   no='TBE-PRJ-2602-PMP-01', rev='0', date='2026-12-15', project='PRJ-2602 Booster Pump Station BPS-4 (fake)',
   rfq='Pumps · PRJ-2602-PMP', vendor='AquaPump Industries (fake), Italy', offer='AQ-Q-26-0412 dated 2026-12-10 (OFFER-01)',
   spec='SPEC-M-201 Horizontal split-case pumps (fake)', by=BY, result='AC',
   docs=[('Pump data sheets and performance curves', 'Yes', 'Reviewed – comments'), ('General arrangement drawing', 'Yes', 'Reviewed – no comments'),
         ('Motor data sheet', 'Yes', 'Reviewed – no comments'), ('Inspection and test plan', 'No', 'To be submitted after PO')],
   matrix=[('Duty point 300 l/s at 65 m, efficiency ≥ 84%', '300 l/s at 65 m, 85.2% at duty', 'C', '—'),
           ('NPSH required ≤ 6.0 m at duty', '5.4 m', 'C', '—'),
           ('Impeller duplex stainless steel 1.4460', 'Duplex 1.4517', 'D', 'Equivalent PREN; accepted.'),
           ('Motor 315 kW, IE3, IP55, 400 V 50 Hz', '315 kW IE3 IP55', 'C', 'IE4 option not required.'),
           ('Witnessed performance test on every pump', 'Witnessed test on 1 pump, certificates for 2', 'D', 'Accepted if the vendor tests all 3 at no cost if pump 1 fails.'),
           ('Spare parts for 2 years operation', 'Not listed in offer', 'Q', 'Vendor to confirm the list before PO.')],
   notes=['Duplex grade 1.4517 accepted as equivalent.', 'Witness test on one pump accepted with the condition above.', 'Spare parts list to be confirmed before PO (does not block award).'],
   summary='Offer meets the duty and materials; two minor deviations accepted, one clarification open.',
   howto='As Technical on PRJ-2602 → RFQ & evaluation → Pumps: <b>Accept</b> the TBE, attach this file, comment "Acceptable with comments: spare parts list before PO".')),
 ('TBE-02-Valves-PRJ-2602-EuroValve-REJECTED.pdf', dict(
   no='TBE-PRJ-2602-VLV-01', rev='0', date='2026-12-15', project='PRJ-2602 Booster Pump Station BPS-4 (fake)',
   rfq='Valves · PRJ-2602-VLV', vendor='EuroValve GmbH (fake), Germany', offer='EV-2026-7731 dated 2026-12-08 (OFFER-02)',
   spec='SPEC-P-310 Gate valves, resilient seated (fake)', by=BY, result='R',
   docs=[('Valve data sheet', 'Yes', 'Reviewed – comments'), ('Coating procedure and certificate', 'Yes', 'Reviewed – rejected'),
         ('WRAS / drinking water approval', 'No', 'Missing')],
   matrix=[('DN400, PN10 minimum', 'DN400 PN16', 'C', 'Higher rating accepted.'),
           ('Body ductile iron GJS-500-7', 'GJS-500-7', 'C', '—'),
           ('Fusion bonded epoxy coating ≥ 300 µm', '250 µm minimum', 'N', 'Below specification: not acceptable for buried service.'),
           ('Drinking water approval certificate', 'Not provided', 'N', 'Mandatory for potable water.'),
           ('Face-to-face EN 558 series 15', 'EN 558-15', 'C', '—')],
   notes=['Coating thickness below the 300 µm minimum.', 'Drinking water approval missing.',
          'Procurement to obtain a revised offer with 300 µm coating and the approval certificate.'],
   summary='Not acceptable in this revision: coating and drinking water approval do not meet the specification.',
   howto='As Technical on PRJ-2602 → Valves: <b>Reject</b> the TBE, attach this file, comment "Coating 250 µm below 300 µm; drinking water approval missing". Procurement then sees Rev 1.')),
 ('TBE-03-ControlPanel-PRJ-2602-VoltPower.pdf', dict(
   no='TBE-PRJ-2602-ELP-01', rev='0', date='2026-12-15', project='PRJ-2602 Booster Pump Station BPS-4 (fake)',
   rfq='Electrical Panels · PRJ-2602-ELP', vendor='Volt Power Systems (fake), UAE', offer='VPS/Q/26/1188 dated 2026-12-11 (OFFER-03)',
   spec='SPEC-E-410 Pump control panel (fake)', by=BY, result='A',
   docs=[('Single line diagram', 'Yes', 'Reviewed – no comments'), ('Panel GA drawing', 'Yes', 'Reviewed – no comments'),
         ('Type test certificate IEC 61439', 'Yes', 'Reviewed – no comments'), ('PLC I/O list', 'Yes', 'Reviewed – no comments')],
   matrix=[('Form 3b, IP54 indoor', 'Form 3b IP54', 'C', '—'), ('3 x soft starters 315 kW', '3 x 315 kW soft starters', 'C', '—'),
           ('PLC with HMI, duty / standby logic', 'PLC + 7" HMI, duty/standby/rotation', 'C', '—'),
           ('Type tested to IEC 61439-1/2', 'Certificate attached', 'C', '—'), ('20% spare space and I/O', '20% spare', 'C', '—')],
   notes=['No deviation.'],
   summary='Fully compliant with the specification and data sheets.',
   howto='As Technical on PRJ-2602 → Electrical Panels: <b>Accept</b> the TBE and attach this file.')),
 ('TBE-04-LVCable-PRJ-2601-CairoCables.pdf', dict(
   no='TBE-PRJ-2601-CBL-01', rev='0', date='2026-12-15', project='PRJ-2601 Water Treatment Plant Expansion – Phase 2 (fake)',
   rfq='Cables · PRJ-2601-CBL', vendor='Cairo Cables & Switchgear (fake), Egypt', offer='CCS-26-QT-0954 dated 2026-12-12 (OFFER-04)',
   spec='SPEC-E-420 LV power cables (fake)', by=BY, result='A',
   docs=[('Cable data sheet', 'Yes', 'Reviewed – no comments'), ('Type test report IEC 60502-1', 'Yes', 'Reviewed – no comments')],
   matrix=[('0.6/1 kV, 4 x 95 mm² Cu/XLPE/SWA/PVC', 'As specified', 'C', '—'), ('IEC 60502-1 type tested', 'Report attached', 'C', '—'),
           ('Drum lengths to suit route (3 x 500 + 1 x 100 m)', '4 x 400 m', 'D', 'Accepted: fewer joints on the long runs.'),
           ('Routine test certificate per drum', 'Will be supplied', 'C', '—')],
   notes=['Drum length change accepted.'],
   summary='Compliant; one minor deviation accepted.',
   howto='As Technical on PRJ-2601 → Cables: <b>Accept</b> the TBE and attach this file (after Procurement sends OFFER-04 as Rev).')),
 ('TBE-05-Civil-PRJ-2601-BuildRight.pdf', dict(
   no='TBE-PRJ-2601-CIV-01', rev='0', date='2026-12-15', project='PRJ-2601 Water Treatment Plant Expansion – Phase 2 (fake)',
   rfq='Civil Works · PRJ-2601-CIV', vendor='BuildRight Contracting (fake), Egypt', offer='BRC-T-26-217 dated 2026-12-14 (OFFER-05)',
   spec='SPEC-C-110 Reinforced concrete works (fake)', by=BY, result='AC',
   docs=[('Method statement for concrete works', 'Yes', 'Reviewed – comments'), ('Concrete mix design C30/37', 'Yes', 'Reviewed – no comments'),
         ('Quality plan', 'No', 'To be submitted after PO')],
   matrix=[('Concrete C30/37, max w/c 0.45', 'C30/37, w/c 0.42', 'C', '—'), ('Rebar B500B', 'B500B', 'C', '—'),
           ('Cement type to suit soil report', 'Sulphate-resisting cement for soil contact', 'C', 'Good: the soil report shows sulphates.'),
           ('Curing 7 days minimum', '7 days wet curing', 'C', '—'),
           ('Excavation and backfill included', 'Excluded (by others)', 'D', 'Scope gap: Procurement to cover in another package.'),
           ('Dewatering included', 'Excluded above -2.0 m', 'Q', 'Check groundwater level in soil report.')],
   notes=['Excavation, backfill and dewatering excluded: scope gap to be covered by Procurement / PM.'],
   summary='Technically acceptable for the concrete works; scope gap on excavation and dewatering noted for PM.',
   howto='As Technical on PRJ-2601 → Civil Works: <b>Accept</b> with comment "Excavation and dewatering excluded: scope gap", attach this file. PM can then <b>Return</b> it if the gap is not covered.')),
]

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for fname, t in T:
        tbe(fname, t)
        print('wrote', fname)
