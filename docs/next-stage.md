# Moving to the next workflow cycle: Stage 2 (Award)

The Tender stage is built and ends with a clean handoff. This page lists what is already in place for the next stage, and the questions to settle before building it. It uses the same step-by-step method as the tender stage.

## Already in place
- **The handoff file.** Every awarded tender writes `tenders/<id>/handoff/award.json` (see [data-model.md](data-model.md#handoffawardjson-the-contract-with-the-next-stage)). It holds the client, consultant, scope, award value and date, LOA, the final awarded BOQ revision, the estimate and the vendor quotes behind it, and all documents.
- **The inbox.** `GET /api/handoffs/award` and the "Ready for Award" screen list the awarded tenders waiting for Stage 2.
- **The stage registry.** `server/workflow/stages.js` lists all 11 stages. Award is marked `next`. When it is built it becomes `live`.
- **Departments and users.** PM and Project Control users already exist. They can view tenders but have no actions in Stage 1; their work starts in Award.

## How a new stage is added (the pattern)
1. Write `docs/stage-02-award.md`: the three axes for each step, plus statuses and transitions.
2. Add the stage's records in their own folder (for example `data/projects/<PRJ-id>/…`), created from the handoff file. Never edit tender files.
3. Write `server/workflow/award.js` with the same structure as `tender.js`. Every action checks department, step/status and constraints, then writes files and appends to `history.jsonl`.
4. Add rule tests in `test/award.test.js`, one test per rule.
5. Add the screens, add sample data to `scripts/seed.js`, and set the stage to `live` in `stages.js`.
6. When the stage picks up a handoff, set `status: "consumed"` and `consumed_by` in `award.json`.

## Questions to settle for Stage 2 (Award), asked one by one
From the procurement flow: *"The project is won and moves to execution. A Project Manager and a Procurement Manager are assigned to this project."*

1. **Project number.** Does the award create a project number (like `2403` in the PO example), linked back to the tender? What is its format?
2. **Who sets up the project?** PM, management, or BD at award time?
3. **Assignments.** One PM and one Procurement Manager per project, or shared across projects? Who assigns them?
4. **Kick-off data.** What is mandatory before execution starts: contract signed, advance payment, performance bond, project schedule?
5. **Budget baseline.** Is the awarded estimate the Project Control budget, and does the award value replace the tender price?
6. **Next step.** Award → Package (PM + Technical). What exactly does Package need from Award?
7. **Open points carried over from Stage 1:** negotiation after submission (new BOQ revision?), and reusing tender-stage vendor quotes in procurement.
