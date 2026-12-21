const { getTaskAssigneeIds } = require("./taskAssigneeQuery");

const getTaskCompletionSummary = (
  task,
  assignedIds = getTaskAssigneeIds(task),
) => {
  const completionByAssignee = new Map(
    (task?.assigneeCompletions || []).map((completion) => [
      String(completion.user?._id || completion.user),
      Boolean(completion.completed),
    ]),
  );
  const completedCount = assignedIds.reduce(
    (count, id) => count + (completionByAssignee.get(String(id)) ? 1 : 0),
    0,
  );
  const recordedAssigneeCount = assignedIds.reduce(
    (count, id) => count + (completionByAssignee.has(String(id)) ? 1 : 0),
    0,
  );
  return {
    assignedCount: assignedIds.length,
    completedCount,
    recordedAssigneeCount,
    allCompleted:
      assignedIds.length > 0 && completedCount === assignedIds.length,
    hasCompletedAssignees: completedCount > 0,
  };
};

const getStatusFromTaskCompletions = (
  task,
  assignedIds = getTaskAssigneeIds(task),
) => {
  const summary = getTaskCompletionSummary(task, assignedIds);
  if (summary.allCompleted) return "done";
  if (summary.hasCompletedAssignees) return "in_progress";
  if (String(task?.status || "").toLowerCase() === "done") {
    return summary.recordedAssigneeCount === 0 ? "done" : "in_progress";
  }
  return task?.status || "todo";
};

module.exports = { getTaskCompletionSummary, getStatusFromTaskCompletions };
