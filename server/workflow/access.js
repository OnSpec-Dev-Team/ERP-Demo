'use strict';
// Who sees what. Each department sees only the records of its own job (docs/access.md).
// The server enforces this on every read; the screens only show what the server allows.

const { ForbiddenError } = require('./errors');

const DEPT = {
  BD: 'Business Development', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager', PC: 'Project Control', CPO: 'CPO',
};

class Access {
  constructor(tenders, projects) {
    this.tenders = tenders;
    this.projects = projects;
  }

  // s = tender summary: visible_to is stored in tender.json (placement.js)
  tenderVisible(user, s) { return (s.visible_to || []).includes(user.department); }

  // p = project.json (or its summary): visible_to is stored in project.json (placement.js)
  projectVisible(user, p) {
    const v = p.visible_to || this.projects.summary(p).visible_to;
    return v.includes(user.department);
  }

  inboxVisible(user) { return ['PM', 'PC'].includes(user.department); }

  // Menu entries per department.
  pages(user) {
    return {
      BD: ['tenders', 'cycle'], PROC: ['tenders', 'projects', 'cycle'], TECH: ['projects', 'cycle'],
      PM: ['handoffs', 'projects', 'cycle'], PC: ['tenders', 'handoffs', 'projects', 'cycle'], CPO: ['projects', 'cycle'],
    }[user.department] || ['cycle'];
  }

  checkTender(user, id) {
    const s = this.tenders.summary(this.tenders.load(id));
    if (!this.tenderVisible(user, s)) {
      throw new ForbiddenError(DEPT[user.department] + ' has no access to ' + id + ' ' + ({
        PROC: '(Procurement sees tenders only while at cost estimation).',
        TECH: '(Technical has no part in tenders: it works on released projects).',
        PM: '(the Project Manager works on projects, not tenders).',
        CPO: '(the CPO works on projects: its job starts after the award).',
      }[user.department] || '.'));
    }
  }

  checkProject(user, id) {
    const p = this.projects.load(id);
    if (!this.projectVisible(user, p)) {
      throw new ForbiddenError(DEPT[user.department] + ' has no access to ' + id + ' ' + ({
        BD: '(Business Development has no access after the award).',
        PROC: '(Procurement sees a project once the Project Manager releases its packages).',
        TECH: '(Technical sees a project once the Project Manager releases its packages).',
      }[user.department] || '.'));
    }
  }

  // Tender documents: visible with the tender, or with a project opened from it (they are the project's documents too).
  checkTenderDocument(user, tenderId) {
    try { return this.checkTender(user, tenderId); } catch (e) {
      const p = this.projects.store.listDirs('projects').map((id) => this.projects.load(id)).find((x) => x.tender_id === tenderId);
      if (p && this.projectVisible(user, p)) return;
      throw e;
    }
  }

  checkInbox(user) {
    if (!this.inboxVisible(user)) throw new ForbiddenError(DEPT[user.department] + ' has no access to awarded tenders (the Project Manager opens them as projects).');
  }
}

module.exports = { Access };
