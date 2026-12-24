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
│   └── settings.json              reminder days, default currency
└── tenders/
    └── TND-2026-0001/             one folder per tender
        ├── tender.json            header: parties, dates, scope, step, status, hold/close/award
        ├── boq/rev-N.json         one file per BOQ revision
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
| `settings.json` | `{ deadline_reminder_days: [7,2], default_currency: "USD" }` |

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

Every save also writes `visible_to` and `action_by` (see docs/access.md). `project.json` carries the same two fields.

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

## `estimate/rev-N.json`
```json
{
  "schema": 2, "boq_rev": 1, "currency": "USD",
  "status": "in_progress | returned_to_bd | complete | superseded",
  "items_status": "in_progress | complete",
  "design": null,
  "groups": [{ "code": "GRP", "vendor_id": "CMP-0101", "currency": "AED", "items": 2, "total": 648213.6 }],
  "fx": [{ "from": "AED", "to": "USD", "rate": 0.2723, "date": "2026-11-12" }],
  "markups": { "overhead_pct": 8, "contingency_pct": 5, "margin_pct": 12 },
  "lines": [{ "line_id": "L-0001", "group": "GRP", "unit_price": 372.4, "currency": "AED", "vendor_id": "CMP-0101", "unit_cost": 101.41, "total_cost": 103438.2 }],
  "totals": { "items_cost": 0, "design_cost": 0, "cost": 0, "overhead": 0, "contingency": 0, "margin": 0, "tender_price": 0, "lines_missing": 0 },
  "sent": { "at": "…", "by": "PROC", "fx": [ the rates frozen when sent to BD ] },
  "returned": { "by": "PROC", "at": "…", "comment": "…" }
}
```
- The estimate sheet: `group` (code from `package_categories`) and `unit_price` per line, in the line's group currency. `vendor_id` and `currency` live on the group; they are copied on each line for reading.
- `unit_cost` / `total_cost` are in the tender currency (price × rate × qty).
- `fx` dates: the day the rate was typed; on **Send to BD** every rate gets that day's date and is kept in `sent.fx`.
- In a new BOQ revision every line keeps its group; only unchanged lines keep their price. Groups, rates and markups carry over.
- `design` is always `null`: Technical has no part in the tender stage (kept for older records). Cost = items cost.
- `status` becomes `complete` when Procurement sends the estimate to BD (`items_status` = `complete`).
- Overhead and contingency are % of cost. Margin is % of (cost + overhead + contingency).

Each BOQ revision keeps its own estimate file. Nothing is deleted when BD makes a new revision: the old estimate becomes `superseded` (keeping `returned` or `sent`). The Cost estimation tab lists every revision with its estimate, status, tender price and the return comment; older ones open read-only.

## `documents/index.json`
`[{ id, type, name, file, size, uploaded_by, uploaded_at }]`

Types: `tender_invitation, tender_document, boq_excel, addendum, deadline_extension, vendor_quote, submission_proof, loa, other`.

## `history.jsonl`
One event per line: `{ at, by, action, …details }`.

