# Data model: files as database

All data lives under `data/`. The layout is fixed. Every file has a known place and a known shape.

## Folder layout

```
data/
├── counters.json                  next running numbers (e.g. TND per year)
├── master/                        shared lists, referenced by ID
│   ├── users.json                 fake users + department
│   ├── companies.json             clients, consultants, vendors (one list, with roles)
│   ├── disciplines.json
│   ├── units.json
│   ├── currencies.json
│   ├── reasons.json               hold and close reasons
│   └── settings.json              min quotes, reminder days, …
└── tenders/
    └── TND-2026-0001/             one folder per tender
        ├── tender.json            header: parties, dates, scope, step, status, flags
        ├── boq/
        │   ├── rev-0.json         one file per BOQ revision
        │   └── rev-1.json
        ├── quotes.json            vendor indicative quotes for this tender
        ├── estimate/
        │   ├── rev-0.json         one estimate per BOQ revision
        │   └── rev-1.json
        ├── documents/
        │   ├── index.json         list of files with type and upload info
        │   └── files/             the uploaded files themselves
        └── history.jsonl          append-only log, one JSON event per line
```

**Naming rules:** IDs are written in capitals with a prefix (`TND-`, `CMP-`, `USR-`, `QT-`, `DOC-`). JSON keys are `snake_case`. Dates are ISO (`2026-12-09`), timestamps are ISO with time zone. Money is stored as numbers with the currency kept alongside.

---

## Master files

### `master/companies.json`
```json
[
  { "id": "CMP-0001", "name": "Nile Water Authority (fake)", "roles": ["client"], "country": "EG" },
  { "id": "CMP-0002", "name": "Delta Engineering Consultants (fake)", "roles": ["consultant"], "country": "EG" },
  { "id": "CMP-0101", "name": "FRP Pipes Co. (fake)", "roles": ["vendor"], "country": "AE", "disciplines": ["piping"] }
]
```

### `master/users.json`
```json
[
  { "id": "USR-01", "name": "Karim", "department": "BD" },
  { "id": "USR-02", "name": "Mona",  "department": "PROC" },
  { "id": "USR-03", "name": "Youssef", "department": "PM" },
  { "id": "USR-04", "name": "Laila", "department": "PC" }
]
```

### `master/reasons.json`
```json
{
  "hold":  [ { "code": "SCOPE_REVISION", "label": "Client revising scope" } ],
  "close": [ { "code": "LOST_PRICE", "label": "Lost on price" } ]
}
```

### `master/settings.json`
```json
{ "min_quotes_per_line": 3, "deadline_reminder_days": [7, 2], "default_currency": "USD" }
```

### `counters.json`
```json
{ "TND": { "2026": 1 } }
```

---

## Tender files

### `tender.json`
```json
{
  "schema": 1,
  "id": "TND-2026-0001",
  "name": "Water Treatment Plant Expansion (fake)",
  "client_id": "CMP-0001",
  "client_ref": "NWA/T/2026/045",
  "consultant_id": "CMP-0002",
  "bd_owner_id": "USR-01",
  "currency": "USD",
  "scope": { "description": "…", "disciplines": ["piping", "civil", "electrical"] },
  "dates": {
    "received": "2026-12-01",
    "submission_deadline": "2026-12-28",
    "site_visit": "2026-12-08",
    "clarification_deadline": "2026-12-15",
    "expected_start": "2027-03-01",
    "duration_months": 14,
    "submitted": null
  },
  "step": "estimation",
  "status": "tendering",
  "hold": null,
  "close": null,
  "award": null,
  "boq_current_rev": 1,
  "boq_locked_revs": [0, 1],
  "linked_tender_id": null,
  "flags": { "overdue": false }
}
```
- `hold` while on hold: `{ "reason_code", "note", "since", "previous_step", "previous_status" }`
- `close`: `{ "reason_code", "note", "date" }`
- `award`: `{ "loa_doc_id", "value", "currency", "date", "boq_rev" }`

### `boq/rev-N.json`
```json
{
  "schema": 1,
  "rev": 1,
  "created_at": "2026-12-10T09:30:00+02:00",
  "created_by": "USR-01",
  "cause": "addendum",
  "addendum_doc_id": "DOC-0004",
  "locked": true,
  "lines": [
    { "line_id": "L-001", "item_no": "1.1", "description": "FRP pipe DN200", "discipline": "piping", "unit": "m", "qty": 120, "change": "changed" }
  ]
}
```
- `line_id` stays the same across revisions, so lines can be compared between revs.
- `change`: `new | changed | unchanged` compared with the previous rev. Removed lines are listed in `removed_line_ids`.

### `quotes.json`
```json
[
  {
    "id": "QT-0001",
    "vendor_id": "CMP-0101",
    "date": "2026-12-12",
    "currency": "AED",
    "doc_id": "DOC-0007",
    "lines": [ { "line_id": "L-001", "unit_price": 410 } ]
  }
]
```
A quote may cover only some of the lines.

### `estimate/rev-N.json`
```json
{
  "schema": 1,
  "boq_rev": 1,
  "status": "in_progress",
  "fx": [ { "from": "AED", "to": "USD", "rate": 0.2723, "date": "2026-12-12" } ],
  "lines": [
    {
      "line_id": "L-001",
      "selected_quote_id": "QT-0001",
      "selection_reason": null,
      "unit_cost": 111.64,
      "total_cost": 13396.8
    }
  ],
  "markups": { "overhead_pct": 8, "contingency_pct": 5, "margin_pct": 12 },
  "totals": { "cost": 0, "overhead": 0, "contingency": 0, "margin": 0, "tender_price": 0 }
}
```
- `selection_reason` is required when the selected quote is not the lowest, or when the line has fewer than `min_quotes_per_line` quotes.
- `status`: `in_progress | returned_to_bd | complete`.

### `documents/index.json`
```json
[
  { "id": "DOC-0001", "type": "tender_invitation", "file": "files/DOC-0001_invitation.pdf", "uploaded_by": "USR-01", "uploaded_at": "…" }
]
```
Document types: `tender_invitation, tender_document, boq_excel, addendum, deadline_extension, vendor_quote, submission_proof, loa`.

### `history.jsonl` (one line per event, never edited)
```json
{"at":"2026-12-01T10:00:00+02:00","by":"USR-01","action":"tender_created","to":{"status":"tendering","step":"received"}}
{"at":"2026-12-05T14:10:00+02:00","by":"USR-01","action":"deadline_changed","from":"2026-12-21","to":"2026-12-28","reason":"Client extension letter","doc_id":"DOC-0003"}
{"at":"2026-12-09T11:00:00+02:00","by":"USR-02","action":"returned_to_bd","comment":"Line 2.4 has no unit"}
{"at":"2026-12-20T09:00:00+02:00","by":"USR-01","action":"status_changed","from":"tendering","to":"on_hold","reason_code":"SCOPE_REVISION","note":"…"}
```
