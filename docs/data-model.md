# Data model: files as database

All data lives under `data/`. The layout is fixed: every file has a known place and a known shape. Only the server (`server/store.js`) writes these files.

- JSON files are written **atomically**: to a temp file, then renamed.
- `history.jsonl` is **append-only**: one event per line, never edited.
- Writes to one tender are **serialised** (one at a time).
- `npm run seed` rebuilds `data/` with fake sample data.

## Folder layout

```
data/
├── counters.json                  running numbers, e.g. {"TND": {"2026": 9}}
├── master/                        shared lists, referenced by ID or code
│   ├── users.json                 one user per department (BD, PROC, PM, PC)
│   ├── companies.json             clients, consultants, vendors (one list, each with roles)
│   ├── lists.json                 disciplines, units, currencies, departments
│   ├── reasons.json               hold and close reasons
│   └── settings.json              min quotes per line, reminder days, default currency
└── tenders/
    └── TND-2026-0001/             one folder per tender
        ├── tender.json            header: parties, dates, scope, step, status, hold/close/award
        ├── boq/rev-N.json         one file per BOQ revision
        ├── quotes.json            vendor indicative quotes (all revisions)
        ├── estimate/rev-N.json    one estimate per BOQ revision
        ├── documents/index.json   list of files with their type
        ├── documents/files/       the uploaded files
        ├── history.jsonl          append-only event log
        └── handoff/award.json     written when awarded: what the Award stage receives
└── projects/
    └── PRJ-2601/                  one folder per project (Stage 2 onwards)
        ├── project.json           header: contract, items with estimated cost, design, status, step
        ├── baseline/award.json    frozen copy of the tender's handoff file
        ├── packages.json          Stage 3: item → package assignment and the released package set
        └── history.jsonl          append-only event log
```

**Naming rules:**
- IDs use a prefix: `TND-`, `PRJ-`, `CMP-`, `QT-`, `DOC-`, and `L-` for BOQ lines.
- Keys are `snake_case`.
- Dates are `YYYY-MM-DD`; timestamps are ISO in UTC.
- Money is a number, always stored next to its currency.

---

## Master files

| File | Shape |
|---|---|
| `users.json` | `[{ id, name, department }]` |
| `companies.json` | `[{ id, name, roles: ["client" \| "consultant" \| "vendor"], country, disciplines? }]` |
| `lists.json` | `{ disciplines: [{code,label}], units: [...], currencies: [...], departments: [...] }` |
| `reasons.json` | `{ hold: [{code,label}], close: [{code,label}] }` |
| `settings.json` | `{ min_quotes_per_line: 3, deadline_reminder_days: [7,2], default_currency: "USD" }` |

---

## `tender.json`
```json
{
  "schema": 1,
  "id": "TND-2026-0001",
  "name": "Water Treatment Plant Expansion (fake)",
  "client_id": "CMP-0001",
  "client_ref": "NWA/T/2026/045",
  "consultant_id": "CMP-0011",
  "bd_owner_id": "BD",
  "currency": "USD",
  "scope": { "description": "…", "disciplines": ["piping", "civil"] },
  "dates": {
    "received": "2026-10-30", "submission_deadline": "2026-11-27",
    "site_visit": null, "clarification_deadline": null,
    "expected_start": "2027-02-07", "duration_months": 14, "submitted": "2026-11-25"
  },
  "step": "received | extract | estimation | submission | handed_over",
  "status": "tendering | submitted | on_hold | closed | awarded",
  "hold":  { "reason_code": "", "note": "", "since": "", "previous_step": "", "previous_status": "" },
  "close": { "reason_code": "", "note": "", "date": "", "step": "", "previous_status": "" },
  "submission": { "date": "", "proof_doc_id": "", "boq_rev": 1, "tender_price": 0, "currency": "", "by": "" },
  "award": { "loa_doc_id": "", "value": 0, "currency": "", "date": "", "boq_rev": 1, "note": "" },
  "boq_current_rev": 1,
  "next_line_seq": 8,
  "linked_tender_id": null,
  "created_at": "…", "created_by": "BD", "updated_at": "…"
}
```
- `hold`, `close`, `submission` and `award` are `null` until they apply.
- **Overdue and reminders are not stored.** They are calculated whenever the tender is read, so they are always current.

## `boq/rev-N.json`
```json
{
  "schema": 1, "rev": 1, "cause": "initial | addendum | correction | rework", "note": "…",
  "addendum_doc_id": "DOC-0011", "locked": true, "locked_at": "…",
  "created_at": "…", "created_by": "BD",
  "lines": [
    { "line_id": "L-0001", "item_no": "1.1", "description": "GRP pipe DN300", "discipline": "piping", "unit": "m", "qty": 1020, "change": "changed" }
  ],
  "removed_line_ids": []
}
```
- `line_id` stays the same across revisions, so revisions can be compared line by line.
- `change` (`new | changed | unchanged`) is set when the revision is locked at hand-over.

## `quotes.json`
```json
[{ "id": "QT-0001", "vendor_id": "CMP-0101", "date": "2026-11-05", "currency": "AED", "ref": "Q-0101-1",
   "doc_id": "DOC-0004", "boq_rev": 0, "lines": [{ "line_id": "L-0001", "unit_price": 410 }],
   "added_by": "PROC", "added_at": "…" }]
```
A quote may price only some of the lines. Quotes are kept across revisions: a quote stays valid for the line IDs it priced.

