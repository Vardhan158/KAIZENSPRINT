import { useState, useEffect } from "react";
import { X, Loader2 } from "lucide-react";
import SearchableMultiSelect from "../components/SearchableMultiSelect";
import { toast } from "../utils/toast";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000/api")
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/, "/api");

const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-1 focus:ring-[#2563EB] font-sans";
const labelClass =
  "block text-xs font-semibold text-[#0F172A] mb-1 font-sans";

function getRecordId(item) {
  if (!item) return "";
  if (typeof item === "string") return item;
  return String(item._id || item.id || "");
}

function isEligibleEmployee(user) {
  const role = String(user?.role || "").toLowerCase();
  const accountStatus = String(user?.accountStatus || "").toLowerCase();
  const status = String(user?.status || "").toLowerCase();
  return (
    ["employee", "admin"].includes(role) &&
    !user?.deletedAt &&
    !["inactive", "archived"].includes(accountStatus) &&
    !["inactive", "archived"].includes(status)
  );
}

function toDateInputValue(value) {
  if (!value) return "";
  const raw = String(value).trim();
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

export default function EditTaskModal({
  task,
  onClose,
  onUpdated,
  projects = [],
  sprints = [],
  users = [],
  tasks = [],
}) {
  const token = localStorage.getItem("token") || "";
  const [projectId, setProjectId] = useState(
    getRecordId(task?.projectId) || "",
  );
  const [sprintId, setSprintId] = useState(getRecordId(task?.sprintId) || "");
  const [parentTaskId, setParentTaskId] = useState(
    getRecordId(task?.parentTaskId) || "",
  );
  const [dependencies, setDependencies] = useState(task?.dependencies || "");
  const [type, setType] = useState(task?.type || "task");
  const [title, setTitle] = useState(task?.title || "");
  const [description, setDescription] = useState(task?.description || "");
  const [assigneeIds, setAssigneeIds] = useState(
    (task?.assigneeIds || []).map(getRecordId),
  );
  const [acceptanceCriteria, setAcceptanceCriteria] = useState(
    task?.acceptanceCriteria || "",
  );
  const [priority, setPriority] = useState(task?.priority || "medium");
  const [status, setStatus] = useState(task?.status || "todo");
  const [estimatedHours, setEstimatedHours] = useState(
    task?.estimatedHours ?? "",
  );
  const [startDate, setStartDate] = useState(
    toDateInputValue(task?.startDate),
  );
  const [dueDate, setDueDate] = useState(toDateInputValue(task?.dueDate));
  const [isBlocked, setIsBlocked] = useState(Boolean(task?.isBlocked));
  const [blockReason, setBlockReason] = useState(task?.blockReason || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [fetchedProjects, setFetchedProjects] = useState(projects);
  const [fetchedSprints, setFetchedSprints] = useState(sprints);
  const [fetchedUsers, setFetchedUsers] = useState(users);
  const [fetchedTasks, setFetchedTasks] = useState(tasks);

  useEffect(() => {
    let cancelled = false;
    async function loadDynamicContext() {
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};

        const requests = [];
        if (!projects.length) requests.push(fetch(`${API_BASE}/projects`, { headers }).then(r => r.ok ? r.json() : []));
        else requests.push(Promise.resolve(projects));

        if (!sprints.length) requests.push(fetch(`${API_BASE}/sprints`, { headers }).then(r => r.ok ? r.json() : []));
        else requests.push(Promise.resolve(sprints));

        if (!users.length) requests.push(fetch(`${API_BASE}/users`, { headers }).then(r => r.ok ? r.json() : []));
        else requests.push(Promise.resolve(users));

        if (!tasks.length) requests.push(fetch(`${API_BASE}/tasks`, { headers }).then(r => r.ok ? r.json() : []));
        else requests.push(Promise.resolve(tasks));

        const [pRes, sRes, uRes, tRes] = await Promise.all(requests);
        if (!cancelled) {
          setFetchedProjects(Array.isArray(pRes) ? pRes : []);
          setFetchedSprints(Array.isArray(sRes) ? sRes : []);
          setFetchedUsers(Array.isArray(uRes) ? uRes : []);
          setFetchedTasks(Array.isArray(tRes) ? tRes : []);
        }
      } catch (err) {
        console.warn("Could not fetch modal dynamic datasets:", err);
      }
    }
    loadDynamicContext();
    return () => { cancelled = true; };
  }, [projects, sprints, users, tasks, token]);

  const availableProjects = fetchedProjects;
  const eligibleSprints = fetchedSprints.filter((sprint) => {
    const sprintStatus = String(sprint.status || "").toLowerCase();
    const targetProjId = String(projectId);
    const primaryProjId = String(sprint.projectId?._id || sprint.projectId || "");
    const altProjIds = (Array.isArray(sprint.projectIds) ? sprint.projectIds : []).map(
      (p) => String(p?._id || p || "")
    );
    const matchesProject =
      !projectId || primaryProjId === targetProjId || altProjIds.includes(targetProjId);
    return ["planned", "active"].includes(sprintStatus) && matchesProject;
  });
  const selectedSprint = eligibleSprints.find(
    (sprint) => getRecordId(sprint) === String(sprintId),
  );
  const selectedProject = availableProjects.find(
    (project) => getRecordId(project) === String(projectId),
  );

  const eligibleParents = fetchedTasks.filter((t) => {
    const tType = String(t.type || "task").toLowerCase();
    const matchesProject =
      String(t.projectId?._id || t.projectId || "") === String(projectId) &&
      String(t._id) !== String(task?._id);
    return matchesProject && tType === "task";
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

  const rawSprintMembers =
    Array.isArray(selectedSprint?.members) && selectedSprint.members.length > 0
      ? selectedSprint.members
      : null;

  const sprintMemberIds = rawSprintMembers
    ? new Set(rawSprintMembers.map(getRecordId))
    : projectMemberIds;

  const eligibleAssignees = !projectId
    ? []
    : fetchedUsers.filter(
        (user) =>
          isEligibleEmployee(user) &&
          projectMemberIds.has(getRecordId(user)) &&
          (!selectedSprint || sprintMemberIds.has(getRecordId(user))),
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
    if (!sprintId) return "";
    if (startDate && dueDate && dueDate < startDate)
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

  const isFormValid =
    type === "subtask"
      ? Boolean(projectId && title.trim() && parentTaskId && (!isBlocked || blockReason.trim()))
      : Boolean(
          projectId &&
          title.trim() &&
          (!isBlocked || blockReason.trim()) &&
          (!sprintId ||
            (selectedSprint &&
              dueDate &&
              assigneeIds.length > 0 &&
              !dateValidationError)),
        );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");

    if (!isFormValid) {
      const msg =
        dateValidationError ||
        "Enter a task title, project, acceptance criteria, due date and valid estimated hours.";
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks/${task._id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          priority,
          type,
          status,
          projectId,
          sprintId: sprintId || null,
          parentTaskId: type === "subtask" ? parentTaskId || null : null,
          dependencies,
          assigneeIds,
          acceptanceCriteria: acceptanceCriteria.trim(),
          estimatedHours: estimatedHours === "" ? null : Number(estimatedHours),
          startDate: startDate || null,
          dueDate: dueDate || null,
          isBlocked,
          blockReason: isBlocked ? blockReason.trim() : "",
        }),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success("Task updated successfully!");
        if (onUpdated) await onUpdated();
        onClose();
      } else {
        const msg = data.error || "Failed to update task.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while updating task. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (!task) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative flex flex-col max-h-[90vh] w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
        {/* Fixed Header */}
        <div className="p-6 md:p-8 pb-4 border-b border-slate-200 shrink-0 flex items-center justify-between bg-white">
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">
              Edit Task ({task?.taskId})
            </h3>
            <p className="text-xs text-[#475569]">
              Update task attributes, assignment and estimates.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          onSubmit={handleSubmit}
          id="edit-task-form"
          className="flex flex-col flex-1 min-h-0"
        >
          <div className="p-6 md:p-8 space-y-5 overflow-y-auto flex-1">
            {error && (
              <div
                role="alert"
                className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Task Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className={inputClass}
                >
                  <option value="task">Task</option>
                  <option value="subtask">Subtask</option>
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

            {type === "subtask" && (
              <div>
                <label className={labelClass}>Parent Task *</label>
                <select
                  value={parentTaskId}
                  onChange={(e) => setParentTaskId(e.target.value)}
                  className={inputClass}
                  disabled={!projectId}
                  required
                >
                  <option value="">Select Parent Task</option>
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
                  {eligibleSprints.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} ({s.sprintId || s.sprintCode || s._id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Task Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className={inputClass}
                  placeholder="e.g. Implement OAuth login flow"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  Employees {sprintId ? "*" : "(Optional)"}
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
                  onChange={(event) => setPriority(event.target.value)}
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Status</label>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className={inputClass}
                >
                  <option value="backlog">Backlog</option>
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="review">In Review</option>
                  <option value="testing">Testing</option>
                  <option value="done">Done</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>
                  Estimated Hours (working time)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={estimatedHours}
                  onChange={(e) => setEstimatedHours(e.target.value)}
                  className={inputClass}
                  placeholder="Optional (e.g. 8)"
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Description</label>
              <textarea
                rows="3"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className={inputClass}
                placeholder="Detailed description of work..."
              />
            </div>

            <div>
              <label className={labelClass}>
                Acceptance Criteria {sprintId ? "*" : "(recommended)"}
              </label>
              <textarea
                rows="3"
                required={Boolean(sprintId)}
                value={acceptanceCriteria}
                onChange={(event) => setAcceptanceCriteria(event.target.value)}
                className={inputClass}
                placeholder="Define criteria for successful completion..."
              />
            </div>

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
              <p className="mt-1 text-[10px] text-slate-500">
                Choose a work item that must be completed first.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Start Date</label>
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
                  Due Date {sprintId ? "*" : "(Optional)"}
                </label>
                <input
                  type="date"
                  required={Boolean(sprintId)}
                  value={dueDate}
                  min={sprintStart || undefined}
                  max={sprintEnd || undefined}
                  onChange={(event) => setDueDate(event.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <label className="flex items-center space-x-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isBlocked}
                  onChange={(e) => setIsBlocked(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Mark as Blocked</span>
              </label>
              {isBlocked && (
                <div>
                  <label className={labelClass}>Blocker Reason *</label>
                  <input
                    type="text"
                    required={isBlocked}
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    className={inputClass}
                    placeholder="Describe what is blocking this work item..."
                  />
                </div>
              )}
            </div>

            {dateValidationError && (
              <p className="text-xs font-semibold text-rose-700" role="alert">
                {dateValidationError}
              </p>
            )}
          </div>

          {/* Fixed Footer */}
          <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 flex items-center justify-end gap-3 bg-white">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isFormValid || submitting}
              className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm flex items-center space-x-2 transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : null}
              <span>{submitting ? "Saving Changes…" : "Save Changes"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
