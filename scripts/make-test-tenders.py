"""Builds the sample tender documents in test-data/tenders/ (fake data, PDF).
Needs Python 3 with reportlab:  python scripts/make-test-tenders.py"""
import os
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

OUT = os.path.join(os.path.dirname(__file__), '..', 'test-data', 'tenders')
ss = getSampleStyleSheet()
H, B, S = ss['Title'], ss['BodyText'], ss['Heading3']

def box(rows):
    t = Table([[Paragraph('<b>%s</b>' % k, B), Paragraph(v, B)] for k, v in rows], colWidths=[150, 330])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
                           ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#eef3f7')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return t

def boq_table(lines):
    rows = [['Item No', 'Description', 'Discipline', 'Unit', 'Quantity']] + [list(map(str, l)) for l in lines]
    t = Table(rows, colWidths=[50, 230, 80, 50, 60])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
                           ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#eef3f7')), ('FONTSIZE', (0, 0), (-1, -1), 8)]))
    return t

FOOT = ('Simulation document: all names, references and figures are fake and used only to test the ERP demo.')

def itt(fname, t):
    doc = SimpleDocTemplate(os.path.join(OUT, fname), pagesize=A4, title=t['name'])
    s = [Paragraph('Invitation to Tender', H), Paragraph(t['client'] + ' &nbsp;·&nbsp; Ref. ' + t['ref'], ss['Heading2']),
         Paragraph('You are invited to submit a priced offer for the works below. ' + t['intro'], B), Spacer(1, 10),
         Paragraph('1. Registration data (BD: Register tender)', S),
         box([('Tender name', t['name']), ('Client', t['client']), ("Client's tender reference", t['ref']),
              ('Submission deadline', t['deadline']), ('Tender currency', t['currency']),
              ('Tender documents', 'This file (attach it when registering)')]),
         Spacer(1, 10), Paragraph('2. Extraction data (BD: Edit information)', S),
         box([('Consultant', t['consultant']), ('Scope description', t['scope']),
              ('Disciplines', ', '.join(t['disciplines'])), ('Design in scope', t['design'])]),
         Spacer(1, 10), Paragraph('3. Bill of quantities (BD: BOQ tab)', S), Paragraph(t['boq'], B)]
    if t.get('lines'):
        s += [Spacer(1, 6), boq_table(t['lines'])]
    s += [Spacer(1, 10), Paragraph('4. Instructions to bidders', S)]
    s += [Paragraph('• ' + x, B) for x in [
        'Offers shall be submitted before 12:00 on the submission deadline, by e-mail to the tender committee (fake).',
        'Prices shall be in the tender currency stated above, valid for 90 days.',
        'Clarifications may be requested up to 7 days before the deadline. Any change will be issued as a numbered addendum.']]
    s += [Spacer(1, 20), Paragraph('<i>' + FOOT + '</i>', ss['Italic'])]
    doc.build(s)

