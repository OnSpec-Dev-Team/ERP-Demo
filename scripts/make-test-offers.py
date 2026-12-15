"""Builds the sample vendor offers in test-data/offers/ (fake data, PDF).
Layout follows a usual industrial quotation: letterhead, reference block, price schedule,
commercial terms (Incoterms 2020, delivery, payment, guarantees, validity), technical compliance
and deviations, exclusions, signature. Each offer ends with the values to enter in the demo.
Needs Python 3 with reportlab:  python scripts/make-test-offers.py"""
import os
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

OUT = os.path.join(os.path.dirname(__file__), '..', 'test-data', 'offers')
ss = getSampleStyleSheet()
H, B, S, SM = ss['Title'], ss['BodyText'], ss['Heading3'], ss['BodyText'].clone('sm', fontSize=8, leading=10)
GRID = [('GRID', (0, 0), (-1, -1), 0.5, colors.grey), ('VALIGN', (0, 0), (-1, -1), 'TOP')]
TINT = colors.HexColor('#eef3f7')
FOOT = 'Simulation document: all company names, references and figures are fake and used only to test the ERP demo.'


def box(rows, w=(150, 330)):
    t = Table([[Paragraph('<b>%s</b>' % k, B), Paragraph(v, B)] for k, v in rows], colWidths=list(w))
    t.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (0, -1), TINT)]))
    return t


def money(x):
    return '{:,.2f}'.format(x)


def offer(fname, o):
    doc = SimpleDocTemplate(os.path.join(OUT, fname), pagesize=A4, title=o['ref'], topMargin=36, bottomMargin=36)
    head = Table([[Paragraph('<font size=15><b>%s</b></font><br/>%s' % (o['vendor'], o['address']), B),
                   Paragraph('<para align=right><font size=13><b>QUOTATION</b></font><br/>Technical &amp; commercial offer</para>', B)]],
                 colWidths=[330, 150])
    head.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, 0), 1.2, colors.HexColor('#1f4e79')), ('VALIGN', (0, 0), (-1, -1), 'BOTTOM')]))
    s = [head, Spacer(1, 8),
         box([('Quotation No.', o['ref']), ('Date', o['date']), ('Revision', '0 (first issue)'),
              ('To', 'Procurement Department, EPC Contractor (demo)'),
              ('Your RFQ', o['rfq'] + ' &nbsp;·&nbsp; ' + o['package']),
              ('Project', o['project'])]),
         Spacer(1, 8),
         Paragraph('Dear Sirs, with reference to your enquiry above, we are pleased to submit our offer for the supply below, '
                   'in accordance with your specification and subject to the deviations and exclusions listed in this quotation.', B),
         Spacer(1, 6), Paragraph('1. Price schedule (%s)' % o['currency'], S)]
    rows = [['Your item', 'Description', 'Qty', 'Unit', 'Unit price', 'Total']]
    total = 0
    for it in o['items']:
        tot = it[2] * it[4]
        total += tot
        rows.append([it[0], Paragraph(it[1], SM), '{:,}'.format(it[2]), it[3], money(it[4]), money(tot)])
    rows.append(['', Paragraph('<b>Total %s, %s %s</b>' % (o['currency'], o['incoterm'], o['place']), SM), '', '', '', money(total)])
    t = Table(rows, colWidths=[50, 210, 45, 35, 70, 70])
    t.setStyle(TableStyle(GRID + [('BACKGROUND', (0, 0), (-1, 0), TINT), ('FONTSIZE', (0, 0), (-1, -1), 8),
                                  ('ALIGN', (2, 0), (-1, -1), 'RIGHT'), ('FONTNAME', (-1, -1), (-1, -1), 'Helvetica-Bold')]))
    s += [t, Spacer(1, 4), Paragraph('Prices are firm and fixed, exclusive of VAT and of import duties at destination.', SM),
          Spacer(1, 8), Paragraph('2. Commercial terms', S),
          box([('Currency', o['currency']),
               ('Delivery terms', o['incoterm'] + ' ' + o['place'] + ' (Incoterms&reg; 2020)'),
               ('Delivery time', o['delivery']),
               ('Payment terms', o['payment']),
               ('Bank guarantees', o['guarantee']),
               ('Country of origin', o['origin']),
               ('Warranty', o.get('warranty', '12 months from commissioning or 18 months from delivery, whichever comes first')),
               ('Offer validity', 'Prices valid until <b>%s</b>' % o['validity'])]),
          Spacer(1, 8), Paragraph('3. Technical compliance and deviations', S)]
    s += [Paragraph('• ' + x, B) for x in o['deviations']]
    s += [Spacer(1, 6), Paragraph('4. Exclusions', S)]
    s += [Paragraph('• ' + x, B) for x in o['exclusions']]
    s += [Spacer(1, 6), Paragraph('This offer shall be read in conjunction with the deviations and exclusions above and our general terms of sale (fake). '
                                  'Where no deviation is stated, the offer complies with your specification.', B),
          Spacer(1, 14), Paragraph('For and on behalf of <b>%s</b><br/>%s<br/>Sales Engineer &nbsp;·&nbsp; %s' % (o['vendor'], o['signer'], o['email']), B),
          Spacer(1, 14)]
    howto = [Paragraph('<b>For the tester: what to enter in the demo</b> (Projects → %s → RFQ &amp; evaluation → %s, as Procurement)' % (o['prj'], o['pkgname']), B),
             Spacer(1, 4),
             box([('Item', o['enter_item']), ('Vendor', o['vendor']), ('Offer ref', o['ref']), ('Offer date', o['date']),
                  ('Offer file', 'Upload this PDF'), ('Delivery', o['enter_delivery']), ('Payment terms', o['enter_payment']),
                  ('Incoterm', o['incoterm']), ('Origin', o['origin']), ('Valid until', o['validity'])] + o.get('enter_extra', []),
                 w=(110, 370))]
    s += [KeepTogether(howto), Spacer(1, 12), Paragraph('<i>' + FOOT + '</i>', ss['Italic'])]
    doc.build(s)


