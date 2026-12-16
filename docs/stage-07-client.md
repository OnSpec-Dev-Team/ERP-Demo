# Stage 7: Client approval of the PO

Decisions behind these rules: [next-stage.md](next-stage.md) (Stage 7 decisions 1–6, user, 16 Dec).

## Flow
```
CPO approves PO Rev n  →  Project Manager decides:
   ├─ Not needed (reason from the list)                                   →  Ready for PO issue (Stage 8)
   └─ Send to the client (sent date + answer expected by; PO PDF kept)    →  With the client
          └─ PM records the client's answer (date + client's file):
               ├─ Approved / Approved with comments                       →  Ready for PO issue (Stage 8)
               └─ Rejected (reason + comment), routed like PC / CPO:
                    ├─ package / item reason → ticked packages back to RFQ → PM releases Rev n+1
                    └─ PO data reason       → Procurement edits Rev n+1
                  Rev n+1 then goes Procurement → Project Control → CPO → Project Manager → client again
```

- Who approves on the client side (client or consultant) is **not modelled**. The Project Manager records what was sent and what came back.
- **PO as PDF:** any PO revision can be downloaded from the PO tab (`Download PDF`). When the PM sends a revision to the client, its PDF is generated at that moment and **kept as a project document** (`po_pdf`, tied to the PO revision): this is the exact file that was sent.
- Every action carries its own date: sent date, answer expected by, answer date. None of them may be in the future; the expected date can't be before the sent date; the answer can't be dated before the sending.
- No automatic reminders: once the expected date passes, the PO is flagged **Overdue** (banner, PO tab, Project Manager's work list).

## Steps and the three axes

| Step (who) | Needs from previous step | Constraints | Next |
|---|---|---|---|
| **Decide** (Project Manager) | PO revision approved by Project Control and the CPO (`status: approved`, project step `client_approval`). | Project Manager only; project active. Not needed → reason from `client_not_needed` (+ optional note). Send → sent date + answer expected by (+ optional note). | Not needed → **Ready for PO issue**. Sent → **With the client**. |
| **Record the client's answer** (Project Manager) | PO revision with the client. | Answer date + the client's file required. *Approved with comments* and *Rejected* need a comment. *Rejected* needs a reason from `po_reject` (incl. the client-only reason) and, for package / item reasons, the ticked packages. | Approved (with or without comments) → **Ready for PO issue**. Rejected → RFQ or Procurement, as below. |

## Client rejection routes
Same list and routes as Project Control / CPO ([stage-05-po.md](stage-05-po.md)), plus one reason only the client can give:

| Reason | Route |
|---|---|
| **Vendor not on the client's approved vendor list** (client only) | Ticked packages back to RFQ: Procurement picks another vendor → Technical → Project Manager, then PM releases the next PO revision. |
| Price / vendor / payment / delivery / technical | Ticked packages back to RFQ (same as above). |
| Site / care-of / client contract no. / VAT / PO type / other | Procurement edits the next PO revision, which goes to Project Control again. |

Project Control and the CPO can't pick the client-only reason (refused by the server, hidden in their dialog).

## Files
| What | Where |
|---|---|
| Client fields on a PO revision | `projects/<PRJ>/po.json` → `revisions[n].client` ([data-model.md](data-model.md)) |
| PO PDF sent | project document type `po_pdf` with `po_rev` |
| Client's answer file | project document type `client_answer` with `po_rev` |
| Lists | `master/reasons.json` → `client_not_needed`; `po_reject` → `CLIENT_VENDOR_LIST` (`client_only: true`) |
| PDF renderer | `server/workflow/po-pdf.js` (pdfkit); route `GET /api/projects/<PRJ>/po.pdf?rev=n` |
| Sample PO PDFs and client letters | `test-data/po/` (rebuild: `node scripts/make-test-po.js`) |