Actions: `tender_created, estimate_saved, design_saved, design_completed, items_estimate_completed, project_opened, deadline_changed, document_uploaded, step_changed, info_updated, boq_imported, boq_saved, boq_copied, boq_rev_created, handed_over_to_estimation, estimate_completed, returned_to_bd, status_changed, retendered_as`.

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
  "estimate": { "boq_rev", "design", "groups", "fx", "markups", "totals", "lines": [ { line_id, group, vendor_id, currency, unit_price, unit_cost, total_cost } ] },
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
  "design": null,
  "estimate_totals": { … },
  "budget": null,
  "stage": "package", "step": "packaging | procurement_ack | ready_for_rfq",
  "status": "active | on_hold | closed | completed",
  "hold": null, "close": null,
  "procurement_ack": { "at": "…", "by": "PROC", "release_no": 2 },
  "created_at": "…", "created_by": "PM", "updated_at": "…"
}
```
- Project number `PRJ-YYNN`: 2-digit year + running number per year (counter `PRJ` in `counters.json`).
- `budget` stays `null` until it is decided with Project Control.

Project history actions: `project_opened, procurement_acknowledged, packages_saved, packages_released, packages_reopened, status_changed`.

---

## `projects/<PRJ>/packages.json` (Stage 3)
Created when PM opens the project.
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

## `projects/<PRJ>/rfq.json` (Stage 4)
```json
{ "schema": 1, "project_id": "PRJ-2601",
  "packages": { "GRP": {
    "code": "GRP", "name": "GRP / FRP Piping", "package_rev": 1, "items": ["L-0001", "L-0002"],
    "status": "cbe | tbe | pm | approved", "rev": 1,
    "draft": { "items": { "L-0001": { "vendor_id": "CMP-0101", "unit_price": 92.15, "currency": "USD", "offered": null } },
               "vendors": { "CMP-0101": { "offer_ref": "…", "offer_date": "…", "offer_doc_id": "PDOC-0001", "delivery": { "qty": 8, "unit": "weeks", "from": "po_ack" }, "payment_terms": { "preset": "30_70", "plan": [ { "pct": 30, "trigger": "order", "days": 0, "method": "transfer" }, { "pct": 70, "trigger": "delivery", "days": 30, "method": "transfer" } ], "guarantee": "apg" }, "incoterm": "DAP", "origin": "Egypt", "validity": "…" } },
               "fx": [{ "from": "EUR", "rate": 1.08, "date": "…" }], "note": "" },
    "revisions": [ { "rev": 0, "submitted_at": "…", "submitted_by": "PROC", "note": "", "items": {}, "vendors": {}, "fx": [],
                     "tbe": { "result": "accepted | rejected", "comment": "", "by": "TECH", "at": "…", "doc_id": null },
                     "pm":  { "result": "approved | returned", "comment": "", "by": "PM", "at": "…" } } ] } } }
