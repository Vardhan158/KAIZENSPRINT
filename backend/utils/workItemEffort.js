const idOf = (value) => String(value?._id || value || "");

/**
 * Returns work items with valid estimated hours for capacity and effort calculations.
 * Since all work items are flat tasks, every task represents a leaf item directly.
 */
const getLeafWorkItems = (items) => {
  const rows = Array.isArray(items) ? items : [];
  return rows.filter((item) => (Number(item.estimatedHours) || 0) > 0);
};

const sumEstimatedHours = (items) => {
  const rows = Array.isArray(items) ? items : [];
  return rows.reduce(
    (sum, item) =>
      sum +
      (Number.isFinite(Number(item.estimatedHours))
        ? Number(item.estimatedHours)
        : 0),
    0,
  );
};

/**
 * Aggregates actual logged hours across tasks ensuring work log entries are counted accurately.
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
