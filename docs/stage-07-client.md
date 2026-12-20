# Stage 7: Client approval of the PO

Decisions behind these rules: [next-stage.md](next-stage.md) (Stage 7 decisions 1–6, user, 16 Dec).

## Flow
```
CPO approves PO Rev n  →  Project Manager decides:
   ├─ Not needed (reason from the list)                                   →  Ready for PO issue (Stage 8)
   └─ Send to the client: download the PO PDF, send it, upload it here
      (sent date + answer expected by; the PDF's reference is checked)    →  With the client
          └─ PM records the client's answer (date; client's file required unless rejected):
               ├─ Approved / Approved with comments                       →  Ready for PO issue (Stage 8)
               └─ Rejected (reason + comment), routed like PC / CPO:
                    ├─ package / item reason → ticked packages back to RFQ → PM releases Rev n+1
                    └─ PO data reason       → Procurement edits Rev n+1
                  Rev n+1 then goes Procurement → Project Control → CPO → Project Manager → client again
```

- Who approves on the client side (client or consultant) is **not modelled**. The Project Manager records what was sent and what came back.
- **PO as PDF:** any PO revision can be downloaded from the PO tab (`Download PDF`, and a `PDF` link on every row of the revisions table). Project Control and the CPO get the link in their approval dialog.
- **The PDF carries its references:** the PO reference (`PO-PRJ-2606-01 Rev 01`) and the project are printed in the footer of every page, and a *References* block lists where everything comes from: tender and client tender ref., award date, letter of award, contract value; the revisions it supersedes and why (who rejected, reason, client answer file); per package the package ref. and revision, the CBE revision, each vendor's offer ref., date and file, the TBE and the PM approval. Approvals (Project Control, CPO, client with file ids) close the document.
- **Sending = uploading the PDF that was sent.** The Project Manager downloads the PDF of the revision, sends it (signed / stamped if needed) outside the demo, and uploads that file with the dates. It is kept as a project document (`po_pdf`, tied to the PO revision). The file must be a PDF; its embedded reference is checked: a PDF of another PO or revision is **refused**; a file without the reference (e.g. a scanned stamped copy) is accepted and flagged **reference not found**, so it can be checked by eye.
- Every action carries its own date: sent date, answer expected by, answer date. None of them may be in the future; the expected date can't be before the sent date; the answer can't be dated before the sending.
- No automatic reminders: once the expected date passes, the PO is flagged **Overdue** (banner, PO tab, Project Manager's work list).

## Steps and the three axes

| Step (who) | Needs from previous step | Constraints | Next |
|---|---|---|---|
| **Decide** (Project Manager) | PO revision approved by Project Control and the CPO (`status: approved`, project step `client_approval`). | Project Manager only; project active. Not needed → reason from `client_not_needed` (+ optional note). Send → **upload the PO PDF sent** (reference checked) + sent date + answer expected by (+ optional note). | Not needed → **Ready for PO issue**. Sent → **With the client**. |
| **Record the client's answer** (Project Manager) | PO revision with the client. | Answer date required; the client's file is required unless the answer is *Rejected*. *Approved with comments* and *Rejected* need a comment. *Rejected* needs a reason from `po_reject` (incl. the client-only reason) and, for package / item reasons, the ticked packages. | Approved (with or without comments) → **Ready for PO issue**. Rejected → RFQ or Procurement, as below. |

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
| PO PDF sent | project document type `po_pdf` with `po_rev`, `ref`, `ref_check` (`matched` / `not_found`) |
| Client's answer file | project document type `client_answer` with `po_rev` |
| Lists | `master/reasons.json` → `client_not_needed`; `po_reject` → `CLIENT_VENDOR_LIST` (`client_only: true`) |
| PDF renderer | `server/workflow/po-pdf.js` (pdfkit); route `GET /api/projects/<PRJ>/po.pdf?rev=n` |
| Sample PO PDFs and client letters | `test-data/po/` (rebuild: `node scripts/make-test-po.js`) |
