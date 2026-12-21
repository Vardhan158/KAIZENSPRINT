const idOf = (value) => String(value?._id || value || "");

/**
 * Identifies leaf work items for non-double-counting effort estimation.
 * For a Task with Subtasks, Subtasks holding estimated hours are counted as leaves.
 * If a Task has no Subtasks (or all Subtasks have 0 estimated hours), the Task is counted.
 */
const getLeafWorkItems = (items) => {
  const rows = Array.isArray(items) ? items : [];
  return rows.filter((item) => {
    const type = String(item.type || "").toLowerCase();
    const hrs = Number(item.estimatedHours) || 0;
    if (hrs <= 0 && type !== "subtask") return false;

    // Check if this item has subtasks in the provided collection
    const children = rows.filter(
      (child) => idOf(child.parentTaskId) === idOf(item)
    );
    if (children.length === 0) return true;
    return children.every((c) => (Number(c.estimatedHours) || 0) === 0);
  });
};

const sumEstimatedHours = (items) =>
  getLeafWorkItems(items).reduce(
    (sum, item) =>
      sum +
      (Number.isFinite(Number(item.estimatedHours))
        ? Number(item.estimatedHours)
        : 0),
    0,
  );

/**
 * Aggregates actual logged hours across work items ensuring every work log entry
 * is counted exactly once without double-counting between Tasks and Subtasks.
 */
const sumLoggedHours = (items) => {
  const rows = Array.isArray(items) ? items : [];
  const loggedEntries = new Map();

  rows.forEach((item) => {
    (item.workLogs || []).forEach((log) => {
      const logKey = String(log._id || `${idOf(item)}_${log.createdAt}_${log.hours}_${log.author}`);
      if (!loggedEntries.has(logKey)) {
        loggedEntries.set(logKey, Number(log.hours) || 0);
      }
    });
  });

  let total = 0;
  for (const hours of loggedEntries.values()) {
    total += hours;
  }
  return total;
};

module.exports = { getLeafWorkItems, sumEstimatedHours, sumLoggedHours };
