'use strict';
// Notifications and the activity feed (UI redesign). Built from what is already stored:
// every record's history.jsonl (its `notify` list says which departments an event reaches)
// plus deadlines computed from the records. Only records the department may see are read.
// What was read and the preferences are kept per department in data/notifications/<DEPT>.json.

const NOISE = new Set(['estimate_saved', 'boq_saved', 'cbe_saved', 'offer_uploaded', 'info_updated', 'step_changed', 'packages_saved', 'design_saved']);
// Events stored before `notify` existed on them, or that never carry it.
const DEFAULT_NOTIFY = {
  status_changed: (e) => (e.to === 'awarded' ? ['PM', 'PC'] : []),
  po_sent_to_client: () => ['PC'],
  po_client_answer: (e) => (e.result === 'rejected' ? [] : ['PC']),
  po_vendor_answer: (e) => (e.result === 'accepted' ? [] : ['PC', 'CPO']),
};
const PREFS = { reaches: { app: true, email: true }, rejected: { app: true, email: true }, deadline: { app: true, email: false }, approved: { app: true, email: true } };
const isReject = (e) => /reject|return|cancel|refuse/.test(e.action) || ['rejected', 'refused', 'not_accepted'].includes(e.result);
const isApproval = (e) => ['po_approved_all', 'po_binding', 'pos_all_binding', 'addendum_attached', 'pm_approved', 'rfq_completed'].includes(e.action);

class Feed {
  constructor(store, tenders, projects, access, now) {
    this.store = store; this.tenders = tenders; this.projects = projects; this.access = access;
    this.now = now || (() => new Date());
  }

  // Every visible record with its history: [{ kind, id, name, summary, events }]
  records(user) {
    const out = [];
    for (const s of this.tenders.list()) {
      if (!this.access.tenderVisible(user, s)) continue;
      let ev = this.tenders.history(s.id);
      if (user.department === 'BD') ev = ev.filter((e) => e.action !== 'project_opened');
      out.push({ kind: 'tender', id: s.id, name: s.name, summary: s, events: ev });
    }
    for (const id of this.store.listDirs('projects')) {
      const p = this.projects.load(id);
      if (!this.access.projectVisible(user, p)) continue;
      out.push({ kind: 'project', id, name: p.name, summary: this.projects.summary(p), events: this.projects.history(id) });
    }
    return out;
  }