## `estimate/rev-N.json`
```json
{
  "schema": 1, "boq_rev": 1, "currency": "USD",
  "status": "in_progress | returned_to_bd | complete | superseded",
  "items_status": "in_progress | complete",
  "design": { "status": "in_progress | complete", "lines": [{ "id": "D-001", "discipline": "piping", "description": "…", "amount": 38000 }] },
  "fx": [{ "from": "AED", "to": "USD", "rate": 0.2723, "date": "2026-11-12" }],
  "markups": { "overhead_pct": 8, "contingency_pct": 5, "margin_pct": 12 },
  "lines": [{ "line_id": "L-0001", "selected_quote_id": "QT-0002", "selection_reason": "…",
              "quotes_count": 3, "unit_cost": 101.2, "total_cost": 103224, "reason_needed": null, "fx_missing": [] }],
  "totals": { "items_cost": 0, "design_cost": 0, "cost": 0, "overhead": 0, "contingency": 0, "margin": 0, "tender_price": 0, "lines_missing": 0 },
  "returned": { "by": "PROC", "at": "…", "comment": "…" }
}
```
- `design` is `null` when engineering design is not in scope (`tender.scope.design_in_scope`). Cost = items cost + design cost.
- `status` becomes `complete` only when `items_status` and `design.status` (if any) are both `complete`.
- Overhead and contingency are % of cost. Margin is % of (cost + overhead + contingency).
- `selection_reason` is required when the selected quote is not the lowest (after currency conversion), or when the line has fewer than `min_quotes_per_line` quotes.

## `documents/index.json`
`[{ id, type, name, file, size, uploaded_by, uploaded_at }]`

Types: `tender_invitation, tender_document, boq_excel, addendum, deadline_extension, vendor_quote, submission_proof, loa, other`.

## `history.jsonl`
One event per line: `{ at, by, action, …details }`.

Actions: `tender_created, design_saved, design_completed, items_estimate_completed, project_opened, deadline_changed, document_uploaded, step_changed, info_updated, boq_imported, boq_saved, boq_copied, boq_rev_created, handed_over_to_estimation, quote_added, quote_deleted, fx_set, markups_set, quote_selected, estimate_completed, returned_to_bd, status_changed, retendered_as`.

Events that notify another department include `"notify": ["PROC"]` or `["BD"]`.

## `handoff/award.json`: the contract with the next stage
Written once, when the tender is awarded. It is a **snapshot**: later stages read it and never change tender files.

```json
{
  "schema": 1, "from_stage": "tender", "to_stage": "award", "status": "waiting", "consumed_by": null,
  "tender_id": "TND-2026-0001",
  "tender":   { "name", "client_id", "client_ref", "consultant_id", "bd_owner_id", "currency", "scope", "dates" },
  "award":    { "loa_doc_id", "value", "currency", "date", "boq_rev", "note" },
  "submitted":{ "date", "proof_doc_id", "boq_rev", "tender_price", "currency" },
  "boq":      { "rev", "lines": [ … ] },
  "estimate": { "boq_rev", "fx", "markups", "totals", "lines": [ … ] },
  "vendor_quotes": [ only the quotes selected in the awarded estimate ],
  "documents":     [ every tender document, with its path under data/ ]
}
```
When PM opens the project, the handoff gets `status: "consumed"`, `consumed_by: "PRJ-…"` and `consumed_at`.

---

## `projects/<PRJ>/project.json` (Stage 2)
```json
{
  "schema": 1, "id": "PRJ-2601", "tender_id": "TND-2026-0001",
  "name": "…", "client_id": "CMP-0001", "client_ref": "…", "consultant_id": "CMP-0011", "currency": "USD", "scope": { … },
  "contract": { "value": 609106, "currency": "USD", "award_date": "…", "loa_doc_id": "DOC-0013", "boq_rev": 1, "note": "" },
  "items": [{ "line_id": "L-0001", "item_no": "1.1", "description": "…", "discipline": "piping", "unit": "m", "qty": 1020, "est_unit_cost": 101.2, "est_total_cost": 103224 }],
  "design": { "lines": [ … ], "total": 75000 },
  "estimate_totals": { … },
  "budget": null,
  "stage": "award | package", "step": "procurement_ack | packaging | ready_for_rfq",
  "status": "active | on_hold | closed | completed",
  "hold": null, "close": null,
  "procurement_ack": { "at": "…", "by": "PROC" },
  "created_at": "…", "created_by": "PM", "updated_at": "…"
}
```
- Project number `PRJ-YYNN`: 2-digit year + running number per year (counter `PRJ` in `counters.json`).
- `budget` stays `null` until it is decided with Project Control.

Project history actions: `project_opened, procurement_acknowledged, packages_saved, packages_released, packages_reopened, status_changed`.

---

## `projects/<PRJ>/packages.json` (Stage 3)
Created when Procurement acknowledges the project.
```json
{
  "schema": 1, "project_id": "PRJ-2601", "release_no": 2,
  "assign": { "L-0001": "GRP", "L-0002": "GRP", "L-0003": "VLV" },
  "released": [
    { "code": "GRP", "name": "GRP / FRP Piping", "rev": 1, "items": ["L-0001", "L-0002"], "est_cost": 185073, "released_at": "…", "cancelled": false }
  ],
  "released_at": "…",
  "reopen": null
}
```
- `assign` is the working state PM edits: one package code per item line (codes from `master/lists.json` → `package_categories`). An item missing from `assign` has no package.
- `released` is the locked set Stage 4 reads. Package ID = `<PRJ>-<code>`, e.g. `PRJ-2601-GRP`.
- On each release: unchanged package keeps `rev`, changed package gets `rev + 1`, new package `rev 0`, emptied package stays with `cancelled: true`.
- `reopen` holds the reason while PM is editing again after a release.
