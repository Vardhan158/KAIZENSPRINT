import { useState, useEffect } from "react";
import { CheckSquare } from "lucide-react";
import SearchableMultiSelect from "../components/SearchableMultiSelect";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";
import { getTaskAssigneeIds } from "../utils/taskAssignees";

const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";
const toDateInputValue = (value) => {
  const raw = String(value || "").trim();
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : "";
};
const isEligibleEmployee = (user) =>
  String(user?.role || "").toLowerCase() === "employee" &&
  !user?.deletedAt &&
  user?.isActive !== false &&
  ![user?.accountStatus, user?.status]
    .filter(Boolean)
    .some((value) =>
      ["inactive", "archived"].includes(String(value).toLowerCase()),
    );
const getRecordId = (value) => String(value?._id || value?.id || value || "");

export default function EditTaskModal({
  task,
  projects = [],
  sprints = [],
  users = [],
  token,
  onClose,
  onUpdated,
}) {
  const [fetchedUsers, setFetchedUsers] = useState(
    Array.isArray(users) ? users : [],
  );
  const [fetchedProjects, setFetchedProjects] = useState(
    Array.isArray(projects) ? projects : [],
  );
  const [fetchedSprints, setFetchedSprints] = useState(
    Array.isArray(sprints) ? sprints : [],
  );
  const [fetchedTasks, setFetchedTasks] = useState([]);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API_BASE}/users`, { headers })
        .then((r) => r.json())
        .catch(() => []),
      fetch(`${API_BASE}/projects`, { headers })
        .then((r) => r.json())
        .catch(() => []),
      fetch(`${API_BASE}/sprints`, { headers })
        .then((r) => r.json())
        .catch(() => []),
      fetch(`${API_BASE}/tasks`, { headers })
        .then((r) => r.json())
        .catch(() => []),
    ]).then(([uData, pData, sData, tData]) => {
      if (cancelled) return;
      const userList = Array.isArray(uData) ? uData : uData?.users || [];
      if (Array.isArray(userList)) setFetchedUsers(userList);
      if (Array.isArray(pData)) setFetchedProjects(pData);
      if (Array.isArray(sData)) setFetchedSprints(sData);
      if (Array.isArray(tData)) setFetchedTasks(tData);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const [title, setTitle] = useState(task?.title || "");
  const [type, setType] = useState(task?.type || "task");
  const [projectId, setProjectId] = useState(
    task?.projectId?._id || task?.projectId || "",
  );
  const [sprintId, setSprintId] = useState(
    task?.sprintId?._id || task?.sprintId || "",
  );
  const [parentTaskId, setParentTaskId] = useState(
    task?.parentTaskId?._id || task?.parentTaskId || "",
  );
  const [dependencies, setDependencies] = useState(task?.dependencies || "");
  const [assigneeIds, setAssigneeIds] = useState(() =>
    getTaskAssigneeIds(task),
  );
  const [description, setDescription] = useState(task?.description || "");
  const [acceptanceCriteria, setAcceptanceCriteria] = useState(
    task?.acceptanceCriteria || "",
  );
  const [priority, setPriority] = useState(task?.priority || "high");
  const [storyPoints, setStoryPoints] = useState(task?.storyPoints ?? "");
  const [estimatedHours, setEstimatedHours] = useState(
    task?.estimatedHours ?? "",
  );
  const [startDate, setStartDate] = useState(toDateInputValue(task?.startDate));
  const [dueDate, setDueDate] = useState(toDateInputValue(task?.dueDate));
  const [status, setStatus] = useState(task?.status || "todo");
  const [isBlocked, setIsBlocked] = useState(Boolean(task?.isBlocked));
  const [blockReason, setBlockReason] = useState(task?.blockReason || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const eligibleSprints = fetchedSprints.filter((sprint) =>
    ["planned", "active"].includes(String(sprint.status || "").toLowerCase()),
  );
  const selectedSprint = eligibleSprints.find(
    (sprint) => getRecordId(sprint) === String(sprintId),
  );
  const availableProjects = fetchedProjects;
  const selectedProject = availableProjects.find(
    (project) => getRecordId(project) === String(projectId),
  );

  const eligibleParents = fetchedTasks.filter((t) => {
    const tType = String(t.type || "").toLowerCase();
    const matchesProject =
      String(t.projectId?._id || t.projectId || "") === String(projectId) &&
      String(t._id) !== String(task?._id);
    if (!matchesProject) return false;
    if (type === "subtask") {
      return tType === "task";
    }
    return ["epic", "story", "task"].includes(tType);
  });
  const availableDependencies = fetchedTasks.filter(
    (t) =>
      String(t.projectId?._id || t.projectId || "") === String(projectId) &&
      String(t._id) !== String(task?._id),
  );

  const projectMemberIds = new Set(
    [
      ...(Array.isArray(selectedProject?.members)
        ? selectedProject.members
        : []),
      ...(selectedProject?.lead ? [selectedProject.lead] : []),
    ].map(getRecordId),
  );
  const sprintMemberIds = new Set(
    (Array.isArray(selectedSprint?.members) ? selectedSprint.members : []).map(
      getRecordId,
    ),
  );
  const eligibleAssignees = !projectId
    ? []
    : fetchedUsers.filter(
        (user) =>
          isEligibleEmployee(user) &&
          projectMemberIds.has(getRecordId(user)) &&
          (type === "epic" ||
            !selectedSprint ||
            sprintMemberIds.has(getRecordId(user))),
      );

  const handleProjectChange = (nextProjectId) => {
    if (String(nextProjectId) !== String(projectId)) {
      setParentTaskId("");
      setAssigneeIds([]);
    }
    setProjectId(nextProjectId);
  };

  const handleSprintChange = (event) => {
    const nextSprintId = event.target.value;
    const nextSprint = eligibleSprints.find(
      (sprint) => getRecordId(sprint) === String(nextSprintId),
    );
    if (nextSprint?.projectId && !projectId) {
      setProjectId(getRecordId(nextSprint.projectId));
      setParentTaskId("");
    }
    setSprintId(nextSprintId);
  };

  const assigneeOptions = eligibleAssignees.map((u) => ({
    id: u._id,
    title: u.name,
    subtitle: u.designation || "",
  }));
  const sprintStart = toDateInputValue(selectedSprint?.startDate);
  const sprintEnd = toDateInputValue(selectedSprint?.endDate);
  const dateValidationError = (() => {
    if (type === "epic" || !sprintId) return "";
    if (startDate && dueDate && startDate > dueDate)
      return "Due date must be on or after the start date.";
    if (!selectedSprint) return "";
    if (!sprintStart || !sprintEnd)
      return "The selected sprint does not have a valid date range.";
    if (startDate && (startDate < sprintStart || startDate > sprintEnd))
      return "Start date must fall within the selected sprint timeline.";
    if (dueDate && (dueDate < sprintStart || dueDate > sprintEnd))
      return "Due date must fall within the selected sprint timeline.";
    return "";
  })();

  const editFormValid =
    type === "epic"
      ? Boolean(title.trim() && projectId && assigneeIds.length === 1)
      : type === "subtask"
        ? Boolean(title.trim() && projectId && parentTaskId)
        : sprintId
          ? Boolean(
              title.trim() &&
              projectId &&
              availableProjects.some(
                (project) => getRecordId(project) === String(projectId),
              ) &&
              sprintId &&
              selectedSprint &&
              (type !== "story" || acceptanceCriteria.trim()) &&
              dueDate &&
              assigneeIds.length > 0 &&
              !dateValidationError &&
              assigneeIds.every((id) =>
                eligibleAssignees.some(
                  (user) => getRecordId(user) === String(id),
                ),
              ) &&
              (type === "epic" || !isBlocked || blockReason.trim()),
            )
          : Boolean(
              title.trim() &&
              projectId &&
              (type !== "story" || acceptanceCriteria.trim()) &&
              (type === "epic" || !isBlocked || blockReason.trim()),
            );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");

    if (!editFormValid) {
      const msg =
        dateValidationError ||
        (type === "epic"
          ? "Enter an epic title and select a project."
          : "Complete all required fields, including the sprint, project, and at least one eligible employee.");
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks/${task._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          type,
          projectId,
          sprintId: type === "epic" ? null : sprintId || null,
          parentTaskId: parentTaskId || null,
          dependencies,
          assigneeIds,
          description: description.trim(),
          acceptanceCriteria: type === "epic" ? "" : acceptanceCriteria.trim(),
          priority,
          storyPoints:
            type === "epic"
              ? 0
              : storyPoints === ""
                ? null
                : Number(storyPoints),
          estimatedHours:
            type === "epic"
              ? 0
              : estimatedHours === ""
                ? null
                : Number(estimatedHours),
          startDate: startDate || "",
          dueDate,
          status,
          isBlocked,
          blockReason,
        }),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success(
          type === "epic"
            ? "Epic updated successfully!"
            : "Task updated successfully!",
          "Changes persisted securely.",
        );
        if (onUpdated) await onUpdated(data);
        onClose();
      } else {
        const msg = data.error || "Failed to update item.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while updating item. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative flex flex-col max-h-[90vh] w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
        {/* Fixed Header */}
        <div className="p-6 md:p-8 pb-4 border-b border-slate-200 shrink-0 flex items-center gap-3 bg-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <CheckSquare className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">
              {type === "epic"
                ? `Edit Epic (${task?.epicCode || task?.taskId})`
                : `Edit Task (${task?.taskId})`}
            </h3>
            <p className="text-xs text-[#475569]">
              {type === "epic"
                ? "Update epic attributes and metadata."
                : "Update task attributes, assignment, status, and acceptance criteria."}
            </p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            id="edit-task-form"
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Task Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className={inputClass}
                >
                  <option value="task">Task</option>
                  <option value="story">User Story</option>
                  <option value="bug">Bug</option>
                  <option value="epic">Epic</option>
                  <option value="subtask">Subtask</option>
                  <option value="improvement">Improvement</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Project *</label>
                <select
                  required
                  value={projectId}
                  onChange={(e) => handleProjectChange(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select project...</option>
                  {availableProjects.map((project) => (
                    <option key={project._id} value={project._id}>
                      {project.name} ({project.key})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {type !== "epic" && (
              <div>
                <label className={labelClass}>
                  {type === "subtask"
                    ? "Parent Task *"
                    : "Parent Work Item (Optional)"}
                </label>
                <select
                  value={parentTaskId}
                  onChange={(e) => setParentTaskId(e.target.value)}
                  className={inputClass}
                  disabled={!projectId}
                  required={type === "subtask"}
                >
                  <option value="">
                    {type === "subtask"
                      ? "Select Parent Task"
                      : "No Parent Epic"}
                  </option>
                  {eligibleParents.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.taskId}: {item.title}
                    </option>
                  ))}
                </select>
                {!projectId && (
                  <p className="mt-1 text-[10px] text-amber-700">
                    Select a project first to load eligible parents.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Sprint (Optional)</label>
                <select
                  value={sprintId}
                  onChange={handleSprintChange}
                  className={inputClass}
                >
                  <option value="">No Sprint — Product Backlog</option>
                  {eligibleSprints.map((sprint) => (
                    <option key={sprint._id} value={sprint._id}>
                      {sprint.name} ·{" "}
                      {String(sprint.status || "").toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>
                  {type === "epic" ? "Epic Title *" : "Task Title *"}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  {type === "epic"
                    ? "Epic Owner *"
                    : `Employees ${sprintId ? "*" : "(Optional)"}`}
                  {!projectId && (
                    <span className="text-amber-600 font-normal ml-1">
                      (Select project first)
                    </span>
                  )}
                </label>
                <SearchableMultiSelect
                  options={assigneeOptions}
                  values={assigneeIds}
                  onChange={setAssigneeIds}
                  placeholder="Search team members"
                  disabled={!projectId}
                />
              </div>

              <div>
                <label className={labelClass}>Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className={inputClass}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>

            <div className="max-w-xs">
              <label className={labelClass}>Status</label>
              {type === "epic" ? (
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className={inputClass}
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="done">Done</option>
                  <option value="archived">Archived</option>
                </select>
              ) : (
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className={inputClass}
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="review">Review</option>
                  <option value="testing">Testing</option>
                  <option
                    value="done"
                    disabled={
                      task?.status !== "done" &&
                      !(
                        assigneeIds.length > 0 &&
                        assigneeIds.every((id) =>
                          (task?.assigneeCompletions || []).some(
                            (completion) =>
                              String(
                                completion.user?._id || completion.user,
                              ) === String(id) && completion.completed,
                          ),
                        )
                      )
                    }
                  >
                    Done (all employees complete)
                  </option>
                </select>
              )}
            </div>
            {type !== "epic" && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                  <input
                    type="checkbox"
                    checked={isBlocked}
                    onChange={(event) => setIsBlocked(event.target.checked)}
                  />{" "}
                  Mark task as blocked
                </label>
                {isBlocked && (
                  <label className="block">
                    <span className={labelClass}>Blocker reason *</span>
                    <textarea
                      required
                      value={blockReason}
                      onChange={(event) => setBlockReason(event.target.value)}
                      rows={2}
                      className={inputClass}
                      placeholder="What is preventing progress?"
                    />
                  </label>
                )}
              </div>
            )}

            <div>
              <label className={labelClass}>Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputClass}
              />
            </div>

            {type !== "epic" && (
              <div>
                <label className={labelClass}>
                  Acceptance Criteria{" "}
                  {type === "story" || sprintId ? "*" : "(recommended)"}
                </label>
                <textarea
                  rows={3}
                  required={type === "story" || Boolean(sprintId)}
                  value={acceptanceCriteria}
                  onChange={(e) => setAcceptanceCriteria(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            {type !== "epic" && (
              <div>
                <label className={labelClass}>Depends On</label>
                <select
                  value={dependencies}
                  onChange={(event) => setDependencies(event.target.value)}
                  className={inputClass}
                >
                  <option value="">No dependency</option>
                  {availableDependencies.map((item) => (
                    <option key={item._id} value={item.taskId}>
                      {item.taskId} · {item.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {type !== "epic" && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>
                    Story Points (relative complexity)
                  </label>
                  <select
                    value={storyPoints}
                    onChange={(e) => setStoryPoints(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Not set</option>
                    {[1, 2, 3, 5, 8, 13, 21].map((pts) => (
                      <option key={pts} value={pts}>
                        {pts} Points
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={labelClass}>
                    Estimated Hours (working time)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.25"
                    value={estimatedHours}
                    onChange={(event) => setEstimatedHours(event.target.value)}
                    className={inputClass}
                    placeholder="Optional"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  {type === "epic" ? "Planned Start" : "Start Date"}
                </label>
                <input
                  type="date"
                  value={startDate}
                  min={sprintStart || undefined}
                  max={sprintEnd || undefined}
                  onChange={(event) => setStartDate(event.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>
                  {type === "epic"
                    ? "Target Date"
                    : `Due Date ${sprintId ? "*" : "(Optional)"}`}
                </label>
                <input
                  type="date"
                  required={Boolean(sprintId)}
                  value={dueDate}
                  min={sprintStart || undefined}
                  max={sprintEnd || undefined}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
            {dateValidationError && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {dateValidationError}
              </p>
            )}
          </form>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 flex items-center justify-end gap-3 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="edit-task-form"
            disabled={submitting || !editFormValid}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
