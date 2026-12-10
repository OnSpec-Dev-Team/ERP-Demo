'use strict';
// The full workflow cycle, in order. Each stage receives a handoff file from the
// previous stage and writes one for the next. A stage is 'live' once it is built.
// Order and names follow the EPC procurement flow (tender to payment).

const STAGES = [
  { code: 'tender',    no: 1,  name: 'Tender',            owner: 'BD',   status: 'live',    receives: null,              hands_over: 'handoff/award.json' },
  { code: 'award',     no: 2,  name: 'Award',             owner: 'PM',   status: 'live',    receives: 'handoff/award.json', hands_over: 'projects/<PRJ>/project.json' },
  { code: 'package',   no: 3,  name: 'Package',           owner: 'PM',   status: 'next',    receives: 'projects/<PRJ>/project.json', hands_over: null },
  { code: 'pr',        no: 4,  name: 'Purchase Request',  owner: 'PM',   status: 'planned' },
  { code: 'rfq',       no: 5,  name: 'RFQ',               owner: 'PROC', status: 'planned' },
  { code: 'tech_loop', no: 6,  name: 'Technical loop',    owner: 'PM',   status: 'planned' },
  { code: 'cbe',       no: 7,  name: 'CBE',               owner: 'PROC', status: 'planned' },
  { code: 'po',        no: 8,  name: 'PO / Contract',     owner: 'PROC', status: 'planned' },
  { code: 'handover',  no: 9,  name: 'Handover to PM',    owner: 'PM',   status: 'planned' },
  { code: 'shipping',  no: 10, name: 'Shipping',          owner: 'PROC', status: 'planned' },
  { code: 'payment',   no: 11, name: 'Payment',           owner: 'PC',   status: 'planned' },
];

module.exports = { STAGES };
