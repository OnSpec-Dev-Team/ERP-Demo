'use strict';
// The full workflow cycle, in order. Each stage receives a handoff file from the
// previous stage and writes one for the next. A stage is 'live' once it is built.
// Order and names follow the EPC procurement flow (v3 artifact, award to payment), with Tender in front.

const STAGES = [
  { code: 'tender',    no: 1,  name: 'Tender',            owner: 'BD',   status: 'live',    receives: null,              hands_over: 'handoff/award.json' },
  { code: 'award',     no: 2,  name: 'Award',             owner: 'PM',   status: 'live',    receives: 'handoff/award.json', hands_over: 'projects/<PRJ>/project.json' },
  { code: 'package',   no: 3,  name: 'Package',           owner: 'PM',   status: 'live',    receives: 'projects/<PRJ>/project.json', hands_over: 'projects/<PRJ>/packages.json (released)' },
  { code: 'rfq',       no: 4,  name: 'RFQ & evaluation', note: 'Technical approval (PM) and commercial evaluation (Procurement) in parallel', owner: 'PROC', status: 'next', receives: 'projects/<PRJ>/packages.json (released)' },
  { code: 'po',        no: 5,  name: 'PO / Contract',     owner: 'PROC', status: 'planned' },
  { code: 'approval',  no: 6,  name: 'PO approvals', note: 'Project Control and client/consultant in parallel', owner: 'PC', status: 'planned' },
  { code: 'issue',     no: 7,  name: 'PO issue & vendor ack.', owner: 'PROC', status: 'planned' },
  { code: 'handover',  no: 8,  name: 'Handover to PM',    owner: 'PM',   status: 'planned' },
  { code: 'shipping',  no: 9,  name: 'Shipping',          owner: 'PROC', status: 'planned' },
  { code: 'payment',   no: 10, name: 'Payment',           owner: 'PM',   status: 'planned' },
];

module.exports = { STAGES };
