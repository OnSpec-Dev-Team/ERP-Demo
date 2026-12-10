# Moving to the next workflow cycle: Stage 3 (Package)

Stages 1 (Tender) and 2 (Award) are built. A project that Procurement has acknowledged is **ready for Package**.

## Already in place
- **The project record.** `projects/<PRJ>/project.json` holds client, consultant, scope, contract value, the awarded item list with estimated unit and total costs (`items`), and the design estimate (`design`). Its frozen baseline is in `projects/<PRJ>/baseline/award.json`.
- **Ready projects.** Projects with `step: "ready_for_package"` and `status: "active"`. The Projects screen lists them.
- **Stage registry.** In `server/workflow/stages.js`, Package is marked `next`.
- **Reference.** [reference-flow-v2.md](reference-flow-v2.md), step 7 and its open questions.

## How a new stage is added (the pattern)
1. Agree the steps one by one (needs from previous → constraints → next). Write `docs/stage-03-package.md`.
2. Keep the stage's records under the project, for example `projects/<PRJ>/packages/<PKG>/…`. Never edit earlier stages' files.
3. Write `server/workflow/package.js` with the same shape as `tender.js` and `project.js`.
4. Add one test per rule in `test/package.test.js`.
5. Add the screens and sample data, then set the stage to `live`.

## Questions to settle for Package (to be asked one by one)
From the flow: *"PM reviews documents and drawings with the Technical team and cuts the item list into packages. A package is named after the material or equipment (e.g. FRP Piping, Chemical Dosing), not after a department. Where the contractor supplies materials, procurement may only issue a civil scope."*

1. Who creates a package: PM, Technical, or PM with Technical approving?
2. Is a package built by picking awarded items, by uploading an Excel item list, or both?
3. Must every awarded item end up in exactly one package? Can an item be split across packages?
4. Package naming and code (the PO number uses the package name).
5. Package revisions: Rev 0 at creation; what creates Rev 1, and who approves it?
6. The "civil scope only" case: is that a package type (supply vs execute → PO vs Contract later)?
7. What hands over to the PR step?
