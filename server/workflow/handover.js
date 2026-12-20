'use strict';
// Stage 9: handover to the Project Manager (docs/stage-09-handover.md). Added to ProjectService.
//
// Automatic: when the last live vendor PO becomes binding (Stage 8), the project's step is 'handover'
// and it shows in the Project Manager's work as "Acknowledge handover". Nothing for Procurement to click.
// The Project Manager acknowledges in one click (note optional): receipt of every binding vendor PO,
// with its deviations. Acknowledge only: nothing goes back to Procurement from here.
//   handover -> shipping (Ready for shipping, Stage 10, built later)
// Stored in project.json as  handover: { by, at, note, vendor_pos: [{ label, vendor_id, deviations }] }

const { RuleError } = require('./errors');

const methods = {
  async ackHandover(user, id, input = {}) {
    return this.store.withLock(id, () => {
      this.requireDept(user, 'PM');
      const p = this.load(id);
      this.requireStatus(p, 'active');
      if (p.step !== 'handover') throw new RuleError('Nothing to acknowledge: the project is not waiting for a handover (it waits until every vendor PO is binding).');
      const f = this.vpoFile(id);
      const live = (f ? f.pos : []).filter((x) => x.status !== 'cancelled');
      if (!live.length || live.some((x) => x.status !== 'binding')) throw new RuleError('Every vendor PO must be binding before the handover.');
      const note = String(input.note || '').trim();
      p.handover = {
        by: user.id, at: this.stamp(), note,
        vendor_pos: live.map((x) => ({ label: this.vpoLabel(x), number: x.number, rev: x.rev, vendor_id: x.vendor_id, deviations: (x.ack && x.ack.deviations) || null })),
      };
      p.step = 'shipping'; p.stage = 'shipping';
      this.save(p);
      this.log(id, user, 'handover_acknowledged', { count: live.length, vendor_pos: p.handover.vendor_pos.map((x) => x.label), note, from: 'handover', to: 'shipping', notify: ['PROC', 'TECH'] });
      return p.handover;
    });
  },
};

module.exports = { installHandover: (cls) => Object.assign(cls.prototype, methods) };