O = [
 ('OFFER-01-AquaPump-Pumps-PRJ-2602.pdf', dict(
   vendor='AquaPump Industries (fake)', address='Via dei Pompieri 14, 20100 Milano, Italy (fake) · sales@aquapump.example',
   ref='AQ-Q-26-0412', date='2026-12-10', rfq='PRJ-2602-PMP', package='Pumps', project='Booster Pump Station BPS-4 (fake)',
   prj='PRJ-2602', pkgname='Pumps', currency='EUR', incoterm='FCA', place='Milano works',
   items=[('1', 'Horizontal split-case pump 300 l/s at 65 m, ductile iron casing, duplex impeller, 315 kW IE3 motor, base frame and coupling', 3, 'nos', 50000.00)],
   delivery='16 weeks from approval of general arrangement drawings and pump data sheets',
   payment='30% advance with the order against an advance payment guarantee; 70% on delivery',
   guarantee='Advance payment guarantee for 30% of the order value, valid until delivery',
   origin='Italy', validity='2027-02-28',
   deviations=['Impeller in duplex stainless steel 1.4517 instead of 1.4460 (equivalent or better corrosion resistance).',
               'Motor efficiency IE3 as specified; IE4 available as an option (+ EUR 2,400 per pump).',
               'Witnessed performance test at our works: 1 pump only, others with certificate.'],
   exclusions=['Installation, alignment on site and commissioning (supervision quoted separately on request).',
               'Anchor bolts and grouting.', 'Variable speed drives.'],
   signer='Marco Bellini (fake)', email='m.bellini@aquapump.example',
   enter_item='1 · Horizontal split-case pump → unit price 50,000.00, currency EUR (type the EUR rate, e.g. 1.09)',
   enter_delivery='16 · weeks · from approval of drawings / documents',
   enter_payment='Common terms: "30% advance, 70% on delivery" (guarantee: Advance payment guarantee)')),
 ('OFFER-02-EuroValve-Valves-PRJ-2602.pdf', dict(
   vendor='EuroValve GmbH (fake)', address='Hafenstrasse 8, 20457 Hamburg, Germany (fake) · offers@eurovalve.example',
   ref='EV-2026-7731', date='2026-12-08', rfq='PRJ-2602-VLV', package='Valves', project='Booster Pump Station BPS-4 (fake)',
   prj='PRJ-2602', pkgname='Valves', currency='EUR', incoterm='FOB', place='Hamburg',
   items=[('2', 'Gate valve DN400 PN16, resilient seated, ductile iron GJS-500-7, epoxy coated, handwheel with position indicator', 6, 'nos', 3750.00)],
   delivery='10 weeks from PO acknowledgement',
   payment='100% by irrevocable letter of credit at sight, against shipping documents',
   guarantee='None', origin='Germany', validity='2027-01-31',
   deviations=['PN16 offered instead of PN10 (higher rating, same face-to-face dimensions).',
               'Coating thickness 250 µm minimum (specification: 300 µm). Clarification requested.'],
   exclusions=['Gearboxes and actuators.', 'Counter flanges, gaskets and bolts.'],
   signer='Anna Keller (fake)', email='a.keller@eurovalve.example',
   enter_item='2 · Gate valve DN400 → unit price 3,750.00, currency EUR',
   enter_delivery='10 · weeks · from PO acknowledgement',
   enter_payment='Common terms: "100% LC at sight against shipping documents" (guarantee: No bank guarantee)',
   enter_extra=[('Technical (TBE)', 'Good case for a rejection: the coating deviation (250 µm vs 300 µm).')])),
 ('OFFER-03-VoltPower-ControlPanel-PRJ-2602.pdf', dict(
   vendor='Volt Power Systems (fake)', address='Plot 22, Industrial Area 4, Sharjah, United Arab Emirates (fake) · tenders@voltpower.example',
   ref='VPS/Q/26/1188', date='2026-12-11', rfq='PRJ-2602-ELP', package='Electrical Panels', project='Booster Pump Station BPS-4 (fake)',
   prj='PRJ-2602', pkgname='Electrical Panels', currency='USD', incoterm='DAP', place='project site, Egypt',
   items=[('3', 'Pump control panel, form 3b, 3 x soft starters 315 kW, PLC with HMI, duty/standby logic, IP54 indoor', 1, 'nos', 30900.00)],
   delivery='14 weeks from approval of drawings (GA, single line diagram, wiring)',
   payment='30% advance; 60% on delivery to site; 10% after commissioning',
   guarantee='Advance payment guarantee (30%) and performance bond (10%), valid until end of warranty',
   origin='United Arab Emirates', validity='2027-02-15',
   deviations=['No deviation: fully compliant with specification and data sheets.'],
   exclusions=['Power and control cables outside the panel.', 'Civil works and cable trenches.'],
   signer='Rami Haddad (fake)', email='r.haddad@voltpower.example',
   enter_item='3 · Pump control panel → unit price 30,900.00, currency USD',
   enter_delivery='14 · weeks · from approval of drawings / documents',
   enter_payment='Common terms: "30% advance, 60% on delivery, 10% after commissioning" (guarantee: Advance payment guarantee + performance bond)')),
 ('OFFER-04-CairoCables-LVCable-PRJ-2601.pdf', dict(
   vendor='Cairo Cables &amp; Switchgear (fake)', address='10th of Ramadan City, Industrial Zone A3, Egypt (fake) · sales@cairocables.example',
   ref='CCS-26-QT-0954', date='2026-12-12', rfq='PRJ-2601-CBL', package='Cables', project='Water Treatment Plant Expansion – Phase 2 (fake)',
   prj='PRJ-2601', pkgname='Cables', currency='USD', incoterm='DAP', place='project site, Egypt',
   items=[('3.2', 'LV power cable 0.6/1 kV, 4 x 95 mm² Cu/XLPE/SWA/PVC, IEC 60502-1, drums of 500 m', 1600, 'm', 37.20)],
   delivery='Ex-stock: available now, dispatch within 5 working days of PO',
   payment='100% 30 days after delivery to site',
   guarantee='None', origin='Egypt', validity='2027-01-15',
   warranty='12 months from delivery',
   deviations=['Drum lengths 4 x 400 m instead of 3 x 500 m + 1 x 100 m (same total, fewer joints).'],
   exclusions=['Cable glands, lugs and terminations.', 'Unloading and drum handling on site.'],
   signer='Hany Mostafa (fake)', email='h.mostafa@cairocables.example',
   enter_item='3.2 · LV power cable 4x95 mm² → unit price 37.20, currency USD',
   enter_delivery='counts from: ex-stock (ready now). Number and unit are not needed.',
   enter_payment='Common terms: "100% 30 days after delivery" (guarantee: No bank guarantee)')),
 ('OFFER-05-BuildRight-Civil-PRJ-2601.pdf', dict(
   vendor='BuildRight Contracting (fake)', address='45 Abbas El Akkad St, Nasr City, Cairo, Egypt (fake) · tendering@buildright.example',
   ref='BRC-T-26-217', date='2026-12-14', rfq='PRJ-2601-CIV', package='Civil Works', project='Water Treatment Plant Expansion – Phase 2 (fake)',
   prj='PRJ-2601', pkgname='Civil Works', currency='USD', incoterm='DAP', place='project site, Egypt',
   items=[('4.1', 'Reinforced concrete C30/37 for pump house incl. formwork, rebar B500B, curing and testing', 320, 'm3', 224.50)],
   delivery='12 weeks from PO date (site works duration)',
   payment='Monthly progress payments on measured quantities, paid 30 days after invoice',
   guarantee='Performance bond 10% of the order value, valid until taking over',
   origin='Egypt', validity='2027-03-31',
   warranty='Defects liability period 12 months from taking over',
   deviations=['Sulphate-resisting cement for elements in contact with soil (not stated in the specification).'],
   exclusions=['Excavation and backfill (by others).', 'Waterproofing membranes.', 'Dewatering if groundwater is found above -2.0 m.'],
   signer='Omar Fathy (fake)', email='o.fathy@buildright.example',
   enter_item='4.1 · Reinforced concrete → unit price 224.50, currency USD',
   enter_delivery='12 · weeks · from PO date',
   enter_payment='Common terms: "Monthly progress payments, 30 days after invoice" (guarantee: Performance bond)')),
]

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for fname, o in O:
        offer(fname, o)
        print('wrote', fname)
