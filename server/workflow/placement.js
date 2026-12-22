'use strict';
// Where a record is shown and for whom. Worked out on every save and stored in the record's
// own JSON (tender.json / project.json) as:
//   "visible_to": departments that see it in their lists and can open it
//   "action_by":  departments that must do something now ("Your work")
// The server checks visible_to on every read (access.js); the screens use action_by.

const ALWAYS = ['BD', 'PC'];           // tenders: BD owns them, Project Control reads everything
const ALWAYS_PRJ = ['PM', 'PC', 'CPO']; // projects: PM owns them, Project Control and the CPO read everything

// t = tender.json, est = estimate of the current BOQ revision (or null)
function tenderPlacement(t, est) {
  const visible = [...ALWAYS];
  let action = [];
  if (t.status === 'tendering') {
    if (t.step === 'estimation') {
      // Tender to award is BD and Procurement only. Procurement has the tender until it sends
      // the estimate to BD or returns it; then it leaves Procurement's list.
      if (!est || est.items_status !== 'complete') { visible.push('PROC'); action.push('PROC'); }
    } else {
      action = ['BD'];                  // received, extract, submission
    }
  } else if (t.status === 'submitted' || t.status === 'on_hold') {
    action = ['BD'];
  }
  // awarded: the tender's work is done; Project Manager picks it up from Ready for Award.
  return { visible_to: visible, action_by: action };
}

// p = project.json, pk = packages.json (or null)
// rfqActors: departments with an RFQ waiting on them (Stage 4), from rfq.js
// poActors: departments with a purchase order waiting on them (Stages 5–9), from pos.js; POs run alongside RFQ
function projectPlacement(p, pk, rfqActors = [], poActors = []) {
  const visible = [...ALWAYS_PRJ];
  if (pk && pk.release_no > 0) visible.push('PROC', 'TECH');
  let action = [];
  if (p.status === 'active') {
    action = { packaging: ['PM'], procurement_ack: ['PROC'], rfq: rfqActors, po: [], shipping: [] }[p.step] || [];
    action = [...new Set([...action, ...poActors])];
  } else if (p.status === 'on_hold') {
    action = ['PM'];
  }
  return { visible_to: visible, action_by: action };
}

module.exports = { tenderPlacement, projectPlacement };
