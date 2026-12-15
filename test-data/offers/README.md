# Sample vendor offers (fake data, PDF)

Quotations as a vendor would send them after Procurement's talks outside the demo. Layout follows a usual industrial quotation: reference block, price schedule, commercial terms (Incoterms 2020, delivery, payment, bank guarantees, origin, validity), technical deviations, exclusions. The last box of each file lists exactly what to enter in **RFQ & evaluation** (as Procurement), and the PDF itself is the **offer file** to upload. Rebuild with `python scripts/make-test-offers.py` (needs reportlab).

Run `npm run seed` first. PRJ-2602 must be **acknowledged** by Procurement first (Scenario C in docs/test-guide.md).

| File | Project · package | Item · price | Delivery | Payment terms (common terms) | Incoterm · origin |
|---|---|---|---|---|---|
| OFFER-01-AquaPump-Pumps-PRJ-2602.pdf | PRJ-2602 · Pumps | 3 pumps × EUR 50,000 | 16 weeks from approval of drawings | 30% advance, 70% on delivery (APG) | FCA · Italy |
| OFFER-02-EuroValve-Valves-PRJ-2602.pdf | PRJ-2602 · Valves | 6 gate valves × EUR 3,750 | 10 weeks from PO acknowledgement | 100% LC at sight | FOB · Germany |
| OFFER-03-VoltPower-ControlPanel-PRJ-2602.pdf | PRJ-2602 · Electrical Panels | 1 panel × USD 30,900 | 14 weeks from approval of drawings | 30% advance, 60% on delivery, 10% after commissioning (APG + PB) | DAP · United Arab Emirates |
| OFFER-04-CairoCables-LVCable-PRJ-2601.pdf | PRJ-2601 · Cables | 1,600 m × USD 37.20 | Ex-stock | 100% 30 days after delivery | DAP · Egypt |
| OFFER-05-BuildRight-Civil-PRJ-2601.pdf | PRJ-2601 · Civil Works | 320 m3 × USD 224.50 | 12 weeks from PO date | Monthly progress payments (PB) | DAP · Egypt |

OFFER-02 has a coating deviation (250 µm instead of 300 µm): a good case for Technical to **reject** the TBE and see Rev 1.