  // Latest events across the workflow the department can see (no draft saves).
  activity(user, limit = 12) {
    const all = [];
    for (const r of this.records(user)) r.events.forEach((e, i) => { if (!NOISE.has(e.action)) all.push({ ...e, record: r.id, kind: r.kind, record_name: r.name, key: r.id + '#' + i }); });
    return all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit);
  }

  state(dept) { return this.store.readJson('notifications/' + dept + '.json', { read: {}, prefs: PREFS }); }
  saveState(dept, s) { this.store.writeJson('notifications/' + dept + '.json', s); }

  // Notifications for the acting department, newest first.
  //   category: needs_action (it reached you and is still with you) · rejected · deadline · update
  notifications(user) {
    const d = user.department;
    const st = this.state(d);
    const prefs = { ...PREFS, ...(st.prefs || {}) };
    const today = this.now().toISOString().slice(0, 10);
    const items = [];
    for (const r of this.records(user)) {
      const withMe = (r.summary.action_by || []).includes(d);
      let latestForMe = -1;
      r.events.forEach((e, i) => {
        const to = e.notify || (DEFAULT_NOTIFY[e.action] ? DEFAULT_NOTIFY[e.action](e) : []);
        if (!to.includes(d) || e.by === d) return;
        latestForMe = i;
        items.push({ id: r.id + '#' + i, at: e.at, record: r.id, kind: r.kind, record_name: r.name, event: e, category: isReject(e) ? 'rejected' : 'update', pref: isReject(e) ? 'rejected' : isApproval(e) ? 'approved' : 'reaches' });
      });
      // The newest event that reached me on a record still waiting for me is what I must act on.
      const last = items.find((x) => x.id === r.id + '#' + latestForMe);
      if (last && withMe && last.category === 'update') last.category = 'needs_action';
      // Deadlines: tenders near or past their deadline, client answers overdue.
      const s = r.summary;
      if (r.kind === 'tender' && withMe && (s.overdue || s.reminder)) {
        items.push({ id: 'deadline:' + r.id + ':' + s.submission_deadline, at: today + 'T06:00:00.000Z', record: r.id, kind: 'tender', record_name: r.name, category: 'deadline', pref: 'deadline', deadline: { date: s.submission_deadline, overdue: !!s.overdue, days_left: s.days_left } });
      }
      for (const o of (r.kind === 'project' && s.pos_overdue) || []) {
        if (o.who !== d) continue;
        items.push({ id: 'deadline:' + r.id + ':' + o.po + ':' + o.kind, at: today + 'T06:00:00.000Z', record: r.id, kind: 'project', record_name: r.name, category: 'deadline', pref: 'deadline', deadline: { date: o.date, overdue: true, po: o.po, what: o.kind } });
      }
    }
    // Awards reach the Project Manager and Project Control through the award inbox (they don't see tenders).
    if (this.access.inboxVisible(user)) {
      for (const h of this.projects.inbox()) {
        if (items.some((x) => x.record === h.tender_id)) continue;
        const ev = this.tenders.history(h.tender_id).find((e) => e.action === 'status_changed' && e.to === 'awarded');
        if (!ev) continue;
        items.push({ id: 'award:' + h.tender_id, at: ev.at, record: h.tender_id, kind: 'handoff', record_name: h.name, event: ev,
          category: d === 'PM' && !h.project_id ? 'needs_action' : 'update', pref: 'reaches', project_id: h.project_id || null });
      }
    }
    const shown = items.filter((x) => prefs[x.pref].app).map((x) => ({ ...x, read: !!st.read[x.id] }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return { items: shown, unread: shown.filter((x) => !x.read).length, prefs };
  }

  // What is waiting for the department, per page (nav badges, welcome cards, dashboard).
  // A record waits for a department when its action_by (stored on the record) names it.
  waiting(user) {
    const d = user.department;
    const out = { tenders: 0, handoffs: 0, projects: 0, total: 0 };
    for (const s of this.tenders.list()) {
      if (!this.access.tenderVisible(user, s)) continue;
      if ((s.action_by || []).includes(d) || (d === 'BD' && s.overdue)) out.tenders += 1;
    }
    if (this.access.inboxVisible(user) && d === 'PM') out.handoffs = this.projects.inbox().filter((h) => !h.project_id).length;
    for (const id of this.store.listDirs('projects')) {
      const p = this.projects.load(id);
      if (!this.access.projectVisible(user, p)) continue;
      const s = this.projects.summary(p);
      if ((s.action_by || []).includes(d)) out.projects += 1;
    }
    out.total = out.tenders + out.handoffs + out.projects;
    return out;
  }

  // The welcome screen: every department's waiting count and the portfolio (demo role picker, no sign-in).
  overview(users) {
    const roles = users.map((u) => ({ id: u.id, name: u.name, department: u.department, waiting: this.waiting(u).total, unread: this.notifications(u).unread }));
    let active = 0; let value = 0; let currency = 'USD';
    for (const id of this.store.listDirs('projects')) {
      const s = this.projects.summary(this.projects.load(id));
      if (s.status === 'active') { active += 1; value += Number(s.contract_value) || 0; currency = s.currency || currency; }
    }
    return { roles, projects: { active, value, currency }, waiting: roles.reduce((a, r) => a + r.waiting, 0) };
  }

  markRead(user, ids) {
    const st = this.state(user.department);
    const list = ids === 'all' ? this.notifications(user).items.map((x) => x.id) : [].concat(ids || []);
    for (const id of list) st.read[id] = this.now().toISOString();
    this.saveState(user.department, st);
    return this.notifications(user);
  }

  setPrefs(user, prefs) {
    const st = this.state(user.department);
    const next = { ...PREFS, ...(st.prefs || {}) };
    for (const k of Object.keys(PREFS)) if (prefs && prefs[k]) next[k] = { app: !!prefs[k].app, email: !!prefs[k].email };
    st.prefs = next;
    this.saveState(user.department, st);
    return this.notifications(user);
  }
}

module.exports = { Feed };
