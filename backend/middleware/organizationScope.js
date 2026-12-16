const { AsyncLocalStorage } = require('node:async_hooks');
const { Schema } = require('mongoose');
const { assigneeFilter, getTaskAssigneeIds } = require('../utils/taskAssigneeQuery');

// Carry only the database-verified identity into service and populate queries.
// Null matches legacy records with a null or missing organization, never a named tenant.
const principal = new AsyncLocalStorage();
const runWithPrincipal = (user, next) => principal.run(user, next);

function organizationScope(schema, { tasks = false, sprints = false } = {}) {
  schema.add({
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', immutable: true, index: true }
  });

  schema.pre('validate', function assignOrganization() {
    const user = principal.getStore();
    if (user && this.isNew) this.organizationId = user.organizationId;
  });

  schema.pre([/^find/, /^update/, /^delete/, 'countDocuments', 'distinct'], function scopeQuery() {
    const user = principal.getStore();
    if (!user) return;
    const filter = { ...this.getFilter(), organizationId: user.organizationId };
    if (tasks && user.role !== 'admin') {
      filter.$and = [...(filter.$and || []), assigneeFilter(user.id)];
    }
    this.setQuery(filter);
  });

  // Historical sprint rows are embedded documents, so Task query hooks cannot filter them.
  if (sprints) {
    schema.post(['find', 'findOne'], function scopeSnapshots(result) {
      const user = principal.getStore();
      if (!user || user.role === 'admin') return;
      for (const sprint of Array.isArray(result) ? result : [result]) {
        const snapshot = sprint?.closureSnapshot;
        if (!snapshot) continue;
        for (const field of ['committedTasks', 'completedTasks', 'carriedOverTasks']) {
          if (Array.isArray(snapshot[field])) {
            snapshot[field] = snapshot[field].filter(row => getTaskAssigneeIds(row).includes(String(user.id)));
          }
        }
      }
    });
  }

  schema.pre('aggregate', function scopeAggregation() {
    const user = principal.getStore();
    if (!user) return;
    const match = { organizationId: user.organizationId };
    if (tasks && user.role !== 'admin') Object.assign(match, assigneeFilter(user.id));
    this.pipeline().unshift({ $match: match });
  });
}

module.exports = { runWithPrincipal, organizationScope };
