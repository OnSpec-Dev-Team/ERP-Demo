# ERP Demo

A simulation of Onspec's EPC workflow, from tender to payment. Domain experts use it to check that the flow is correct.

- **Fake data only.** Nothing here is real company data, and this is not the real implementation.
- **Built one stage at a time.** Each stage is designed and approved before it is built.
- **Files as database.** All data is stored in JSON files under `data/`, following a fixed design (see [docs/data-model.md](docs/data-model.md)).

## Documents

| Document | What it covers |
|---|---|
| [docs/foundations.md](docs/foundations.md) | Purpose, technology, departments, users, and the rules every stage follows |
| [docs/stage-01-tender.md](docs/stage-01-tender.md) | Stage 1: Tender. Steps, statuses, and the three axes for each step |
| [docs/data-model.md](docs/data-model.md) | Folder layout and JSON file structure |

## Stage progress

| # | Stage | Design | Build |
|---|---|---|---|
| 1 | Tender (received → extract → estimate → submit → decision) | Draft, waiting for sign-off | Not started |
| 2 | Award | Not started | Not started |
| … | Package, PR, RFQ, Technical loop, CBE, PO, Handover, Shipping, Payment | Not started | Not started |
