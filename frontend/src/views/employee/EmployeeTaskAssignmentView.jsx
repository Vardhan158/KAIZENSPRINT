import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  FolderKanban,
  Hash,
  Lock,
} from "lucide-react";
import { API_BASE } from "../../config/api";

export default function EmployeeTaskAssignmentView({ token }) {
  const { id } = useParams();
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const loadTask = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `${API_BASE}/tasks/${encodeURIComponent(id)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(
            response.status === 403
              ? "This task is assigned to another employee."
              : data.error || "Unable to load this task.",
          );
        setTask(data);
      } catch (loadError) {
        if (loadError.name !== "AbortError")
          setError(loadError.message || "Unable to load this task.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    if (id && token) loadTask();
    else {
      setError("Sign in to view this task.");
      setLoading(false);
    }
    return () => controller.abort();
  }, [id, token]);

  if (loading)
    return (
      <div
        className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500 shadow-sm"
        role="status"
      >
        Loading assigned taskâ€¦
      </div>
    );
  if (error || !task)
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold text-slate-700">
          {error || "Task not found."}
        </p>
        <Link
          to="/employee/tasks"
          className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to my tasks
        </Link>
      </section>
    );

  const projectId = task.projectId?._id || task.projectId;
  return (
    <div className="space-y-5 font-sans">
      <Link
        to="/employee/tasks"
        className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 hover:text-blue-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to my tasks
      </Link>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            <Hash className="h-3.5 w-3.5" />
            {task.taskId || "Task"}
          </span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold capitalize text-slate-700">
            {String(task.status || "todo").replace("_", " ")}
          </span>
          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold capitalize text-indigo-700">
            {task.priority || "medium"} priority
          </span>
          {String(task.sprintId?.status || "").toLowerCase() ===
            "completed" && (
            <span
              title="Task locked because the sprint is completed."
              aria-label="Task locked because the sprint is completed."
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500"
            >
              <Lock className="h-4 w-4" />
            </span>
          )}
        </div>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
          {task.title}
        </h1>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
          {task.description || "No task description has been added."}
        </p>
        <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2">
          {projectId && (
            <Link
              to={`/employee/projects/${encodeURIComponent(projectId)}`}
              className="flex items-center gap-3 rounded-xl bg-slate-50 p-4 hover:bg-blue-50"
            >
              <FolderKanban className="h-4 w-4 text-blue-600" />
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Project
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {task.projectId?.name || "View assigned project"}
                </p>
              </div>
            </Link>
          )}
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4">
            <CalendarDays className="h-4 w-4 text-blue-600" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Due date
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-800">
                {task.dueDate || "Not set"}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
