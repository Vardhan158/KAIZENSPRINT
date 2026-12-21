import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  FolderKanban,
  ListTodo,
  AlertTriangle,
  Clock3,
} from "lucide-react";
import { API_BASE } from "../../config/api";
import { getTaskAssigneeIds } from "../../utils/taskAssignees";
import toast from "../../utils/toast";

const columns = [
  ["To Do", "todo", ["todo", "backlog"]],
  ["In Progress", "in_progress", ["in_progress"]],
  ["In Review", "review", ["review"]],
  ["Testing", "testing", ["testing"]],
  ["Done", "done", ["done", "completed"]],
];
const formatSprintStatus = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());

export default function EmployeeBoardView({
  currentUser,
  tasks: taskRecords = [],
  token,
  fetchAllData,
}) {
  const [board, setBoard] = useState({
    projects: [],
    sprints: [],
    selectedSprint: null,
    tasks: [],
    historicalSnapshotAvailable: true,
    historicalTaskDataAvailable: true,
    historicalDataSource: null,
  });
  const [projectId, setProjectId] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draggingTaskId, setDraggingTaskId] = useState("");

  useEffect(() => {
    if (!token) {
      setError("Sign in to view your assigned sprint board.");
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const loadBoard = async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (projectId) params.set("projectId", projectId);
        if (sprintId) params.set("sprintId", sprintId);
        const response = await fetch(
          `${API_BASE}/sprints/employee-board?${params}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(data.error || "Unable to load your sprint board.");
        setBoard({
          projects: Array.isArray(data.projects) ? data.projects : [],
          sprints: Array.isArray(data.sprints) ? data.sprints : [],
          selectedSprint: data.selectedSprint || null,
          tasks: Array.isArray(data.tasks) ? data.tasks : [],
          historicalSnapshotAvailable:
            data.historicalSnapshotAvailable !== false,
          historicalTaskDataAvailable:
            data.historicalTaskDataAvailable !== false,
          historicalDataSource: data.historicalDataSource || null,
        });
        if (!sprintId && data.selectedSprint?._id)
          setSprintId(String(data.selectedSprint._id));
      } catch (loadError) {
        if (loadError.name !== "AbortError")
          setError(loadError.message || "Unable to load your sprint board.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    loadBoard();
    return () => controller.abort();
  }, [projectId, sprintId, token, taskRecords]);

  const filteredSprints = useMemo(
    () =>
      board.sprints.filter((sprint) => {
        if (!projectId) return true;
        const associatedProjectIds = [
          sprint.projectId,
          ...(sprint.projectIds || []),
        ].map((project) => String(project?._id || project || ""));
        return associatedProjectIds.includes(String(projectId));
      }),
    [board.sprints, projectId],
  );

  const handleProjectChange = (event) => {
    setProjectId(event.target.value);
    setSprintId("");
  };

  const handleSprintChange = (event) => setSprintId(event.target.value);
  const selectedSprint = board.selectedSprint;
  const selectedProject = board.projects.find(
    (project) => String(project._id) === String(projectId),
  );
  const isCompletedSprint =
    String(selectedSprint?.status || "").toLowerCase() === "completed";
  const employeeId = currentUser?.id || currentUser?._id;
  const ownedTasks = board.tasks.filter((task) => {
    return getTaskAssigneeIds(task).includes(String(employeeId || ""));
  });

  const updateTaskStatus = async (taskId, nextStatus) => {
    if (isCompletedSprint)
      return toast.warning("Completed sprint work is read-only.");
    if (nextStatus === "done")
      return toast.warning("Tasks move to Done after admin approval.");
    const response = await fetch(`${API_BASE}/tasks/${taskId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status: nextStatus }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      return toast.error(payload.error || "Unable to update task status.");
    toast.success(`Task moved to ${nextStatus.replace("_", " ")}.`);
    await fetchAllData?.();
  };

  return (
    <div className="space-y-6 font-sans">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-600">
              <ListTodo className="h-4 w-4" />
              Sprint workspace
            </div>
            <h2 className="mt-2 text-2xl font-extrabold text-[#0F172A]">
              Sprint Kanban Board
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Your assigned work for the selected sprint.
            </p>
          </div>
          <div className="grid w-full gap-3 sm:grid-cols-2 lg:max-w-xl">
            <label className="block">
              <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Project
              </span>
              <select
                value={projectId}
                onChange={handleProjectChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">All assigned projects</option>
                {board.projects.map((project) => (
                  <option key={project._id} value={project._id}>
                    {project.key ? `${project.key} · ` : ""}
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Sprint
              </span>
              <select
                value={sprintId}
                onChange={handleSprintChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">Select a sprint</option>
                {filteredSprints.map((sprint) => (
                  <option key={sprint._id} value={sprint._id}>
                    {sprint.name} &middot; {formatSprintStatus(sprint.status)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {selectedSprint && (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
              {selectedSprint.sprintId || selectedSprint.sprintCode}
            </span>
            <span className="text-sm font-bold text-slate-900">
              {selectedSprint.name}
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${isCompletedSprint ? "border-slate-200 bg-slate-100 text-slate-600" : String(selectedSprint.status || "").toLowerCase() === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
            >
              {formatSprintStatus(selectedSprint.status)}
            </span>
            {(selectedProject?.name || selectedSprint.projectId?.name) && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <FolderKanban className="h-3.5 w-3.5" />
                {selectedProject?.name || selectedSprint.projectId?.name}
              </span>
            )}
            {isCompletedSprint && (
              <span className="text-[10px] font-medium text-slate-500">
                Historical, read-only sprint view
              </span>
            )}
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}
      {loading ? (
        <div
          className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4"
          aria-label="Loading sprint board"
        >
          {columns.map(([title]) => (
            <div
              key={title}
              className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="h-4 w-24 rounded bg-slate-100" />
              <div className="mt-6 h-24 rounded-xl bg-slate-50" />
              <div className="mt-3 h-20 rounded-xl bg-slate-50" />
            </div>
          ))}
        </div>
      ) : !selectedSprint ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center shadow-sm">
          <CalendarDays className="mx-auto h-9 w-9 text-blue-500" />
          <h3 className="mt-3 text-base font-bold text-slate-900">
            No active sprint available
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-500">
            Choose a project and sprint above to view your assigned work,
            including historical sprints.
          </p>
        </section>
      ) : isCompletedSprint && !board.historicalTaskDataAvailable ? (
        <section
          role="status"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-6 py-8 text-center text-sm text-amber-800"
        >
          Historical task details are unavailable for this completed sprint.
        </section>
      ) : (
        <div className="space-y-3">
          {isCompletedSprint &&
            !board.historicalSnapshotAvailable &&
            board.historicalDataSource === "task_records" && (
              <p
                role="status"
                className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-800"
              >
                Historical tasks were recovered from existing MongoDB records
                and are shown read-only.
              </p>
            )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            {columns.map(([title, statusId, statuses]) => {
              const items = ownedTasks.filter((task) =>
                statuses.includes(String(task.status || "").toLowerCase()),
              );
              return (
                <section
                  key={title}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const taskId =
                      event.dataTransfer.getData("text/task-id") ||
                      draggingTaskId;
                    setDraggingTaskId("");
                    if (taskId) updateTaskStatus(taskId, statusId);
                  }}
                  className="min-h-[350px] space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h4 className="text-sm font-bold text-[#0F172A]">
                      {title}
                    </h4>
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-bold text-[#2563EB]">
                      {items.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {items.map((task) => (
                      <article
                        key={task._id || task.taskId}
                        draggable={
                          !isCompletedSprint &&
                          !task.historical &&
                          statusId !== "done"
                        }
                        onDragStart={(event) => {
                          setDraggingTaskId(String(task._id));
                          event.dataTransfer.setData(
                            "text/task-id",
                            String(task._id),
                          );
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDraggingTaskId("")}
                        className={`space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-4 shadow-xs ${draggingTaskId === String(task._id) ? "opacity-50" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-bold text-[#2563EB]">
                            {task.taskId}
                          </span>
                          {task.historical && (
                            <span className="text-[9px] font-semibold uppercase text-slate-500">
                              Historical
                            </span>
                          )}
                        </div>
                        <h5 className="text-xs font-bold text-[#0F172A]">
                          {task.title}
                        </h5>
                        <div className="flex flex-wrap gap-1">
                          {task.isBlocked && (
                            <span
                              title={
                                task.blockReason ||
                                "Blocker reason not provided"
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Blocked
                            </span>
                          )}
                          {task.dueDate &&
                            task.dueDate <
                              new Date().toISOString().slice(0, 10) &&
                            statusId !== "done" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                <Clock3 className="h-3 w-3" />
                                Overdue
                              </span>
                            )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-bold uppercase text-slate-600">
                            {task.priority || "No priority"}
                          </span>
                          <span className="text-slate-500">
                            {task.estimatedHours == null
                              ? "Not set"
                              : `${task.estimatedHours}h`}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] text-[#475569]">
                          <CalendarDays className="h-3 w-3" />
                          Due: {task.dueDate || "—"}
                        </span>
                      </article>
                    ))}
                    {!items.length && (
                      <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                        No assigned tasks in this column.
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
