# ERP Demo

A simulation of Onspec's EPC workflow, from tender to payment, built so domain experts can check the flow and comment on it.

- **Fake data only.** Nothing here is real company data, and this is not the real implementation.
- **One stage at a time.** Each stage is agreed step by step (needs from the previous step → constraints → next step), then built and tested.
- **Files as database.** Everything is stored as JSON under `data/`, in a fixed layout ([docs/data-model.md](docs/data-model.md)).

## Run it

Needs Node.js 20 or newer.

```bash
npm install
```

```bash
npm run seed
```

```bash
npm start
```

Then open http://0.0.0.0:3000.

- On first start the server creates `data/` with fake sample data: 12 tenders, one for every status and step, and 3 projects (packages released, awaiting acknowledgement, packaging in progress). Sample dates are relative to the day the data is created. `npm run seed` resets it.
- To see what each department can do, switch **Acting as** at the top (Business Development, Procurement, Technical, Project Management, Project Control). Each department acts as one person and sees only its own work (see [docs/access.md](docs/access.md)). There is no login.
- `npm test` runs the rule tests. Every rule in the stage spec has a test.

## Stage progress

| #    | Stage                                                                                                                                                        | Status                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 1    | **Tender**: received → extract information → cost estimation (Procurement, with BD only) → submission → decision                                             | **Live**                                                                                 |
| 2    | **Award**: open project (PM, one click)                                                                                                                      | **Live**                                                                                 |
| 3    | **Package**: PM groups awarded items into packages (master list) → release all → Procurement acknowledges                                                    | **Live**                                                                                 |
| 4    | **RFQ & evaluation**: Procurement enters the CBE result per package (vendors handled outside the demo) → Technical (TBE) → PM final approval, with revisions | **Live** (branch `claude/stage-4-rfq`). See [docs/stage-04-rfq.md](docs/stage-04-rfq.md) |
| 5–10 | PO / Contract, PO approvals, PO issue & vendor ack., Handover to PM, Shipping, Payment                                                                       | Planned                                                                                  |

## Documents

| Document                                             | What it covers                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [docs/foundations.md](docs/foundations.md)           | Purpose, technology, departments, and the rules every stage follows                                                       |
| [docs/stage-01-tender.md](docs/stage-01-tender.md)   | Stage 1: steps, statuses, the three axes of each step, open points                                                        |
| [docs/access.md](docs/access.md)                     | Who sees what: each department's menu, tenders and projects                                                               |
| [docs/stage-02-award.md](docs/stage-02-award.md)     | Stage 2: open project, project statuses                                                                                   |
| [docs/stage-03-package.md](docs/stage-03-package.md) | Stage 3: packaging rules, release, reopen and revisions                                                                   |
| [docs/reference-flow.md](docs/reference-flow.md)     | Summary of the shared flow artifact (v3, award to payment), mapped to the demo's stages, with each stage's open questions |
| [docs/data-model.md](docs/data-model.md)             | Folder layout and the shape of every JSON file, including the handoff contract                                            |
| [docs/next-stage.md](docs/next-stage.md)             | What is ready for Stage 4 (RFQ & evaluation) and the questions to settle first                                            |

## Project layout

```
server/
  store.js              file database (atomic writes, append-only history, locks)
  app.js                HTTP API (one endpoint per workflow action)
  workflow/tender.js    Stage 1 rules: every action checks department, step/status, constraints
  workflow/project.js   Stage 2–3 rules: open project, acknowledgement, project status, packaging/release/reopen
  workflow/stages.js    the 11 stages of the cycle and their handoffs
  workflow/boq-excel.js BOQ Excel template and import
public/                 browser app (plain HTML/JS, no build step)
seed/master/            master data copied into data/ by the seed
scripts/seed.js         builds the fake sample tenders by running the real actions
test/                   rule tests (node --test)
data/                   the "database" (generated by npm run seed)
docs/                   specs
```
