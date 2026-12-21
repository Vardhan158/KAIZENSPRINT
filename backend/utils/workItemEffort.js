const idOf = (value) => String(value?._id || value || "");

// Estimates on parent items are descriptive; count lowest-level work once, or fallback to items holding estimates if children are unestimated.
const getLeafWorkItems = (items) => {
  const rows = Array.isArray(items) ? items : [];
  return rows.filter((item) => {
    const type = String(item.type || "").toLowerCase();
    if (type === "epic" || type === "story") return false;
    const hrs = Number(item.estimatedHours) || 0;
    if (hrs <= 0) return false;
    const children = rows.filter(
      (child) => idOf(child.parentTaskId) === idOf(item),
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

module.exports = { getLeafWorkItems, sumEstimatedHours };
