'use strict';

// A rule of the workflow was broken. The message is shown to the user as-is.
class RuleError extends Error {
  constructor(message) { super(message); this.status = 422; }
}
class ForbiddenError extends Error {
  constructor(message) { super(message); this.status = 403; }
}
class NotFoundError extends Error {
  constructor(message) { super(message); this.status = 404; }
}

module.exports = { RuleError, ForbiddenError, NotFoundError };
