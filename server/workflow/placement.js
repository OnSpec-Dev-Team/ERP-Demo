'use strict';
// Where a record is shown and for whom. Worked out on every save and stored in the record's
// own JSON (tender.json / project.json) as:
//   "visible_to": departments that see it in their lists and can open it
//   "action_by":  departments that must do something now ("Your work")
// The server checks visible_to on every read (access.js); the screens use action_by.

const ALWAYS = ['BD', 'PC'];           // tenders: BD owns them, Project Control reads everything
const ALWAYS_PRJ = ['PM', 'PC'];       // projects: PM owns them, Project Control reads everything

// t = tender.json, est = estimate of the current BOQ revision (or null)
function tenderPlacement(t, est) {
  const design = !!(t.scope && t.scope.design_in_scope);
  const visible = [...ALWAYS];
  let action = [];
  if (t.status === 'tendering') {
    if (t.step === 'estimation') {
      // Each department keeps the tender only until it sends its part to BD.
      if (!est || est.items_status !== 'complete') { visible.push('PROC'); action.push('PROC'); }
      if (design && (!est || !est.design || est.design.status !== 'complete')) { visible.push('TECH'); action.push('TECH'); }
    } else {
      action = ['BD'];                  // received, extract, submission
    }
  } else if (t.status === 'submitted' || t.status === 'on_hold') {
    action = ['BD'];
  }
  // awarded: the tender's work is done; Project Management picks it up from Ready for Award.
  return { visible_to: visible, action_by: action };
}

// p = project.json, pk = packages.json (or null)
function projectPlacement(p, pk) {
  const visible = [...ALWAYS_PRJ];
  if (pk && pk.release_no > 0) visible.push('PROC', 'TECH');
  let action = [];
  if (p.status === 'active') {
    action = p.step === 'packaging' ? ['PM'] : ['PROC'];   // procurement_ack, ready_for_rfq
  } else if (p.status === 'on_hold') {
    action = ['PM'];
  }
  return { visible_to: visible, action_by: action };
}

module.exports = { tenderPlacement, projectPlacement };
