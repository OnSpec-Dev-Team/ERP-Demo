# Stage 2: Award

Turns an awarded tender into a **project**. Procurement is **not** involved here: it sees the project only once PM releases the packages (Stage 3).

```
Awarded tender ──► Open project ──► Packaging (Stage 3, PM)
 (handoff file)       (PM)                 (PROC)
```

Each department is treated as **one person**. There are no individual assignments, such as a named PM or Procurement Manager.

---

## Project number
- **Format:** `PRJ-YYNN`. `YY` is the 2-digit year and `NN` is a running number that restarts each year. Example: `PRJ-2603` is the third project of 2026, matching the "2403" in the PO number example.
- After 99 projects in a year the number grows to three digits (`PRJ-26100`).
- The project keeps a link to its tender (`tender_id`), and the tender's handoff keeps a link to the project.

## Statuses (project level, used by all later stages)

| Status | Meaning | Final? |
|---|---|---|
| `active` | **Default.** The project is being executed | No |
| `on_hold` | Paused. Reason from list + note | No |
| `closed` | Stopped, e.g. contract cancelled. Reason from list + note | **Yes** |
| `completed` | End of the cycle. Added when the last stage is built | Yes |

**Only PM changes the project status.**

| From | To | Required |
|---|---|---|
| `active` | `on_hold` | Hold reason (from list) + note |
| `on_hold` | `active` | Resume note. The project returns to the stage and step it was at |
| `active` / `on_hold` | `closed` | Close reason (from list) + note. Final |

---

## Step 1: Open project
**Who:** Project Management.

| Axis | Definition |
|---|---|
| **Needs from previous** | An awarded tender: `tenders/<id>/handoff/award.json` with status `waiting`. It contains the final awarded data, whichever BOQ revision that is. Negotiation is already done inside the Tender stage. |
| **Constraints** | **One click: "We have an awarded project".** PM adds nothing; everything comes from the handoff (client, consultant, scope, award value and date, LOA, final BOQ, estimate sheet with group, vendor and price per item, documents).<br>A tender can be opened as a project **only once**.<br>The handoff is copied into the project as its frozen **baseline**. The tender's files are never changed by this stage, except the handoff status. |
| **Next step** | The project number is created, status `active`, step **Packaging** (Stage 3, PM). See [stage-03-package.md](stage-03-package.md). |

## Procurement acknowledgement: moved to Stage 3
It was first designed here (right after opening). Decided later (access rules): Procurement sees a project only after PM releases all packages, so it acknowledges the **released packages** instead. See [stage-03-package.md](stage-03-package.md).

---

## Budget
**Decided later.** The baseline holds the awarded estimate and the award value. How Project Control turns them into a budget (over / under budget) is decided when its stage is built.

## Reason lists (starting set)
- **Project hold:** Client suspended works · Waiting for contract signature · Client payment delay · Waiting for site access · Other
- **Project close:** Contract cancelled by client · Contract terminated · Other

## What the next stage (Package) receives
The project record (`projects/<PRJ>/project.json`) and its baseline (`projects/<PRJ>/baseline/award.json`), with the awarded BOQ lines that will be split into packages.