```

`offered` per item: `null` (as specified), `{ "as": "specified", "make_model": "…" }`, or `{ "as": "alternative", "make_model": "…", "description": "Butterfly valve DN300 PN16…", "changes": ["rating", "model"] }` (codes in `terms.js` `OFFER_CHANGES`).

`delivery` and `payment_terms` are structured (codes and lists in `server/workflow/terms.js`, sent to the browser in `/api/master` as `terms`). Ex-stock delivery is `{ qty: null, unit: null, from: "ex_stock" }`. Payment rows must add up to 100%. `origin` is one of the listed countries.
- `draft` is what Procurement is editing (status `cbe`). Sending it copies it into `revisions` and moves to `tbe`.
- A rejection or a return opens `rev + 1` with the draft copied from the last revision.
- Each package the PM approves gets its draft PO(s) in `pos.json`; `project.json` → `step: "po"` once every package is approved, `shipping` once every PO is binding.
- Project documents (vendor offers, TBE files): `projects/<PRJ>/documents/index.json` + `files/`.

## `projects/<PRJ>/pos.json` (Stages 5–9)
```json
{ "schema": 2, "project_id": "PRJ-2605",
  "pos": [ { "number": "PO-2605-VLV-EVG", "package": "VLV", "package_name": "Valves", "vendor_id": "CMP-0103", "status": "live | cancelled", "created_at": "…",
    "revisions": [ {
      "rev": 0, "status": "draft | review | approved | client | to_ack | ack | binding | superseded | rejected | cancelled",
      "why": "approved | re_approved | vendor_comments | pc_rejected | cpo_rejected | client_rejected | ack_edit", "from_rev": 0, "cbe_rev": 0,
      "lines": [ { "line_id": "L-0001", "item_no": "1", "description": "…", "qty": 4, "unit": "nos", "unit_price": 6386, "currency": "EUR", "rate": 1.08, "total": 25544, "cost": 27587.52, "est_cost": 24800, "model": "…", "offered": null } ],
      "terms": { "offer_ref": "…", "offer_date": "…", "delivery": {}, "payment_terms": {}, "incoterm": "FOB", "origin": "Germany", "validity": "…" },
      "fields": { "type": "po | contract", "site": "SITE-BPS", "care_of": "SITE_MGR", "client_contract_no": "RSP-C-2026-118", "vat": "VAT14" },
      "totals": { "by_currency": { "EUR": 25544 }, "cost": 27587.52, "est_cost": 24800 },
      "tech_check": { "items": [ { "line_id": "…", "item_no": "2", "model": "AQ-B125", "was": "AQ-B120" } ], "result": "accepted | not_accepted | null", "comment": "" },
      "sent": { "date": "…", "expected_by": "…", "doc_id": "PDOC-…", "ref_check": "matched | not_found", "note": "", "by": "PROC", "at": "…" },
      "vendor": { "result": "accepted | comments | refused", "date": "…", "deviations": ["price"], "reason_code": "CAPACITY", "comment": "", "doc_id": "…" },
      "pc":  { "result": "approved | rejected", "reason_code": "PRICE", "route": "po | rfq", "comment": "", "by": "PC", "at": "…" },
      "cpo": null,
      "client": { "needed": true, "sent_date": "…", "expected_by": "…", "doc_id": "…", "answer": { "result": "approved | approved_comments | rejected", "date": "…", "reason_code": "…", "comment": "", "doc_id": "…" } },
      "ack_sent": { "date": "…", "expected_by": "…", "doc_id": "…" },
      "ack": { "result": "acknowledged | edit", "date": "…", "doc_id": "…", "comment": "" } } ],
    "rfv": [ { "no": 1, "status": "logged | proc | pm_review | refused | attached", "changes": ["price", "quantity"], "date": "…", "comment": "…", "doc_id": "…",
               "decision": { "result": "to_procurement | refused", "reason_code": "…", "comment": "" },
               "draft": { "lines": { "L-0003": { "unit_price": 2.2, "qty": 110 } }, "terms": { "incoterm": "EXW" }, "note": "" },
               "submitted": { "doc_id": "…" }, "returns": [ { "comment": "…" } ], "addendum": "PO-2611-CBL-CCS-R00-A01" } ],
    "addenda": [ { "no": 1, "label": "PO-2611-PMP-AQP-R00-A01", "rfv": 1, "changes": { "lines": {}, "terms": {} }, "doc_id": "…", "value_before": {}, "value_after": {}, "approved_by": "PM", "at": "…" } ],
    "received": { "by": "PM", "at": "…", "note": "" },
    "cancel": { "by": "VENDOR | PC | CPO | CLIENT", "why": "refused | rejected | client_rejected | package_back_to_rfq", "reason_code": "…", "comment": "…", "at": "…" } } ] }
```
- Made by `createPackagePos` when the PM approves a package: one PO per vendor, only for lines not on a live PO. PO data is pre-filled from the project's last completed PO.
- The newest revision is the current one; older ones are read-only history. The screens also get `effective` (binding revision + addenda) per PO, and `signatures` per revision (derived from the approvals, not stored).
- `received`: set when the PM acknowledges receipt of the binding PO from Procurement (handover). Requests for Variation need it; `shipping` needs every PO binding and received.
- Documents: `po_sent`, `po_vendor_answer`, `po_client`, `client_answer`, `po_for_ack`, `po_ack`, `rfv`, `addendum`. Reasons: `po_reject` (each with `route`, some `client_only`), `vendor_reject`, `client_not_needed`, `rfv_refuse`.
- An RFQ revision reopened by a PO carries `reopen: { by, po, vendor_id, why, reason_code, comment, at }`.
- `project.json` steps after RFQ: `rfq` (a package not approved; its POs already run) → `po` → `shipping` (every PO binding and received by the PM).
