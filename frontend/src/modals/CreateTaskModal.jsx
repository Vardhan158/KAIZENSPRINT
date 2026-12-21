import { useState, useEffect } from "react";
import { CheckSquare, Loader2 } from "lucide-react";
import SearchableMultiSelect from "../components/SearchableMultiSelect";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";

const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";
const getId = (value) => String(value?._id || value?.id || value || "");
const toInputDate = (value) => {
  if (!value) return "";
  const iso = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : "";
};
const activeEmployee = (user) =>
  String(user?.role || "").toLowerCase() === "employee" &&
  !user?.deletedAt &&
  user?.isActive !== false &&
  ![user?.accountStatus, user?.status]
    .filter(Boolean)
    .some((value) =>
      ["inactive", "archived"].includes(String(value).toLowerCase()),
    );
const extractList = (payload) => {
  const records = Array.isArray(payload)
    ? payload
    : payload?.users ||
      payload?.projects ||
      payload?.sprints ||
      payload?.tasks ||
      payload?.data?.users ||
      payload?.data?.projects ||
      payload?.data?.sprints ||
      payload?.data?.tasks ||
      payload?.data;
  return Array.isArray(records) ? records : [];
};

export default function CreateTaskModal({
  projects = [],
  sprints = [],
  users = [],
  token,
  onClose,
  onCreated,
  fixedProjectId = "",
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
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => null),
      fetch(`${API_BASE}/projects`, { headers })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => null),
      fetch(`${API_BASE}/sprints`, { headers })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => null),
      fetch(`${API_BASE}/tasks`, { headers })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => null),
    ]).then(([uData, pData, sData, tData]) => {
      if (cancelled) return;
      if (uData) setFetchedUsers(extractList(uData));
      if (pData) setFetchedProjects(extractList(pData));
      if (sData) setFetchedSprints(extractList(sData));
      if (tData) setFetchedTasks(extractList(tData));
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const [title, setTitle] = useState("");
  const [type, setType] = useState("task");
  const [sprintId, setSprintId] = useState("");
  const [projectId, setProjectId] = useState(fixedProjectId || "");
  const [parentTaskId, setParentTaskId] = useState("");
  const [dependencies, setDependencies] = useState("");
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [description, setDescription] = useState("");
  const [acceptanceCriteria, setAcceptanceCriteria] = useState("");
  const [priority, setPriority] = useState("high");
  const [status, setStatus] = useState("todo");
  const [storyPoints, setStoryPoints] = useState("");
  const [estimatedHours, setEstimatedHours] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Automatically preselect and lock project if fixedProjectId or single project
  useEffect(() => {
    if (fixedProjectId && projectId !== fixedProjectId) {
      setProjectId(fixedProjectId);
    } else if (!projectId && fetchedProjects.length === 1) {
      setProjectId(getId(fetchedProjects[0]));
    }
  }, [fixedProjectId, fetchedProjects, projectId]);

  const selectedSprint = fetchedSprints.find(
    (sprint) => getId(sprint) === sprintId,
  );
  const availableSprints = fetchedSprints.filter((sprint) => {
    const sprintStatus = String(sprint.status || "").toLowerCase();
    const matchesProject =
      !projectId ||
      String(sprint.projectId?._id || sprint.projectId || "") ===
        String(projectId);
    return (
      ["planned", "active"].includes(sprintStatus) &&
      (type === "epic" || matchesProject)
    );
  });
  const availableProjects = fetchedProjects;
  const selectedProject = availableProjects.find(
    (project) => getId(project) === projectId,
  );

  const eligibleParents = fetchedTasks.filter((t) => {
    const tType = String(t.type || "").toLowerCase();
    const matchesProject =
      String(t.projectId?._id || t.projectId || "") === String(projectId);
    if (!matchesProject) return false;
    if (type === "subtask") {
      return tType === "task";
    }
    return ["epic", "story", "task"].includes(tType);
  });
  const availableDependencies = fetchedTasks.filter(
    (t) =>
      getId(t) !== "" &&
      String(t.projectId?._id || t.projectId || "") === String(projectId),
  );

  const projectMemberIds = new Set(
    [
      ...(Array.isArray(selectedProject?.members)
        ? selectedProject.members
        : []),
      ...(selectedProject?.lead ? [selectedProject.lead] : []),
    ].map(getId),
  );
  const sprintMemberIds = new Set(
    (Array.isArray(selectedSprint?.members) ? selectedSprint.members : []).map(
      getId,
    ),
  );

  const eligibleAssignees = !projectId
    ? []
    : fetchedUsers.filter(
        (user) =>
          activeEmployee(user) &&
          projectMemberIds.has(getId(user)) &&
          (type === "epic" ||
            !selectedSprint ||
            sprintMemberIds.has(getId(user))),
      );

  const assigneeOptions = eligibleAssignees.map((u) => ({
    id: u._id,
    title: u.name,
    subtitle: u.designation || "",
  }));

  const sprintStart = toInputDate(selectedSprint?.startDate);
  const sprintEnd = toInputDate(selectedSprint?.endDate);
  const dateValidationError = (() => {
    if (type === "epic")
      return startDate && dueDate && dueDate < startDate
        ? "Target date must be on or after the planned start date."
        : "";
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

  const formValid =
    type === "epic"
      ? Boolean(projectId && title.trim() && assigneeIds.length === 1)
      : type === "subtask"
        ? Boolean(projectId && title.trim() && parentTaskId)
        : Boolean(
            projectId &&
            title.trim() &&
            (type !== "story" || acceptanceCriteria.trim()) &&
            (!sprintId ||
              (selectedSprint &&
                dueDate &&
                assigneeIds.length > 0 &&
                assigneeIds.every((id) =>
                  eligibleAssignees.some((user) => getId(user) === id),
                ) &&
                !dateValidationError)),
          );

  const handleSprintChange = (nextSprintId) => {
    setSprintId(nextSprintId);
    const nextSprint = fetchedSprints.find(
      (sprint) => getId(sprint) === nextSprintId,
    );
    if (nextSprint?.projectId && !projectId) {
      setProjectId(getId(nextSprint.projectId));
      setParentTaskId("");
    }
    setError("");
  };

  const handleProjectChange = (nextProjectId) => {
    setProjectId(nextProjectId);
    setParentTaskId("");
    setAssigneeIds([]);
    setError("");
  };

  useEffect(() => {
    setAssigneeIds((current) =>
      current.filter((id) =>
        eligibleAssignees.some((user) => getId(user) === id),
      ),
    );
  }, [projectId, sprintId, fetchedUsers, fetchedProjects, fetchedSprints]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");

    if (!formValid) {
      const msg =
        dateValidationError ||
        (type === "epic"
          ? "Enter an epic title and select a project."
          : "Enter a task title, project, acceptance criteria, due date and valid estimated hours.");
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          type,
          projectId,
          ...(type !== "epic" && sprintId ? { sprintId } : {}),
          parentTaskId: parentTaskId || null,
          dependencies,
          assigneeIds,
          description: description.trim(),
          acceptanceCriteria: acceptanceCriteria.trim(),
          priority,
          status: type === "epic" ? status : "todo",
          storyPoints: storyPoints === "" ? null : Number(storyPoints),
          estimatedHours: estimatedHours === "" ? null : Number(estimatedHours),
          startDate: startDate || null,
          dueDate: dueDate || null,
        }),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success(
          type === "epic"
            ? "Epic created successfully!"
            : "Task created successfully!",
        );
        if (onCreated) await onCreated();
        onClose();
      } else {
        const msg = data.error || "Failed to create item.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while creating item. Please try again.";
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
              {type === "epic" ? "Create Epic" : "Create Task"}
            </h3>
            <p className="text-xs text-[#475569]">
              {type === "epic"
                ? "Create a high-level epic initiative within the project."
                : "Create a new task, story or bug with assigned sprint and team members."}
            </p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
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
                  disabled={Boolean(fixedProjectId)}
                  onChange={(e) => handleProjectChange(e.target.value)}
                  className={`${inputClass} ${fixedProjectId ? "opacity-60 cursor-not-allowed bg-slate-100" : ""}`}
                  title={
                    fixedProjectId
                      ? "Project is preselected and locked for this view."
                      : undefined
                  }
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
              {type !== "epic" && (
                <div>
                  <label className={labelClass}>Sprint (Optional)</label>
                  <select
                    value={sprintId}
                    onChange={(e) => handleSprintChange(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">No Sprint — Product Backlog</option>
                    {availableSprints.map((sprint) => (
                      <option key={sprint._id} value={sprint._id}>
                        {sprint.name} (
                        {sprint.sprintId || sprint.sprintCode || sprint._id})
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                  placeholder={
                    type === "epic"
                      ? "e.g. Core Authentication Engine Epic"
                      : "e.g. Implement OAuth login flow"
                  }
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
              {type === "epic" && (
                <div>
                  <label className={labelClass}>Epic Status</label>
                  <select
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                    className={inputClass}
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="done">Done</option>
                  </select>
                </div>
              )}
            </div>

            {type !== "epic" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                    step="0.5"
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(e.target.value)}
                    className={inputClass}
                    placeholder="Optional"
                  />
                </div>
              </div>
            )}

            <div>
              <label className={labelClass}>Description</label>
              <textarea
                rows="3"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputClass}
                placeholder="Detailed description of work..."
              />
            </div>

            {type !== "epic" && (
              <div>
                <label className={labelClass}>
                  Acceptance Criteria{" "}
                  {type === "story" || sprintId ? "*" : "(recommended)"}
                </label>
                <textarea
                  rows="3"
                  required={type === "story" || Boolean(sprintId)}
                  value={acceptanceCriteria}
                  onChange={(e) => setAcceptanceCriteria(e.target.value)}
                  className={inputClass}
                  placeholder="Define criteria for successful completion..."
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
                <p className="mt-1 text-[10px] text-slate-500">
                  Choose a work item that must be completed first.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>
                  {type === "epic" ? "Planned Start" : "Start Date"}
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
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
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputClass}
                />
              </div>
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
              disabled={!formValid || submitting}
              className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm flex items-center space-x-2 transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <CheckSquare className="h-4 w-4 shrink-0" />
              )}
              <span>
                {submitting
                  ? type === "epic"
                    ? "Creating Epic…"
                    : "Creating Task…"
                  : type === "epic"
                    ? "Create Epic"
                    : "Create Task"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
