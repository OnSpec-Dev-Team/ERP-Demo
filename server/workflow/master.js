'use strict';
const { INCOTERMS } = require('./rfq');
const { LISTS: TERMS } = require('./terms');
// Read-only access to the shared master data in data/master/.

const { ForbiddenError, RuleError } = require('./errors');

class Master {
  constructor(store) { this.store = store; }

  get users() { return this.store.readJson('master/users.json'); }
  get companies() { return this.store.readJson('master/companies.json'); }
  get lists() { return this.store.readJson('master/lists.json'); }
  get reasons() { return this.store.readJson('master/reasons.json'); }
  get settings() { return this.store.readJson('master/settings.json'); }

  all() {
    return { users: this.users, companies: this.companies, ...this.lists, incoterms: this.lists.incoterms || INCOTERMS.map((code) => ({ code, label: code })), terms: TERMS, reasons: this.reasons, settings: this.settings };
  }

  user(id) {
    const u = this.users.find((x) => x.id === id);
    if (!u) throw new ForbiddenError('Pick who you are acting as (unknown user "' + (id || '') + '").');
    return u;
  }

  company(id, role, label) {
    const c = this.companies.find((x) => x.id === id);
    if (!c || (role && !c.roles.includes(role))) {
      throw new RuleError((label || role || 'Company') + ' must be picked from the company list.');
    }
    return c;
  }

  companyName(id) {
    const c = this.companies.find((x) => x.id === id);
    return c ? c.name : id || '';
  }

  isDiscipline(code) { return this.lists.disciplines.some((d) => d.code === code); }
  isUnit(code) { return this.lists.units.some((u) => u.code === code); }
  isCurrency(code) { return this.lists.currencies.some((c) => c.code === code); }

  reason(kind, code) {
    const r = this.reasons[kind].find((x) => x.code === code);
    if (!r) throw new RuleError('A ' + kind.replace(/^(project|package)_/, '') + ' reason must be picked from the list.');
    return r;
  }
}

module.exports = { Master };
