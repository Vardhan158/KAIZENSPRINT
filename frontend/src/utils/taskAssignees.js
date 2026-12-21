export const getTaskAssigneeIds = (task) => {
  const assigned =
    Array.isArray(task?.assigneeIds) && task.assigneeIds.length
      ? task.assigneeIds
      : task?.assigneeId
        ? [task.assigneeId]
        : [];
  return [
    ...new Set(
      assigned
        .map((value) => String(value?._id || value?.id || value || ""))
        .filter(Boolean),
    ),
  ];
};

export const getTaskAssignees = (task, users = []) => {
  const byId = new Map(
    (Array.isArray(users) ? users : []).map((user) => [
      String(user?._id || user?.id || ""),
      user,
    ]),
  );
  const assigned =
    Array.isArray(task?.assigneeIds) && task.assigneeIds.length
      ? task.assigneeIds
      : task?.assigneeId
        ? [task.assigneeId]
        : [];
  const seen = new Set();
  return assigned
    .map((value) => {
      const id = String(value?._id || value?.id || value || "");
      if (!id || seen.has(id)) return null;
      seen.add(id);
      return typeof value === "object"
        ? { ...(byId.get(id) || {}), ...value }
        : byId.get(id) || { _id: id, name: id };
    })
    .filter(Boolean);
};
