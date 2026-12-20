'use strict';
// The full workflow cycle, in order. Each stage receives a handoff file from the
// previous stage and writes one for the next. A stage is 'live' once it is built.
// Order and names follow the EPC procurement flow (v3 artifact, award to payment), with Tender in front.

const STAGES = [
  { code: 'tender',    no: 1,  name: 'Tender',            owner: 'BD',   status: 'live',    receives: null,              hands_over: 'handoff/award.json' },
  { code: 'award',     no: 2,  name: 'Award',             owner: 'PM',   status: 'live',    receives: 'handoff/award.json', hands_over: 'projects/<PRJ>/project.json' },
  { code: 'package',   no: 3,  name: 'Package',           owner: 'PM',   status: 'live',    receives: 'projects/<PRJ>/project.json', hands_over: 'projects/<PRJ>/packages.json (released)' },
  { code: 'rfq',       no: 4,  name: 'RFQ & evaluation', note: 'Vendors handled outside the demo. Procurement enters the CBE result per package; Technical reviews (TBE); PM gives final approval', owner: 'PROC', status: 'live', receives: 'projects/<PRJ>/packages.json (released)', hands_over: 'projects/<PRJ>/rfq.json (approved revisions)' },
  { code: 'po',        no: 5,  name: 'PO / Contract', note: 'PM releases one PO per project once every package is approved; Procurement completes the PO data', owner: 'PROC', status: 'live', hands_over: 'projects/<PRJ>/po.json', receives: 'projects/<PRJ>/rfq.json (approved revisions)' },
  { code: 'approval',  no: 6,  name: 'PO approvals', note: 'Internal: PM (already approved through the packages) → Project Control → CPO', owner: 'PC', status: 'live', receives: 'projects/<PRJ>/po.json', hands_over: 'projects/<PRJ>/po.json (approved revision)' },
  { code: 'client',    no: 7,  name: 'Client approval', note: 'Project Manager decides per PO: not needed (reason) or sent to the client (PO PDF + dates), then records the answer', owner: 'PM', status: 'live', receives: 'projects/<PRJ>/po.json (approved revision)', hands_over: 'projects/<PRJ>/po.json (released revision)' },
  { code: 'issue',     no: 8,  name: 'PO issue & vendor ack.', note: 'One PO per vendor from the released project PO; Procurement issues it and records the vendor\'s answer', owner: 'PROC', status: 'live', hands_over: 'projects/<PRJ>/vendor-pos.json (binding vendor POs)', receives: 'projects/<PRJ>/po.json (released revision)' },
  { code: 'handover',  no: 9,  name: 'Handover to PM', note: 'Automatic once every vendor PO is binding; the Project Manager acknowledges in one click (note optional)', owner: 'PM', status: 'live', receives: 'projects/<PRJ>/vendor-pos.json (binding vendor POs)', hands_over: 'projects/<PRJ>/project.json (handover acknowledged)' },
  { code: 'shipping',  no: 10, name: 'Shipping',          owner: 'PROC', status: 'next' },
  { code: 'payment',   no: 11, name: 'Payment',           owner: 'PM',   status: 'planned' },
];

module.exports = { STAGES };
