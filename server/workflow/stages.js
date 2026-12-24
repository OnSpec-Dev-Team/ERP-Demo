'use strict';
// The full workflow cycle, in order. Each stage receives a handoff file from the
// previous stage and writes one for the next. A stage is 'live' once it is built.
// Order and names follow the EPC procurement flow (v3 artifact, award to payment), with Tender in front.

const STAGES = [
  { code: 'tender',    no: 1,  name: 'Tender',            owner: 'BD',   status: 'live',    receives: null,              hands_over: 'handoff/award.json' },
  { code: 'award',     no: 2,  name: 'Award',             owner: 'PM',   status: 'live',    receives: 'handoff/award.json', hands_over: 'projects/<PRJ>/project.json' },
  { code: 'package',   no: 3,  name: 'Package',           owner: 'PM',   status: 'live',    receives: 'projects/<PRJ>/project.json', hands_over: 'projects/<PRJ>/packages.json (released)' },
  { code: 'rfq',       no: 4,  name: 'RFQ & evaluation', note: 'Vendors handled outside the demo. Procurement enters the CBE result per package; Technical reviews (TBE); PM gives final approval', owner: 'PROC', status: 'live', receives: 'projects/<PRJ>/packages.json (released)', hands_over: 'projects/<PRJ>/rfq.json (approved revisions)' },
  { code: 'po',        no: 5,  name: 'Draft PO', note: 'One PO per package and vendor (PO-<prj>-<pkg>-<vendor>-Rnn), made when the PM approves the package; Procurement completes PO data, may change unit prices and terms (item / model change: Technical first)', owner: 'PROC', status: 'live', receives: 'projects/<PRJ>/rfq.json (approved package)', hands_over: 'projects/<PRJ>/pos.json (revision sent)' },
  { code: 'approval',  no: 6,  name: 'PO approvals', note: 'Vendor, Project Control and CPO in parallel on the same revision; any change = new revision to all three; vendor refusal or vendor / technical reason = package back to RFQ', owner: 'PC', status: 'live', receives: 'projects/<PRJ>/pos.json (revision sent)', hands_over: 'projects/<PRJ>/pos.json (approved revision)' },
  { code: 'client',    no: 7,  name: 'Client approval', note: 'Project Manager, per PO: not needed (reason) or sent to the client; a rejection is the PM\'s request to Procurement, routed by reason', owner: 'PM', status: 'live', receives: 'projects/<PRJ>/pos.json (approved revision)', hands_over: 'projects/<PRJ>/pos.json (for acknowledgement)' },
  { code: 'issue',     no: 8,  name: 'Vendor acknowledgement', note: 'Mandatory: Procurement sends the approved PO and records the signed acknowledgement (binding); an edit request = new revision, full round again', owner: 'PROC', status: 'live', receives: 'projects/<PRJ>/pos.json (for acknowledgement)', hands_over: 'projects/<PRJ>/pos.json (binding)' },
  { code: 'variation', no: 9,  name: 'Handover & variations', note: 'PM acknowledges receipt of each binding PO from Procurement; then, PM ↔ vendor: request logged by the PM → Procurement drafts the addendum (price, qty, delivery, payment, incoterm) with the vendor\'s signed file → PM approves; attached as -Axx', owner: 'PM', status: 'live', receives: 'projects/<PRJ>/pos.json (binding)', hands_over: 'projects/<PRJ>/pos.json (addenda)' },
  { code: 'shipping',  no: 10, name: 'Shipping',          owner: 'PROC', status: 'next' },
  { code: 'payment',   no: 11, name: 'Payment',           owner: 'PM',   status: 'planned' },
];

module.exports = { STAGES };
