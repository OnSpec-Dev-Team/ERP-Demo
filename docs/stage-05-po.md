# Stages 5–9: Purchase orders (one per package and vendor), handover and variations

Agreed with the user after the demo presentation (Dec 2026). Code: `server/workflow/pos.js`, PDF `po-pdf.js`, tests `test/pos.test.js`, E2E `e2e/04–06`.

## Flow
```
PM approves a package (RFQ)
  → one DRAFT PO per vendor of the package: PO-<project no.>-<package>-<vendor code>-R00
  → Procurement: PO data, unit prices, terms (make / model change → Technical first) → sends the PDF
  → Vendor (answer recorded by Procurement) · Project Control · CPO      ← in parallel, same revision
       all three approve ............................ → Project Manager: client?
       vendor comments / PC-CPO reason price, terms, data → new revision (R01…) → Procurement → all three again
       vendor refuses / reason vendor or technical .. → PO cancelled, package back to RFQ (Proc → Tech → PM)
  → PM: client not needed (reason) | sent to client → answer
       approved .................................... → Procurement
       rejected: PM's request to Procurement by reason → new revision (full round) | back to RFQ
     (each approval signs the PO automatically: fake signatures on the PDF and the record)
  → Procurement, per PO: saves the vendor's acknowledgement (mandatory, one step) → PO signed → BINDING → handed over: PM acknowledges receipt
     (Procurement's part ends; from now on PM ↔ vendor)
       vendor asks an edit ........................... → new revision, full round again
  → Request for Variation (vendor → PM logs it) → PM refuses | sends to Procurement
       → Procurement drafts the addendum + vendor's signed file → PM approves (or returns) → -R00-A01
All POs of every package binding → project ready for shipping (Stage 10, not built).
```

## Decisions
| # | Point | Decision |
|---|---|---|
| 1 | Scope | One PO per package; a package split between vendors → one PO per vendor in it. |
| 2 | Name | `PO-<project no.>-<package>-<vendor code>-R<rev>`, e.g. `PO-2605-VLV-EVG-R00`. Addendum `…-R00-A01`. |
| 3 | Who starts it | Draft made automatically when the PM approves the package; Procurement owns it. No "Release PO", no project-level PO. |
| 4 | What Procurement may change | PO data (type, site, care-of, client contract no., VAT), unit price, delivery, payment, incoterm, origin, validity. Items and quantities come from RFQ. |
| 5 | Make / model change | Technical accepts it before the revision can be sent. |
| 6 | Approvals | Vendor + Project Control + CPO in parallel on the same revision. Approved only when all three approve. PM is out of this cycle. |
| 7 | Any change before the acknowledgement | New revision, sent to all three again; the open one is closed as *superseded* (or *rejected*), kept in history. Nothing carries over. |
| 8 | Vendor refuses | PO cancelled, package back to RFQ for another vendor. Later (not now): several accepted vendors per package so Procurement can switch directly. |
| 9 | PC / CPO reasons | *Vendor not acceptable*, *Technical* → package back to RFQ. Others (price, payment, delivery, site, contract no., VAT, type, other) → new revision. |
| 10 | Client | Optional, PM, per PO, one by one. Rejection = PM's request to Procurement by reason: *client's vendor list*, *technical*, *vendor* → RFQ; others → new revision, full round again. |
| 11 | Acknowledgement | Mandatory, a Procurement task per PO, as soon as the PO is approved. One step: Procurement saves the vendor's answer (no separate send). Acknowledged → the PO is signed and binding (file optional). An edit asked (before acknowledging) → new revision, full round again. |
| 11b | Uploads (demo) | Every file upload in the demo is optional (offers, TBE, PO PDFs, vendor and client answers, acknowledgement, RFV, addendum; tender documents, proof of submission, LOA). An uploaded file is stored, listed in Documents and linked (📎) in History. An uploaded PO PDF must still be the right PO revision. |
| 11a | Signatures (demo) | Every approval signs the revision automatically: vendor (draft accepted), Project Control, CPO, client (when sent), vendor acknowledgement. Shown on the PO PDF (signature boxes) and in the record. No manual signatory. A new revision starts unsigned. |
| 12 | Request for Variation | After the acknowledgement only; one open per PO. PM logs it (vendor's letter required) → refuses (reason + comment) or sends to Procurement → addendum (price, quantity, delivery, payment, incoterm; no item) with the vendor's signed file → PM approves or returns. The binding revision never changes: addenda apply on top. |
| 13 | Handover to the PM | Per PO, after the vendor's acknowledgement: the PM acknowledges receipt from Procurement. Requests for Variation only after that. When every PO is binding **and received**, the project moves to *Shipping*. |
| 14 | Other open POs of a package sent back to RFQ | Cancelled too (the package is quoted again); binding POs stay. Re-approved, a PO of the same package and vendor continues with its next revision. |

## Rules the server checks
- Dates: sent / answer dates never in the future, answers never before the date sent; overdue after the expected date (vendor answer, client answer, acknowledgement).
- Every PDF uploaded as "sent" must carry the reference of that PO revision (`ERP-DEMO-PO-REF:<number>/Rnn`); another PO or revision is refused.
- Files required: vendor's answer (unless refused), client's answer (unless rejected), signed PO at acknowledgement, vendor's request (RFV), signed addendum.
- Comments required: vendor comments / refusal, every rejection, Technical *not acceptable*, RFV refusal, addendum return.

## Who acts
| Status of the current revision | Waiting on |
|---|---|
| draft | Procurement (Technical while a make / model change waits) |
| review | each of: Procurement (vendor answer), Project Control, CPO, until each answered |
| approved, client | Project Manager |
| to_ack, ack | Procurement |
| binding, not received | Project Manager (acknowledge receipt) |
| binding, received | Project Manager (RFV logged, addendum to approve) · Procurement (addendum to draft) |

## Rejection reasons → where the PO goes
Also on the Workflow page (built from `master/reasons.json`, so it stays in step).

| Point in the flow | Reason | Goes to |
|---|---|---|
| Vendor answer | Comments (price, quantity, delivery, payment, incoterm, item / model, PO data, other) | New revision → Procurement → vendor · PC · CPO again |
| Vendor answer | Refused (any `vendor_reject` reason) | PO cancelled, package back to RFQ |
| Technical (make / model change) | Not acceptable | Same draft: Procurement changes it |
| PC / CPO | Vendor not acceptable, Technical concern | PO cancelled, package back to RFQ |
| PC / CPO | Price, payment, delivery, site / care-of, client contract no., VAT, PO type, other | New revision → vendor · PC · CPO again |
| Client (PM records) | Not on the client's vendor list, vendor, technical | PO cancelled, package back to RFQ |
| Client (PM records) | Price, payment, delivery, site / care-of, client contract no., VAT, PO type, other | New revision → full round, client again |
| Acknowledgement | Vendor asks for an edit | New revision → full round again |
| Request for Variation | PM refuses (any `rfv_refuse` reason) | Request closed; the binding PO is unchanged |
| Addendum | PM returns (comment) | Procurement corrects and submits again |