T = [
 ('TENDER-01-Pump-Station-ITT.pdf', dict(
   name='Booster Pump Station BPS-7 (fake)', client='Nile Water Authority (fake)', ref='NWA/T/2027/004',
   deadline='2027-01-20', currency='USD', consultant='Delta Engineering Consultants (fake)',
   scope='Supply, installation and commissioning of a booster pump station: 3 pumps, surge vessel, MCC, 850 m GRP delivery main and pump house civil works.',
   disciplines=['Piping', 'Mechanical', 'Electrical', 'Instrumentation', 'Civil'], design='No (design by the consultant)',
   intro='Straight path test: register, extract, import the BOQ, hand over, price, submit, award.',
   boq='Import <b>test-data/boq/BOQ-01-Pump-Station-Rev0.xlsx</b> (15 lines). Addendum No. 1 (TENDER-01A) later replaces it with BOQ-02.')),
 ('TENDER-01A-Pump-Station-Addendum-1.pdf', None),
 ('TENDER-02-Transmission-Pipeline-ITT.pdf', dict(
   name='Desalination Transmission Pipeline Lot 2 (fake)', client='Gulf Desalination Co. (fake)', ref='GDC-PL-2027-11',
   deadline='2027-02-10', currency='AED', consultant='Horizon Design Partners (fake)',
   scope='Design and build of 6 km HDPE transmission pipeline DN200–DN600 with valve chambers, road crossings, cathodic protection, testing and disinfection.',
   disciplines=['Piping', 'Civil', 'Electrical'], design='Yes (detailed design by the contractor)',
   intro='Large BOQ test, prices in a foreign currency (AED needs an exchange rate).',
   boq='Import <b>test-data/boq/BOQ-03-Transmission-Pipeline-large.xlsx</b> (35 lines).')),
 ('TENDER-03-Storage-Tanks-ITT.pdf', dict(
   name='Ground Storage Tanks GST-5 and Dosing (fake)', client='Red Sea Petrochem (fake)', ref='RSP/ITB/27/031',
   deadline='2027-01-31', currency='EUR', consultant='Pyramid Technical Office (fake)',
   scope='Two 5,000 m3 glass-fused steel tanks with foundations, interconnecting piping, hypochlorite dosing skid, instruments and SCADA integration.',
   disciplines=['Mechanical', 'Piping', 'Instrumentation', 'Electrical', 'Civil'], design='No',
   intro='Test for a BOQ written with unit and discipline names, and a hold / resume during cost estimation.',
   boq='Import <b>test-data/boq/BOQ-04-Storage-Tanks-labels.xlsx</b> (15 lines).')),
 ('TENDER-04-Lift-Station-manual-BOQ-ITT.pdf', dict(
   name='Sewage Lift Station LS-3 Rehabilitation (fake)', client='Nile Water Authority (fake)', ref='NWA/T/2027/009',
   deadline='2027-01-25', currency='EGP', consultant='Delta Engineering Consultants (fake)',
   scope='Rehabilitation of an existing sewage lift station: replace 2 submersible pumps, valves and the control panel; repair the wet well.',
   disciplines=['Mechanical', 'Piping', 'Electrical', 'Civil'], design='No',
   intro='Manual BOQ test: there is no Excel file, type the lines below with "+ Add line".',
   boq='No Excel file. Enter these 6 lines by hand:',
   lines=[('1.1', 'Submersible sewage pump 120 m3/h at 18 m', 'mechanical', 'nos', 2),
          ('1.2', 'Pump guide rail system and lifting chain', 'mechanical', 'set', 2),
          ('2.1', 'Ductile iron pipe DN200 inside wet well', 'piping', 'm', 36),
          ('2.2', 'Knife gate valve DN200 PN10', 'piping', 'nos', 4),
          ('3.1', 'Pump control panel with level relays', 'electrical', 'lot', 1),
          ('4.1', 'Wet well concrete repair and epoxy coating', 'civil', 'm2', 140)])),
 ('TENDER-05-Fire-Water-short-deadline-ITT.pdf', dict(
   name='Fire Water Network Phase 3 (fake)', client='Gulf Desalination Co. (fake)', ref='GDC-FW-2026-88',
   deadline='2026-12-17', currency='USD', consultant='Horizon Design Partners (fake)',
   scope='UPVC fire water network with pumps, control panel and wet well.',
   disciplines=['Piping', 'Mechanical', 'Electrical', 'Civil'], design='No',
   intro='Short deadline and BOQ mistakes test: the list shows the deadline reminder; Change deadline to 2027-01-15 (reason: client extension). Then close it as No-go, or fix the BOQ.',
   boq='Import <b>test-data/boq/BOQ-05-With-errors.xlsx</b>: 4 import warnings and hand over refused until 6 items are fixed.')),
]

def addendum(fname):
    doc = SimpleDocTemplate(os.path.join(OUT, fname), pagesize=A4, title='Addendum No. 1')
    s = [Paragraph('Addendum No. 1', H), Paragraph('Nile Water Authority (fake) &nbsp;·&nbsp; Ref. NWA/T/2027/004', ss['Heading2']),
         Paragraph('Tender: Booster Pump Station BPS-7 (fake). This addendum forms part of the tender documents.', B), Spacer(1, 10),
         box([('Use in the app', 'BD: New BOQ revision → cause <b>Client addendum</b> → attach this file → import <b>BOQ-02-Pump-Station-Rev1-addendum.xlsx</b>'),
              ('Item 1.1', 'GRP pipe DN400 quantity changed from 850 m to 920 m'),
              ('Item 3.1', 'Pump duty changed to 280 m3/h at 65 m'),
              ('Item 3.3', 'Overhead crane deleted from the scope'),
              ('Item 5.3', 'New: ultrasonic level transmitter for the wet well, 2 nos'),
              ('Submission deadline', 'Unchanged: 2027-01-20')]),
         Spacer(1, 20), Paragraph('<i>' + FOOT + '</i>', ss['Italic'])]
    doc.build(s)

os.makedirs(OUT, exist_ok=True)
for f, t in T:
    addendum(f) if t is None else itt(f, t)
    print('wrote', f)
