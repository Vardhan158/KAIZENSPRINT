import { useMemo, useState, useEffect } from "react";
import {
  Activity,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Layers,
  ListTodo,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Crown,
  BookOpen,
  CheckSquare,
  Bug,
  GitCommit,
  Sparkles,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import EditTaskModal from "../modals/EditTaskModal";
import CreateTaskModal from "../modals/CreateTaskModal";
import ConfirmModal from "../modals/ConfirmModal";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";
import { getTaskAssigneeIds, getTaskAssignees } from "../utils/taskAssignees";

const taskStatuses = [
  "backlog",
  "todo",
  "in_progress",
  "review",
  "testing",
  "done",
];
const statusLabels = {
  backlog: "Backlog",
  todo: "To Do",
  in_progress: "In Progress",
  review: "In Review",
  testing: "Testing",
  done: "Completed",
};
const priorityColors = {
  low: "bg-slate-100 text-slate-700 border-slate-200",
  medium: "bg-blue-50 text-blue-700 border-blue-200",
  high: "bg-amber-50 text-amber-700 border-amber-200",
  urgent: "bg-orange-50 text-orange-700 border-orange-200",
  critical: "bg-rose-50 text-rose-700 border-rose-200",
};

const issueTypeConfig = {
  epic: {
    label: "Epic",
    icon: Crown,
    style: "border-purple-200 bg-purple-50 text-purple-700",
  },
  story: {
    label: "Story",
    icon: BookOpen,
    style: "border-blue-200 bg-blue-50 text-blue-700",
  },
  task: {
    label: "Task",
    icon: CheckSquare,
    style: "border-slate-200 bg-slate-50 text-slate-700",
  },
  bug: {
    label: "Bug",
    icon: Bug,
    style: "border-rose-200 bg-rose-50 text-rose-700",
  },
  subtask: {
    label: "Subtask",
    icon: GitCommit,
    style: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  improvement: {
    label: "Improvement",
    icon: Sparkles,
    style: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
};

const getId = (value) => String(value?._id || value?.id || value || "");
const formatLabel = (value) =>
  String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function TaskBacklogView({
  tasks = [],
  users = [],
  projects = [],
  sprints = [],
  token,
  fetchAllData,
  currentUser,
  onCreateTask,
  fixedProjectId = "",
  loading = false,
}) {
  const [search, setSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState(
    fixedProjectId || "all",
  );
  const [selectedSprint, setSelectedSprint] = useState("all");
  const [selectedEpic, setSelectedEpic] = useState("all");
  const [selectedPriority, setSelectedPriority] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedAssignee, setSelectedAssignee] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkAssignee, setBulkAssignee] = useState("");
  const [sortBy, setSortBy] = useState("order");

  const location = useLocation();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const type = params.get("type");
    if (type) {
      setFilterType(type);
    } else {
      setFilterType("all");
    }
  }, [location.search]);

  useEffect(() => {
    if (fixedProjectId) {
      setSelectedProject(fixedProjectId);
    }
  }, [fixedProjectId]);

  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeSprints = Array.isArray(sprints) ? sprints : [];
  const isAdmin = ["admin"].includes(
    String(currentUser?.role || "").toLowerCase(),
  );
  const projectSprints =
    selectedProject === "all"
      ? safeSprints
      : safeSprints.filter(
          (sprint) => getId(sprint.projectId) === selectedProject,
        );
  const isTaskLocked = (task) => {
    const sprint =
      safeSprints.find((item) => getId(item) === getId(task?.sprintId)) ||
      task?.sprintId;
    return String(sprint?.status || "").toLowerCase() === "completed";
  };

  const statusCounts = useMemo(() => {
    const counts = Object.fromEntries(
      taskStatuses.map((status) => [status, 0]),
    );
    safeTasks.forEach((task) => {
      const status = String(task.status || "todo").toLowerCase();
      if (Object.hasOwn(counts, status)) counts[status] += 1;
    });
    return counts;
  }, [safeTasks]);

  const summaryCards = [
    {
      label: "Total Tasks",
      value: safeTasks.length,
      icon: Layers,
      style: "text-blue-600 bg-blue-50",
    },
    {
      label: "To Do",
      value: statusCounts.todo + statusCounts.backlog,
      icon: ListTodo,
      style: "text-slate-600 bg-slate-100",
    },
    {
      label: "In Progress",
      value: statusCounts.in_progress + statusCounts.testing,
      icon: Activity,
      style: "text-indigo-600 bg-indigo-50",
    },
    {
      label: "In Review",
      value: statusCounts.review,
      icon: Clock3,
      style: "text-amber-600 bg-amber-50",
    },
    {
      label: "Completed",
      value: statusCounts.done,
      icon: CheckCircle2,
      style: "text-emerald-600 bg-emerald-50",
    },
  ];

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return safeTasks.filter((task) => {
      const projectId = getId(task.projectId);
      const sprintId = getId(task.sprintId);
      const assigneeIds = getTaskAssigneeIds(task);
      const assigneeNames = getTaskAssignees(task, safeUsers).map(
        (user) => user.name,
      );
      const haystack = [
        task.title,
        task.taskId,
        task.epicCode,
        task.description,
        task.projectId?.name,
        task.sprintId?.name,
        ...assigneeNames,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return (
        (!query || haystack.includes(query)) &&
        (selectedProject === "all" || projectId === selectedProject) &&
        (selectedSprint === "all" ||
          (selectedSprint === "unscheduled"
            ? !sprintId
            : sprintId === selectedSprint)) &&
        (selectedEpic === "all" || getId(task.parentTaskId) === selectedEpic) &&
        (selectedPriority === "all" ||
          String(task.priority || "").toLowerCase() === selectedPriority) &&
        (selectedStatus === "all" ||
          (selectedStatus === "blocked"
            ? Boolean(task.isBlocked)
            : String(task.status || "").toLowerCase() === selectedStatus)) &&
        (selectedAssignee === "all" ||
          (selectedAssignee === "unassigned"
            ? assigneeIds.length === 0
            : assigneeIds.includes(selectedAssignee))) &&
        (filterType === "all" || task.type === filterType)
      );
    });
  }, [
    safeTasks,
    search,
    selectedProject,
    selectedSprint,
    selectedEpic,
    selectedPriority,
    selectedStatus,
    selectedAssignee,
    filterType,
  ]);
  const sortedFilteredTasks = [...filteredTasks].sort((a, b) =>
    sortBy === "title"
      ? String(a.title || "").localeCompare(String(b.title || ""))
      : sortBy === "priority"
        ? String(a.priority || "").localeCompare(String(b.priority || ""))
        : sortBy === "dueDate"
          ? String(a.dueDate || "9999").localeCompare(
              String(b.dueDate || "9999"),
            )
          : (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0),
  );

  const handleProjectChange = (event) => {
    setSelectedProject(event.target.value);
    setSelectedSprint("all");
  };

  const moveTask = async (task, direction) => {
    const scoped = safeTasks
      .filter(
        (item) =>
          getId(item.projectId) === getId(task.projectId) &&
          getId(item.sprintId) === getId(task.sprintId),
      )
      .sort(
        (a, b) => (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0),
      );
    const index = scoped.findIndex((item) => getId(item) === getId(task));
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= scoped.length) return;
    [scoped[index], scoped[nextIndex]] = [scoped[nextIndex], scoped[index]];
    const response = await fetch(`${API_BASE}/tasks/reorder`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ taskIds: scoped.map(getId) }),
    });
    const payload = await response.json();
    if (!response.ok)
      return toast.error(payload.error || "Unable to reorder backlog items.");
    await fetchAllData?.();
  };

  const applyBulkUpdate = async () => {
    const updates = {
      ...(bulkStatus ? { status: bulkStatus } : {}),
      ...(bulkAssignee
        ? { assigneeId: bulkAssignee === "unassigned" ? null : bulkAssignee }
        : {}),
    };
    if (!Object.keys(updates).length || !selectedTaskIds.length) return;
    const response = await fetch(`${API_BASE}/tasks/bulk-update`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ taskIds: selectedTaskIds, updates }),
    });
    const payload = await response.json();
    if (!response.ok)
      return toast.error(payload.error || "Unable to update selected tasks.");
    toast.success(`${payload.updatedCount} tasks updated.`);
    setSelectedTaskIds([]);
    setBulkStatus("");
    setBulkAssignee("");
    await fetchAllData?.();
  };

  const handleDeleteTask = async () => {
    if (!deletingTask) return;
    if (isTaskLocked(deletingTask)) {
      setDeletingTask(null);
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`${API_BASE}/tasks/${deletingTask._id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        toast.success(`Task ${deletingTask.taskId} deleted successfully.`);
        setDeletingTask(null);
        if (fetchAllData) await fetchAllData();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to delete task.");
      }
    } catch {
      toast.error("Failed to delete task.");
    } finally {
      setDeleting(false);
    }
  };

  const selectClass =
    "min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-[#334155] outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";
  const empty = safeTasks.length === 0;

  return (
    <div className="space-y-5 font-sans">
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="mb-1 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#2563EB]">
            <Layers className="h-4 w-4" /> Workspace
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Task Management
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Track work across projects, sprints and teams.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              if (onCreateTask) onCreateTask();
              setShowTaskModal(true);
            }}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#4F46E5] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-blue-200 transition hover:-translate-y-0.5 hover:shadow-lg cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Create Task
          </button>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.label}
              className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md sm:p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-[#64748B]">
                  {card.label}
                </span>
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.style}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold tracking-tight text-[#0F172A]">
                {card.value}
              </div>
            </article>
          );
        })}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <label className="relative sm:col-span-2 xl:col-span-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tasks, projects..."
              className={`${selectClass} w-full pl-9`}
              aria-label="Search tasks"
            />
          </label>
          <select
            className={`${selectClass} ${fixedProjectId ? "opacity-70 bg-slate-100 cursor-not-allowed" : ""}`}
            value={selectedProject}
            disabled={Boolean(fixedProjectId)}
            onChange={handleProjectChange}
            aria-label="Filter by project"
          >
            <option value="all">All Projects</option>
            {safeProjects.map((project) => (
              <option key={project._id} value={getId(project)}>
                {project.name}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={selectedSprint}
            onChange={(event) => setSelectedSprint(event.target.value)}
            aria-label="Filter by sprint"
          >
            <option value="all">All Sprints</option>
            <option value="unscheduled">Unscheduled / Backlog</option>
            {projectSprints.map((sprint) => (
              <option key={sprint._id} value={getId(sprint)}>
                {sprint.name}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={selectedEpic}
            onChange={(event) => setSelectedEpic(event.target.value)}
            aria-label="Filter by parent epic"
          >
            <option value="all">All Epics</option>
            {safeTasks
              .filter(
                (task) =>
                  String(task.type || "").toLowerCase() === "epic" &&
                  (selectedProject === "all" ||
                    getId(task.projectId) === selectedProject),
              )
              .map((epic) => (
                <option key={epic._id} value={getId(epic)}>
                  {epic.epicCode || epic.taskId} · {epic.title}
                </option>
              ))}
          </select>
          <select
            className={selectClass}
            value={selectedPriority}
            onChange={(event) => setSelectedPriority(event.target.value)}
            aria-label="Filter by priority"
          >
            <option value="all">All Priorities</option>
            {[
              ...new Set(
                safeTasks
                  .map((task) => String(task.priority || "").toLowerCase())
                  .filter(Boolean),
              ),
            ]
              .sort()
              .map((priority) => (
                <option key={priority} value={priority}>
                  {formatLabel(priority)}
                </option>
              ))}
          </select>
          <select
            className={selectClass}
            value={selectedStatus}
            onChange={(event) => setSelectedStatus(event.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            {taskStatuses
              .filter((status) =>
                safeTasks.some(
                  (task) =>
                    String(task.status || "todo").toLowerCase() === status,
                ),
              )
              .map((status) => (
                <option key={status} value={status}>
                  {statusLabels[status]}
                </option>
              ))}
            <option value="blocked">Blocked</option>
          </select>
          <select
            className={selectClass}
            value={selectedAssignee}
            onChange={(event) => setSelectedAssignee(event.target.value)}
            aria-label="Filter by assignee"
          >
            <option value="all">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {safeUsers.map((user) => (
              <option key={user._id} value={getId(user)}>
                {user.name}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={filterType}
            onChange={(event) => setFilterType(event.target.value)}
            aria-label="Filter by issue type"
          >
            <option value="all">All Issue Types</option>
            {[...new Set(safeTasks.map((task) => task.type).filter(Boolean))]
              .sort()
              .map((type) => (
                <option key={type} value={type}>
                  {formatLabel(type)}
                </option>
              ))}
          </select>
          <select
            className={selectClass}
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value)}
            aria-label="Sort tasks"
          >
            <option value="order">Backlog order</option>
            <option value="title">Title</option>
            <option value="priority">Priority</option>
            <option value="dueDate">Due date</option>
          </select>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
            <Layers className="h-4 w-4 text-[#2563EB]" /> Tasks{" "}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              {filteredTasks.length}
            </span>
          </h2>
          {isAdmin && selectedTaskIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">
                {selectedTaskIds.length} selected
              </span>
              <select
                className={selectClass}
                value={bulkStatus}
                onChange={(event) => setBulkStatus(event.target.value)}
                aria-label="Bulk status"
              >
                <option value="">Set status...</option>
                {taskStatuses
                  .filter((status) => status !== "backlog")
                  .map((status) => (
                    <option key={status} value={status}>
                      {statusLabels[status]}
                    </option>
                  ))}
              </select>
              <select
                className={selectClass}
                value={bulkAssignee}
                onChange={(event) => setBulkAssignee(event.target.value)}
                aria-label="Bulk assignee"
              >
                <option value="">Set assignee...</option>
                <option value="unassigned">Unassign</option>
                {safeUsers
                  .filter(
                    (user) =>
                      String(user.role).toLowerCase() === "employee" &&
                      user.isActive !== false,
                  )
                  .map((user) => (
                    <option key={user._id} value={getId(user)}>
                      {user.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={applyBulkUpdate}
                disabled={!bulkStatus && !bulkAssignee}
                className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          )}
        </div>
        {loading ? (
          <div className="space-y-3 p-5" aria-label="Loading tasks">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="h-12 animate-pulse rounded-xl bg-slate-100"
              />
            ))}
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-[#2563EB]">
              <CircleDashed className="h-7 w-7" />
            </span>
            <h3 className="mt-4 text-base font-semibold text-[#0F172A]">
              {empty ? "No tasks yet" : "No tasks match these filters"}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#64748B]">
              {empty
                ? "Create a task to start organizing work across your projects."
                : "Try changing your search or filters to see more tasks."}
            </p>
            {empty && isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (onCreateTask) onCreateTask();
                  setShowTaskModal(true);
                }}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Create Task
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                <tr>
                  {isAdmin && (
                    <th className="px-3 py-3.5">
                      <input
                        type="checkbox"
                        aria-label="Select all visible tasks"
                        checked={
                          sortedFilteredTasks.length > 0 &&
                          sortedFilteredTasks.every((task) =>
                            selectedTaskIds.includes(getId(task)),
                          )
                        }
                        onChange={(event) =>
                          setSelectedTaskIds(
                            event.target.checked
                              ? [
                                  ...new Set([
                                    ...selectedTaskIds,
                                    ...sortedFilteredTasks.map(getId),
                                  ]),
                                ]
                              : selectedTaskIds.filter(
                                  (id) =>
                                    !sortedFilteredTasks.some(
                                      (task) => getId(task) === id,
                                    ),
                                ),
                          )
                        }
                      />
                    </th>
                  )}
                  <th className="px-5 py-3.5">Task</th>
                  <th className="px-4 py-3.5">Project</th>
                  <th className="px-4 py-3.5">Sprint</th>
                  <th className="px-4 py-3.5">Assignee</th>
                  <th className="px-4 py-3.5">Priority</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedFilteredTasks.map((task) => {
                  const assignees = getTaskAssignees(task, safeUsers);
                  const project =
                    task.projectId && typeof task.projectId === "object"
                      ? task.projectId
                      : safeProjects.find(
                          (item) => getId(item) === getId(task.projectId),
                        );
                  const sprint =
                    safeSprints.find(
                      (item) => getId(item) === getId(task.sprintId),
                    ) ||
                    (task.sprintId && typeof task.sprintId === "object"
                      ? task.sprintId
                      : null);
                  const sprintCompleted =
                    String(sprint?.status || "").toLowerCase() === "completed";
                  const orderInScope = safeTasks
                    .filter(
                      (item) =>
                        getId(item.projectId) === getId(task.projectId) &&
                        getId(item.sprintId) === getId(task.sprintId),
                    )
                    .sort(
                      (a, b) =>
                        (Number(a.orderIndex) || 0) -
                        (Number(b.orderIndex) || 0),
                    );
                  const orderPosition = orderInScope.findIndex(
                    (item) => getId(item) === getId(task),
                  );
                  const status = String(task.status || "todo").toLowerCase();
                  const priority = String(task.priority || "").toLowerCase();
                  const typeKey = String(task.type || "task").toLowerCase();
                  const typeConfig =
                    issueTypeConfig[typeKey] || issueTypeConfig.task;
                  const TypeIcon = typeConfig.icon;
                  return (
                    <tr
                      key={task._id}
                      className="transition-colors hover:bg-blue-50/40"
                    >
                      {isAdmin && (
                        <td className="px-3 py-4">
                          <input
                            type="checkbox"
                            aria-label={`Select ${task.title}`}
                            checked={selectedTaskIds.includes(getId(task))}
                            onChange={(event) =>
                              setSelectedTaskIds(
                                event.target.checked
                                  ? [...selectedTaskIds, getId(task)]
                                  : selectedTaskIds.filter(
                                      (id) => id !== getId(task),
                                    ),
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="max-w-[280px] px-5 py-4">
                        <Link
                          to={`/admin/tasks/${task._id}`}
                          className="group block"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="mb-0.5 block font-mono text-[10px] font-bold text-[#2563EB] group-hover:underline">
                              {task.epicCode || task.taskId}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${typeConfig.style}`}
                            >
                              <TypeIcon className="w-3 h-3" />{" "}
                              {typeConfig.label}
                            </span>
                          </div>
                          <span className="block truncate font-semibold text-[#0F172A] group-hover:text-[#2563EB]">
                            {task.title}
                          </span>
                        </Link>
                      </td>
                      <td
                        className="max-w-[160px] truncate px-4 py-4 text-xs font-medium text-slate-600"
                        title={project?.name}
                      >
                        {project?.name || "—"}
                      </td>
                      <td
                        className="max-w-[145px] truncate px-4 py-4 text-xs text-slate-600"
                        title={sprint?.name}
                      >
                        {sprint?.name || "—"}
                      </td>
                      <td className="px-4 py-4">
                        {assignees.length ? (
                          <div className="flex min-w-0 flex-col gap-1.5">
                            {assignees.map((assignee) => (
                              <div
                                key={getId(assignee)}
                                className="flex min-w-0 items-center gap-2"
                              >
                                {assignee.avatar && (
                                  <img
                                    src={assignee.avatar}
                                    alt=""
                                    className="h-6 w-6 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                                  />
                                )}
                                <span className="truncate text-xs font-medium text-slate-700">
                                  {assignee.name}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        {priority ? (
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${priorityColors[priority] || "border-slate-200 bg-slate-50 text-slate-600"}`}
                          >
                            {priority}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {statusLabels[status] || formatLabel(status)}
                        </span>
                        {task.isBlocked && (
                          <span
                            title={
                              task.blockReason || "No blocker reason recorded"
                            }
                            className="ml-1 inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700"
                          >
                            Blocked
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {isAdmin &&
                          (sprintCompleted ? (
                            <span
                              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-500"
                              title="Task locked because the sprint is completed."
                              aria-label="Task locked because the sprint is completed."
                            >
                              <Lock className="h-4 w-4" />
                            </span>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={orderPosition <= 0}
                                onClick={() => moveTask(task, -1)}
                                className="rounded-lg border border-slate-200 p-2 text-slate-600 disabled:opacity-40"
                                title="Move up"
                                aria-label={`Move ${task.title} up`}
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  orderPosition === orderInScope.length - 1
                                }
                                onClick={() => moveTask(task, 1)}
                                className="rounded-lg border border-slate-200 p-2 text-slate-600 disabled:opacity-40"
                                title="Move down"
                                aria-label={`Move ${task.title} down`}
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTask(task)}
                                className="rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-indigo-600 transition hover:bg-indigo-100"
                                title="Edit task"
                                aria-label={`Edit ${task.title}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingTask(task)}
                                className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-600 transition hover:bg-rose-100"
                                title="Delete task"
                                aria-label={`Delete ${task.title}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showTaskModal && (
        <CreateTaskModal
          projects={safeProjects}
          sprints={safeSprints}
          users={safeUsers}
          token={token}
          fixedProjectId={
            selectedProject !== "all" ? selectedProject : fixedProjectId || ""
          }
          onClose={() => setShowTaskModal(false)}
          onCreated={fetchAllData}
        />
      )}

      {editingTask && !isTaskLocked(editingTask) && (
        <EditTaskModal
          task={editingTask}
          projects={safeProjects}
          sprints={safeSprints}
          users={safeUsers}
          token={token}
          onClose={() => setEditingTask(null)}
          onUpdated={fetchAllData}
        />
      )}
      {deletingTask && !isTaskLocked(deletingTask) && (
        <ConfirmModal
          isOpen
          title="Delete Task"
          itemName={`${deletingTask.taskId}: ${deletingTask.title}`}
          message={`Are you sure you want to delete task ${deletingTask.taskId}? This action cannot be undone.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          confirmVariant="danger"
          loading={deleting}
          onConfirm={handleDeleteTask}
          onClose={() => setDeletingTask(null)}
        />
      )}
    </div>
  );
}
