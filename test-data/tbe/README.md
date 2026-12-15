# Sample Technical Bid Evaluations (fake data, PDF)

The file Technical attaches when it accepts or rejects a CBE revision (RFQ & evaluation → **Accept TBE / Reject TBE**). Usual TBE sheet: header (project, package, bidder, offer, specification), documents reviewed, compliance matrix (requirement vs vendor offer vs compliance), deviations and clarifications, overall result, prepared / checked / approved. Each matches an offer in `test-data/offers/`; the last box says what to do in the demo. Rebuild with `python scripts/make-test-tbe.py` (needs reportlab).

| File | Matches offer | Result | In the demo |
|---|---|---|---|
| TBE-01-Pumps-PRJ-2602-AquaPump.pdf | OFFER-01 | Acceptable with comments | Accept, comment "spare parts list before PO" |
| TBE-02-Valves-PRJ-2602-EuroValve-REJECTED.pdf | OFFER-02 | **Not acceptable** (coating 250 µm, no drinking water approval) | Reject → Procurement on Rev 1 |
| TBE-03-ControlPanel-PRJ-2602-VoltPower.pdf | OFFER-03 | Technically acceptable | Accept |
| TBE-04-LVCable-PRJ-2601-CairoCables.pdf | OFFER-04 | Technically acceptable | Accept |
| TBE-05-Civil-PRJ-2601-BuildRight.pdf | OFFER-05 | Acceptable with comments (excavation / dewatering excluded) | Accept; PM can Return for the scope gap |
