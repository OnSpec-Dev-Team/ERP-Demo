# Sample tender documents (fake data, PDF)

Each Invitation to Tender holds every field the app asks for: **Register tender** (name, client, client's reference, deadline, currency, attach the PDF itself) and **Edit information** (consultant, scope, disciplines, design in scope). It also names which BOQ to use from `test-data/boq/`. Rebuild with `python scripts/make-test-tenders.py` (needs reportlab).

| File | Client · currency · deadline | Tests |
|---|---|---|
| TENDER-01-Pump-Station-ITT.pdf | Nile Water Authority · USD · 2027-01-20 | Straight path with BOQ-01 |
| TENDER-01A-Pump-Station-Addendum-1.pdf | (addendum to 01) | **New BOQ revision** → Client addendum: attach this, import BOQ-02 |
| TENDER-02-Transmission-Pipeline-ITT.pdf | Gulf Desalination · AED · 2027-02-10 | Large BOQ-03, design in scope = Yes, AED exchange rate |
| TENDER-03-Storage-Tanks-ITT.pdf | Red Sea Petrochem · EUR · 2027-01-31 | BOQ-04 written with names; hold / resume |
| TENDER-04-Lift-Station-manual-BOQ-ITT.pdf | Nile Water Authority · EGP · 2027-01-25 | No Excel: type the 6 lines with **+ Add line** |
| TENDER-05-Fire-Water-short-deadline-ITT.pdf | Gulf Desalination · USD · 2026-12-17 | Deadline reminder, Change deadline, BOQ-05 errors, close as No-go |
