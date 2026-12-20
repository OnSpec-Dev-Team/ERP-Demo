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

Then open http://localhost:3100.

**Share it on the office network:** `npm start` also prints *On your network (share this): http://<your IP>:3100*. Send that link (with `http://`). If colleagues can't open it, allow port 3100 in Windows Firewall (PowerShell as Administrator): `New-NetFirewallRule -DisplayName "ERP Demo 3100" -Direction Inbound -Protocol TCP -LocalPort 3100 -Action Allow -Profile Any`. There is no login: anyone with the link can act as any department, on your data.

- On first start the server creates `data/` with fake sample data: 12 tenders, one for every status and step, and 3 projects (packages released, awaiting acknowledgement, packaging in progress). Sample dates are relative to the day the data is created. `npm run seed` resets it.
- The app opens on a **welcome screen**: pick the department you act as (Business Development, Procurement, Technical, Project Manager, Project Control, CPO). Switch at any time from the role menu at the top right (**Acting as · switch role**); the exit icon goes back to the welcome screen. Each department acts as one person and sees only its own work (see [docs/access.md](docs/access.md)). There is no login.
- Every role lands on its **Dashboard**: what is waiting for it (most urgent first), its notifications, the latest activity it can see, and where each record stands. The **bell** opens the Notifications page (filters, mark as read, preferences). The UI follows the design canvas "OnSpec EPC ERP UI redesign".
- `npm test` runs the rule tests. Every rule in the stage spec has a test.

## Stage progress

| # | Stage | Status |
|---|---|---|
| 1 | **Tender**: received → extract information → cost estimation (Procurement, with BD only) → submission → decision | **Live** |
| 2 | **Award**: open project (PM, one click) | **Live** |
| 3 | **Package**: PM groups awarded items into packages (master list) → release all → Procurement acknowledges | **Live** |
| 4 | **RFQ & evaluation**: Procurement enters the CBE result per package (vendors handled outside the demo) → Technical (TBE) → PM final approval, with revisions | **Live**. See [docs/stage-04-rfq.md](docs/stage-04-rfq.md) |
| 5 | **PO / Contract**: PM releases one PO per project once every package is approved → Procurement completes the PO data | **Live**. See [docs/stage-05-po.md](docs/stage-05-po.md) |
| 6 | **PO approvals**: Project Control → CPO; rejections routed back to RFQ (ticked packages) or to Procurement (PO data) | **Live** |
| 7 | **Client approval**: Project Manager decides per PO: not needed (reason) or sent to the client (PO PDF + dates), then records the client's answer; rejections routed like Project Control / CPO | **Live**. See [docs/stage-07-client.md](docs/stage-07-client.md) |
| 8 | **PO issue & vendor acknowledgement**: one PO per vendor from the released PO → Procurement issues it (signed PDF) and records the vendor's answer → deviations to Technical / PM → binding; a rejection sends that vendor's packages back to RFQ | **Live**. See [docs/stage-08-issue.md](docs/stage-08-issue.md) |
| 9 | **Handover to the Project Manager**: automatic once every vendor PO is binding → the PM acknowledges in one click (note optional) → ready for shipping | **Live**. See [docs/stage-09-handover.md](docs/stage-09-handover.md) |
| 10–11 | Shipping, Payment | Planned |

## Documents

| Document | What it covers |
|---|---|
| [docs/foundations.md](docs/foundations.md) | Purpose, technology, departments, and the rules every stage follows |
| [docs/stage-01-tender.md](docs/stage-01-tender.md) | Stage 1: steps, statuses, the three axes of each step, open points |
| [docs/access.md](docs/access.md) | Who sees what: each department's menu, tenders and projects |
| [docs/stage-02-award.md](docs/stage-02-award.md) | Stage 2: open project, project statuses |
| [docs/stage-03-package.md](docs/stage-03-package.md) | Stage 3: packaging rules, release, reopen and revisions |
| [docs/reference-flow.md](docs/reference-flow.md) | Summary of the shared flow artifact (v3, award to payment), mapped to the demo's stages, with each stage's open questions |
| [docs/data-model.md](docs/data-model.md) | Folder layout and the shape of every JSON file, including the handoff contract |
| [docs/ui-design-brief.md](docs/ui-design-brief.md) | For the UI/UX designer: roles, screens, actions, statuses and design principles, without code |
| [docs/stage-05-po.md](docs/stage-05-po.md) | Stages 5–6: PO, approvals and rejection routes |
| [docs/stage-07-client.md](docs/stage-07-client.md) | Stage 7: client approval, PO PDF |
| [docs/next-stage.md](docs/next-stage.md) | Stages 5 and 7: user input and decisions |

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
