import { useEffect, useState } from "react";
import {
  Lock,
  Play,
  CheckCircle2,
  AlertTriangle,
  Clock3,
  UserRound,
} from "lucide-react";
import TaskDetailModal from "../modals/TaskDetailModal";
import CompleteSprintModal from "../modals/CompleteSprintModal";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";
import { getTaskAssignees } from "../utils/taskAssignees";

export default function KanbanBoardView({
  tasks = [],
  sprints = [],
  projects = [],
  users = [],
  currentUser,
  token,
  fetchAllData,
}) {
  const safeSprints = Array.isArray(sprints) ? sprints : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];

  const activeSprintDefault =
    safeSprints.find(
      (s) => String(s.status || "").toLowerCase() === "active",
    ) || safeSprints[0];
  const [selectedProjectId, setSelectedProjectId] = useState(
    String(
      projects.length === 1
        ? projects[0]?._id
        : activeSprintDefault?.projectId?._id ||
            activeSprintDefault?.projectId ||
            projects[0]?._id ||
            "all",
    ),
  );
  const [selectedSprintId, setSelectedSprintId] = useState(
    activeSprintDefault?._id || "all",
  );
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("all");
  const [selectedType, setSelectedType] = useState("all");
  const [selectedTask, setSelectedTask] = useState(null);
  const [draggingTaskId, setDraggingTaskId] = useState("");
  const [sprintMetrics, setSprintMetrics] = useState(null);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [sprintActionLoading, setSprintActionLoading] = useState(false);
  const currentSprint =
    selectedSprintId === "all"
      ? null
      : safeSprints.find((s) => String(s._id) === String(selectedSprintId)) ||
        null;

  useEffect(() => {
    if (
      selectedSprintId !== "all" &&
      !safeSprints.some(
        (sprint) => String(sprint._id) === String(selectedSprintId),
      )
    )
      setSelectedSprintId("all");
  }, [safeSprints, selectedSprintId]);

  useEffect(() => {
    if (!currentSprint?._id || !token) {
      setSprintMetrics(null);
      return undefined;
    }
    const controller = new AbortController();
    fetch(`${API_BASE}/sprints/${currentSprint._id}/metrics`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then(setSprintMetrics)
      .catch((error) => {
        if (error.name !== "AbortError") setSprintMetrics(null);
      });
    return () => controller.abort();
  }, [currentSprint?._id, token]);

  const isTaskLocked = (task) => {
    const taskSprint =
      safeSprints.find(
        (sprint) =>
          String(sprint._id) ===
          String(task?.sprintId?._id || task?.sprintId || ""),
      ) ||
      (task?.sprintId && typeof task.sprintId === "object"
        ? task.sprintId
        : null);
    return String(taskSprint?.status || "").toLowerCase() === "completed";
  };

  const projectSprints = safeSprints.filter(
    (sprint) =>
      selectedProjectId === "all" ||
      [sprint.projectId, ...(sprint.projectIds || [])]
        .map((value) => String(value?._id || value || ""))
        .includes(String(selectedProjectId)),
  );
  const sprintTasks = safeTasks
    .filter((t) => {
      if (
        selectedProjectId !== "all" &&
        String(t.projectId?._id || t.projectId || "") !==
          String(selectedProjectId)
      )
        return false;
      if (selectedSprintId === "all") return true;
      if (!t.sprintId) return false;
      const sId = t.sprintId._id || t.sprintId;
      return String(sId) === String(currentSprint?._id);
    })
    .filter(
      (task) =>
        (selectedAssigneeId === "all" ||
          getTaskAssignees(task, users).some(
            (user) => String(user._id || user.id) === selectedAssigneeId,
          )) &&
        (selectedType === "all" ||
          String(task.type || "task") === selectedType),
    );

  const columns = [
    { id: "todo", title: "To Do", color: "border-blue-200 bg-blue-50/20" },
    {
      id: "in_progress",
      title: "In Progress",
      color: "border-indigo-200 bg-indigo-50/20",
    },
    {
      id: "review",
      title: "In Review",
      color: "border-amber-200 bg-amber-50/20",
    },
    {
      id: "testing",
      title: "Testing",
      color: "border-purple-200 bg-purple-50/20",
    },
    {
      id: "done",
      title: "Done (Approved)",
      color: "border-emerald-200 bg-emerald-50/20",
    },
  ];

  const updateTaskStatus = async (taskId, newStatus, e) => {
    e?.stopPropagation?.();
    const task = safeTasks.find((item) => String(item._id) === String(taskId));
    if (
      isTaskLocked(task) ||
      String(currentSprint?.status || "").toLowerCase() === "completed"
    ) {
      toast.warning("Task locked because the sprint is completed.");
      return;
    }
    if (newStatus === "done" && currentUser?.role !== "admin") {
      toast.warning("Business Rule: Only Admin can approve tasks to Done.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        toast.success(`Task moved to ${newStatus.replace("_", " ")}`);
        if (fetchAllData) fetchAllData();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to update status");
      }
    } catch {
      toast.error("Failed to update task status");
    }
  };

  const assignTask = async (task, assigneeId, event) => {
    event.stopPropagation();
    if (isTaskLocked(task))
      return toast.warning("Task locked because its sprint is completed.");
    const response = await fetch(`${API_BASE}/tasks/${task._id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ assigneeIds: assigneeId ? [assigneeId] : [] }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      return toast.error(payload.error || "Unable to assign task.");
    toast.success("Task assignment updated.");
    await fetchAllData?.();
  };

  const updateSprintStatus = async (sprintId, newStatus, carryoverSprintId) => {
    if (currentUser?.role !== "admin") {
      toast.warning("Only Admin can start or complete a sprint.");
      return;
    }
    setSprintActionLoading(true);
    try {
      const res = await fetch(`${API_BASE}/sprints/${sprintId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: newStatus,
          ...(newStatus === "completed" && carryoverSprintId !== undefined
            ? { carryoverSprintId }
            : {}),
        }),
      });
      if (res.ok) {
        if (fetchAllData) fetchAllData();
        toast.success(`Sprint status updated to ${newStatus}!`);
        if (newStatus === "completed") setShowCompleteModal(false);
        return true;
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to update sprint status");
        return false;
      }
    } catch {
      toast.error("Failed to update sprint status");
      return false;
    } finally {
      setSprintActionLoading(false);
    }
  };

  const currentProjectId =
    selectedProjectId !== "all"
      ? String(selectedProjectId)
      : String(currentSprint?.projectId?._id || currentSprint?.projectId || "");
  const plannedDestinationSprints = safeSprints.filter((sprint) => {
    if (String(sprint._id) === String(currentSprint?._id)) return false;
    if (!["planned", "planning"].includes(String(sprint.status || "").toLowerCase())) return false;
    const targetProjId = String(currentProjectId);
    const primaryProjId = String(sprint.projectId?._id || sprint.projectId || "");
    const altProjIds = (Array.isArray(sprint.projectIds) ? sprint.projectIds : []).map(
      (p) => String(p?._id || p || "")
    );
    return primaryProjId === targetProjId || altProjIds.includes(targetProjId);
  });

  return (
    <div className="space-y-6 font-sans">
      {/* Sprint Selector */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-5 text-xs">
        <label className="flex flex-col gap-1 font-semibold text-[#475569]">
          Project
          <select
            value={selectedProjectId}
            onChange={(e) => {
              setSelectedProjectId(e.target.value);
              setSelectedSprintId("all");
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="all">All projects</option>
            {projects.map((project) => (
              <option key={project._id} value={project._id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold text-[#475569]">
          Sprint / Backlog
          <select
            value={selectedSprintId}
            onChange={(e) => {
              const sprintId = e.target.value;
              setSelectedSprintId(sprintId);
              const sprint = safeSprints.find(
                (item) => String(item._id) === sprintId,
              );
              if (sprint?.projectId)
                setSelectedProjectId(
                  String(sprint.projectId?._id || sprint.projectId),
                );
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F172A] font-medium focus:outline-none focus:border-[#2563EB]"
          >
            <option value="all">Backlog / All sprint tasks</option>
            {projectSprints.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name} ({s.status})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold text-[#475569]">
          Employee
          <select
            value={selectedAssigneeId}
            onChange={(event) => setSelectedAssigneeId(event.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="all">All employees</option>
            {users
              .filter((user) => String(user.role).toLowerCase() === "employee")
              .map((user) => (
                <option key={user._id} value={user._id}>
                  {user.name}
                </option>
              ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold text-[#475569]">
          Work item type
          <select
            value={selectedType}
            onChange={(event) => setSelectedType(event.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="all">All types</option>
            {[...new Set(safeTasks.map((task) => task.type || "task"))]
              .sort()
              .map((type) => (
                <option key={type} value={type}>
                  {type.replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </option>
              ))}
          </select>
        </label>
      </div>

      {/* Sprint Header & Capacity Banner */}
      {currentSprint && (
        <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="flex items-center space-x-3">
              <span className="text-xs font-mono font-bold text-[#2563EB] bg-blue-50 px-2.5 py-1 rounded border border-blue-200 uppercase">
                {currentSprint.sprintId || "SPRINT-1"}
              </span>
              <span
                className={`text-xs px-2.5 py-1 rounded-full font-semibold uppercase border ${
                  currentSprint.status === "active"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : currentSprint.status === "completed"
                      ? "bg-blue-50 text-blue-700 border-blue-200"
                      : "bg-amber-50 text-amber-700 border-amber-200"
                }`}
              >
                {currentSprint.status}
              </span>
            </div>
            <h2 className="text-xl font-extrabold text-[#0F172A]">
              {currentSprint.name}
            </h2>
            <p className="text-xs text-[#475569]">
              Goal: {currentSprint.goal || "Deliver sprint backlog items."}
            </p>
          </div>

          <div className="flex items-center space-x-4">
            <div className="text-right bg-slate-50 p-3 rounded-xl border border-slate-200">
              <span className="text-[10px] text-[#475569] block uppercase font-medium">
                Capacity vs Planned
              </span>
              <span className="text-xs font-bold text-[#2563EB]">
                {sprintMetrics?.capacityHours == null
                  ? "Capacity not configured"
                  : `${sprintMetrics.capacityHours}h Capacity`}
              </span>
              <span className="text-[11px] text-[#475569] block">
                {sprintMetrics
                  ? `${sprintMetrics.allocatedHours || 0}h planned`
                  : "Loading capacity…"}
              </span>
            </div>

            {currentUser?.role === "admin" &&
              currentSprint.status !== "completed" && (
                <div className="flex items-center space-x-2">
                  {currentSprint.status !== "active" && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSprintStatus(currentSprint._id, "active")
                      }
                      className="bg-[#2563EB] hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold shadow-sm flex items-center space-x-1.5 transition cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-white" />
                      <span>Start Sprint</span>
                    </button>
                  )}
                  {currentSprint.status === "active" && (
                    <button
                      type="button"
                      onClick={() => setShowCompleteModal(true)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold shadow-sm flex items-center space-x-1.5 transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Complete Sprint</span>
                    </button>
                  )}
                </div>
              )}
          </div>
        </div>
      )}

      {/* Scrum Board Columns (5 Columns) */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-start">
        {columns.map((col) => {
          const colTasks = sprintTasks.filter(
            (t) =>
              t.status === col.id ||
              (col.id === "todo" &&
                (t.status === "backlog" || t.status === "todo")),
          );
          return (
            <div
              key={col.id}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const taskId =
                  event.dataTransfer.getData("text/task-id") || draggingTaskId;
                setDraggingTaskId("");
                if (taskId) updateTaskStatus(taskId, col.id, event);
              }}
              className={`rounded-2xl p-4 border ${col.color} bg-slate-50/50 shadow-xs min-h-[420px] flex flex-col`}
            >
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-200">
                <h3 className="font-bold text-[#0F172A] text-xs tracking-wide">
                  {col.title}
                </h3>
                <span className="text-xs bg-white text-[#0F172A] border border-slate-200 px-2 py-0.5 rounded-full font-bold">
                  {colTasks.length}
                </span>
              </div>

              <div className="space-y-3 flex-1">
                {colTasks.map((task) => {
                  const assignees = getTaskAssignees(task, users);
                  const priority = String(task.priority || "").toLowerCase();
                  const isOverdue = Boolean(
                    task.dueDate &&
                    task.dueDate < new Date().toISOString().slice(0, 10) &&
                    !["done", "completed"].includes(
                      String(task.status || "").toLowerCase(),
                    ),
                  );
                  const completedSprint =
                    String(currentSprint?.status || "").toLowerCase() ===
                    "completed";
                  return (
                    <div
                      key={task._id}
                      draggable={!isTaskLocked(task) && !completedSprint}
                      onDragStart={(event) => {
                        setDraggingTaskId(String(task._id));
                        event.dataTransfer.setData(
                          "text/task-id",
                          String(task._id),
                        );
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => setDraggingTaskId("")}
                      onClick={() => setSelectedTask(task)}
                      className={`p-3.5 rounded-xl border border-slate-200 bg-white hover:border-[#2563EB] transition-all shadow-xs cursor-pointer space-y-2 ${draggingTaskId === String(task._id) ? "opacity-50" : ""}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold text-[#2563EB]">
                          {task.taskId || "TASK"}
                        </span>
                        <span className="text-xs text-[#2563EB] font-semibold">
                          {task.estimatedHours == null
                            ? "Not set"
                            : `${task.estimatedHours} hrs`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-600">
                          {task.type || "Task"}
                        </span>
                        <h4 className="min-w-0 font-bold text-[#0F172A] text-xs line-clamp-2">
                          {task.title}
                        </h4>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {task.isBlocked && (
                          <span
                            title={
                              task.blockReason || "Blocker reason not provided"
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Blocked
                          </span>
                        )}
                        {isOverdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            <Clock3 className="h-3 w-3" />
                            Overdue
                          </span>
                        )}
                      </div>
                      {task.description && (
                        <p className="text-[11px] text-[#475569] line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        {assignees.length ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {assignees.map((assignee) => (
                              <div
                                key={String(assignee._id || assignee.id)}
                                className="flex items-center gap-1"
                              >
                                {assignee.avatar && (
                                  <img
                                    src={assignee.avatar}
                                    alt={assignee.name}
                                    className="w-5 h-5 rounded-full object-cover ring-1 ring-slate-200"
                                  />
                                )}
                                <span className="text-[11px] text-[#0F172A] font-medium truncate max-w-[60px]">
                                  {assignee.name.split(" ")[0]}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[10px] text-[#475569]">
                            Unassigned
                          </span>
                        )}

                        <div className="flex flex-col items-end gap-1">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${priority === "critical" || priority === "urgent" ? "border-rose-200 bg-rose-50 text-rose-700" : priority === "high" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}
                          >
                            {task.priority || "No priority"}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {task.estimatedHours == null
                              ? "Not set"
                              : `${task.estimatedHours}h`}
                          </span>
                        </div>

                        {isTaskLocked(task) ? (
                          <span
                            title="Task locked because the sprint is completed."
                            aria-label="Task locked because the sprint is completed."
                            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-500"
                          >
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <select
                            value={task.status}
                            disabled={
                              String(
                                currentSprint?.status || "",
                              ).toLowerCase() === "completed"
                            }
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateTaskStatus(task._id, e.target.value, e)
                            }
                            className="bg-white text-[11px] text-[#0F172A] rounded-lg px-2 py-1 border border-slate-300 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="review">Review</option>
                            <option value="testing">Testing</option>
                            <option value="done">Done</option>
                          </select>
                        )}
                      </div>
                      {currentUser?.role === "admin" &&
                        !isTaskLocked(task) &&
                        !completedSprint && (
                          <label
                            onClick={(event) => event.stopPropagation()}
                            className="flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[10px] text-slate-500"
                          >
                            <UserRound className="h-3 w-3" />
                            <select
                              value={
                                assignees[0]?._id || assignees[0]?.id || ""
                              }
                              onChange={(event) =>
                                assignTask(task, event.target.value, event)
                              }
                              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] text-slate-700"
                            >
                              <option value="">Unassigned</option>
                              {users
                                .filter(
                                  (user) =>
                                    String(user.role).toLowerCase() ===
                                    "employee",
                                )
                                .map((user) => (
                                  <option key={user._id} value={user._id}>
                                    {user.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        )}
                    </div>
                  );
                })}
                {!colTasks.length && (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-8 text-center text-xs text-slate-400">
                    No tasks
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          token={token}
          readOnly={
            isTaskLocked(selectedTask) ||
            String(currentSprint?.status || "").toLowerCase() === "completed"
          }
          onClose={() => setSelectedTask(null)}
          fetchAllData={fetchAllData}
        />
      )}
      {showCompleteModal && currentSprint && (
        <CompleteSprintModal
          sprint={currentSprint}
          tasks={sprintTasks}
          destinationSprints={plannedDestinationSprints}
          loading={sprintActionLoading}
          onConfirm={(carryoverSprintId) =>
            updateSprintStatus(
              currentSprint._id,
              "completed",
              carryoverSprintId,
            )
          }
          onClose={() => setShowCompleteModal(false)}
        />
      )}
    </div>
  );
}
