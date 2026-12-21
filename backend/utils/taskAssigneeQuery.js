const getTaskAssigneeIds = (task) => {
  const ids = Array.isArray(task?.assigneeIds) ? task.assigneeIds : [];
  const legacyId = task?.assigneeId?._id || task?.assigneeId;
  const values = ids.length ? ids : legacyId ? [legacyId] : [];
  return [
    ...new Set(
      values.map((value) => String(value?._id || value)).filter(Boolean),
    ),
  ];
};

const assigneeFilter = (employeeId) => ({
  $or: [
    { assigneeIds: employeeId },
    { assigneeId: employeeId, "assigneeIds.0": { $exists: false } },
  ],
});

const withAssigneeFilter = (employeeId, filter = {}) => ({
  $and: [filter, assigneeFilter(employeeId)],
});

const serializeTaskAssignees = (task) => {
  if (!task) return task;
  const value =
    typeof task.toObject === "function"
      ? task.toObject({ virtuals: false })
      : task;
  const assigneeIds =
    Array.isArray(value.assigneeIds) && value.assigneeIds.length
      ? value.assigneeIds
      : value.assigneeId
        ? [value.assigneeId]
        : [];
  return { ...value, assigneeIds, assigneeId: assigneeIds[0] || null };
};

module.exports = {
  getTaskAssigneeIds,
  assigneeFilter,
  withAssigneeFilter,
  serializeTaskAssignees,
};
