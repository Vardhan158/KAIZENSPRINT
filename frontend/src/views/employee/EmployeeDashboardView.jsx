import { useEffect, useState } from "react";
import {
  CheckSquare,
  Clock,
  Eye,
  CheckCircle2,
  Lock,
  Sparkles,
} from "lucide-react";
import toast from "../../utils/toast";
import { API_BASE } from "../../config/api";
import { authenticatedFetch } from "../../utils/authSession";
import { getTaskAssigneeIds } from "../../utils/taskAssignees";
import UserAvatar from "../../components/UserAvatar";

export default function EmployeeDashboardView({
  currentUser,
  token,
  revision,
  onRefresh,
  onUnauthorized,
  onTokenRefreshed,
}) {
  const [data, setData] = useState(null);
  const [failedRevision, setFailedRevision] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async (resource) => {
      const response = await authenticatedFetch(
        `${API_BASE}/${resource}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        },
        onTokenRefreshed,
      );
      if ([401, 403].includes(response.status) && !signal.aborted) {
        controller.abort();
        onUnauthorized();
        return;
      }
      if (!response.ok) throw new Error("Dashboard request failed");
      const records = await response.json();
      if (!Array.isArray(records))
        throw new Error("Invalid dashboard response");
      return records;
    };

    // Skip effects already cleaned up by StrictMode or a route change.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      try {
        const [tasks, sprints] = await Promise.all([
          load("tasks"),
          load("sprints"),
        ]);
        if (!signal.aborted) setData({ tasks, sprints });
      } catch {
        if (!signal.aborted) setFailedRevision(revision);
      }
    });
    return () => controller.abort();
  }, [token, revision, onUnauthorized, onTokenRefreshed]);

  if (failedRevision === revision) {
    return (
      <div role="alert" className="rounded-2xl bg-white p-6 shadow-sm">
        Unable to load dashboard data.
        <button className="ml-3 text-blue-600" onClick={onRefresh}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) return <EmployeeDashboardSkeleton />;

  const { tasks, sprints } = data;
  const userId = currentUser?.id || currentUser?._id;
  const myTasks = tasks.filter((t) => {
    return userId && getTaskAssigneeIds(t).includes(String(userId));
  });
  const isMyCompletionDone = (task) =>
    (task?.assigneeCompletions || []).some(
      (completion) =>
        String(completion.user?._id || completion.user) ===
          String(userId || "") && completion.completed,
    );
  const inProgressTasks = myTasks.filter((t) => t.status === "in_progress");
  const reviewTasks = myTasks.filter((t) => t.status === "review");
  const doneTasks = myTasks.filter((t) => t.status === "done");

  const totalPoints = myTasks.reduce(
    (acc, t) => acc + (Number(t.storyPoints) || 0),
    0,
  );
  const completedPoints = doneTasks.reduce(
    (acc, t) => acc + (Number(t.storyPoints) || 0),
    0,
  );

  const activeSprint = sprints.find(
    (s) => String(s.status || "").toLowerCase() === "active",
  );
  const isTaskLocked = (task) => {
    const taskSprint =
      sprints.find(
        (sprint) =>
          String(sprint._id) ===
          String(task?.sprintId?._id || task?.sprintId || ""),
      ) ||
      (task?.sprintId && typeof task.sprintId === "object"
        ? task.sprintId
        : null);
    return String(taskSprint?.status || "").toLowerCase() === "completed";
  };

  const handleComplete = async (taskId) => {
    const task = myTasks.find((item) => String(item._id) === String(taskId));
    if (isTaskLocked(task)) return;
    try {
      const res = await fetch(`${API_BASE}/tasks/${taskId}/complete`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        onRefresh();
        toast.success("Task marked as completed!");
      } else {
        toast.error("Failed to update task status.");
      }
    } catch {
      toast.error("Failed to update task status.");
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header Banner */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <UserAvatar
            user={currentUser}
            className="w-16 h-16 rounded-2xl object-cover ring-2 ring-blue-500/30 shadow-xs text-lg font-extrabold"
          />
          <div>
            <h2 className="text-2xl font-bold text-[#0F172A] flex items-center space-x-2">
              <span>Employee Portal: {currentUser.name}</span>
              <span className="text-xs bg-blue-50 text-[#2563EB] border border-blue-200 px-3 py-0.5 rounded-full uppercase tracking-wider font-bold">
                {currentUser.designation || "Software Engineer"}
              </span>
            </h2>
            <p className="text-xs text-[#475569] mt-1 font-normal">
              Personal workspace dashboard for assigned deliverables, sprint
              capacity, and workload tracking.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 shrink-0">
          <div className="text-right">
            <span className="text-xs text-[#475569] block font-medium">
              Sprint Capacity
            </span>
            <span className="text-sm font-bold text-emerald-700 font-semibold">
              {activeSprint
                ? `${completedPoints} / ${totalPoints} Story Pts`
                : "No Active Sprint"}
            </span>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricWidget
          title="Assigned Tasks"
          value={myTasks.length}
          label="Total Tasks"
          icon={<CheckSquare className="w-6 h-6 text-[#2563EB]" />}
        />
        <MetricWidget
          title="In Progress"
          value={inProgressTasks.length}
          label="Active Work"
          icon={<Clock className="w-6 h-6 text-amber-600" />}
        />
        <MetricWidget
          title="In Review"
          value={reviewTasks.length}
          label="Pending Approval"
          icon={<Eye className="w-6 h-6 text-purple-600" />}
        />
        <MetricWidget
          title="Completed"
          value={doneTasks.length}
          label="Finished Tasks"
          icon={<CheckCircle2 className="w-6 h-6 text-emerald-600" />}
        />
      </div>

      {/* Current Tasks & Deliverables */}
      <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-lg font-bold text-[#0F172A] flex items-center space-x-2">
              <Sparkles className="w-5 h-5 text-[#2563EB]" />
              <span>My Current Tasks & Deliverables</span>
            </h3>
            <p className="text-xs text-[#475569] font-normal">
              Direct workload queue with status transitions and due date
              trackers.
            </p>
          </div>
          <span className="text-xs bg-blue-50 text-[#2563EB] px-3 py-1 rounded-full border border-blue-200 font-semibold">
            {myTasks.length} Active Items
          </span>
        </div>

        <div className="space-y-4">
          {myTasks.length > 0 ? (
            myTasks.map((task) => (
              <div
                key={task._id}
                className="p-5 rounded-xl border border-slate-200 bg-slate-50/50 hover:border-[#2563EB] transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
              >
                <div className="space-y-2 flex-1">
                  <div className="flex items-center space-x-3">
                    <span className="text-xs font-bold text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-lg border border-blue-200">
                      {task.taskId}
                    </span>
                    <h4 className="font-bold text-[#0F172A] text-sm">
                      {task.title}
                    </h4>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        task.priority === "urgent" ||
                        task.priority === "critical"
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {task.priority}
                    </span>
                  </div>
                  <p className="text-xs text-[#475569] font-normal line-clamp-1">
                    {task.description || "No detailed description provided."}
                  </p>
                  <div className="flex items-center space-x-4 text-xs text-[#475569] pt-1 font-medium">
                    <span>
                      Project:{" "}
                      <strong className="text-[#2563EB]">
                        {task.projectId?.name || "Kaizen Project"}
                      </strong>
                    </span>
                    <span>
                      Due:{" "}
                      <strong className="text-amber-700">{task.dueDate}</strong>
                    </span>
                    <span>
                      Points:{" "}
                      <strong className="text-purple-700">
                        {task.storyPoints == null
                          ? "Not set"
                          : `${task.storyPoints} SP`}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  {isTaskLocked(task) ? (
                    <span
                      title="Task locked because the sprint is completed."
                      aria-label="Task locked because the sprint is completed."
                      className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-500"
                    >
                      <Lock className="h-4 w-4" />
                    </span>
                  ) : (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={isMyCompletionDone(task)}
                        disabled={isMyCompletionDone(task)}
                        onChange={() => handleComplete(task._id)}
                        className="h-4 w-4 accent-[#2563EB]"
                      />
                      {isMyCompletionDone(task)
                        ? "You completed"
                        : "Mark complete"}
                    </label>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="p-12 text-center text-xs text-[#475569] font-normal">
              No tasks currently assigned to you.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricWidget({ title, value, label, icon }) {
  return (
    <div className="p-6 rounded-2xl border border-slate-200 bg-white shadow-sm space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#475569] uppercase tracking-wider">
          {title}
        </span>
        {icon}
      </div>
      <div className="flex items-baseline space-x-2">
        <span className="text-3xl font-extrabold text-[#0F172A]">{value}</span>
        <span className="text-xs text-[#475569] font-normal">{label}</span>
      </div>
    </div>
  );
}

function EmployeeDashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading employee dashboard"
      className="space-y-6 font-sans animate-pulse"
    >
      {/* Header Banner Skeleton */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-16 h-16 rounded-2xl bg-slate-200 shrink-0" />
          <div className="space-y-2">
            <div className="h-6 w-64 bg-slate-200 rounded-lg" />
            <div className="h-4 w-96 bg-slate-200 rounded-lg" />
          </div>
        </div>
        <div className="h-10 w-32 bg-slate-200 rounded-xl" />
      </div>

      {/* KPI Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-6 rounded-2xl border border-slate-200 bg-white shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 bg-slate-200 rounded" />
              <div className="w-6 h-6 rounded-lg bg-slate-200" />
            </div>
            <div className="h-8 w-16 bg-slate-200 rounded" />
          </div>
        ))}
      </div>

      {/* Current Tasks Skeleton */}
      <div className="rounded-2xl p-8 border border-slate-200 bg-white shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="space-y-2">
            <div className="h-5 w-56 bg-slate-200 rounded-lg" />
            <div className="h-3 w-80 bg-slate-200 rounded-lg" />
          </div>
          <div className="h-6 w-24 bg-slate-200 rounded-full" />
        </div>
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="p-5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1">
                <div className="flex items-center space-x-3">
                  <div className="h-5 w-16 bg-slate-200 rounded-lg" />
                  <div className="h-5 w-48 bg-slate-200 rounded-lg" />
                </div>
                <div className="h-3 w-full bg-slate-200 rounded-lg" />
              </div>
              <div className="h-6 w-28 bg-slate-200 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
