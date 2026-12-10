'use strict';
// Who sees what. Each department sees only the records of its own job (docs/access.md).
// The server enforces this on every read; the screens only show what the server allows.

const { ForbiddenError } = require('./errors');

const DEPT = {
  BD: 'Business Development', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Management', PC: 'Project Control',
};

class Access {
  constructor(tenders, projects) {
    this.tenders = tenders;
    this.projects = projects;
  }

  // s = tender summary (TenderService.summary)
  tenderVisible(user, s) {
    switch (user.department) {
      case 'BD': case 'PC': return true;
      case 'PROC': return s.status === 'tendering' && s.step === 'estimation';
      case 'TECH': return s.status === 'tendering' && s.step === 'estimation' && !!s.design_status;
      default: return false;
    }
  }

  // p = project.json
  projectVisible(user, p) {
    switch (user.department) {
      case 'PM': case 'PC': return true;
      case 'PROC': case 'TECH': { const pk = this.projects.packages(p.id); return !!pk && pk.release_no > 0; }
      default: return false;
    }
  }

  inboxVisible(user) { return ['PM', 'PC'].includes(user.department); }

  // Menu entries per department.
  pages(user) {
    return {
      BD: ['tenders', 'cycle'], PROC: ['tenders', 'projects', 'cycle'], TECH: ['tenders', 'projects', 'cycle'],
      PM: ['handoffs', 'projects', 'cycle'], PC: ['tenders', 'handoffs', 'projects', 'cycle'],
    }[user.department] || ['cycle'];
  }

  checkTender(user, id) {
    const s = this.tenders.summary(this.tenders.load(id));
    if (!this.tenderVisible(user, s)) {
      throw new ForbiddenError(DEPT[user.department] + ' has no access to ' + id + ' ' + ({
        PROC: '(Procurement sees tenders only while at cost estimation).',
        TECH: '(Technical sees tenders only while a design estimate is in scope at cost estimation).',
        PM: '(Project Management works on projects, not tenders).',
      }[user.department] || '.'));
    }
  }

  checkProject(user, id) {
    const p = this.projects.load(id);
    if (!this.projectVisible(user, p)) {
      throw new ForbiddenError(DEPT[user.department] + ' has no access to ' + id + ' ' + ({
        BD: '(Business Development has no access after the award).',
        PROC: '(Procurement sees a project once Project Management releases its packages).',
        TECH: '(Technical sees a project once Project Management releases its packages).',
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
    if (!this.inboxVisible(user)) throw new ForbiddenError(DEPT[user.department] + ' has no access to awarded tenders (Project Management opens them as projects).');
  }
}

module.exports = { Access };
