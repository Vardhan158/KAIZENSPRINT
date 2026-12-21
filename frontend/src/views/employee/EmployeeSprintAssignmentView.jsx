import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, FolderKanban, Target } from "lucide-react";
import { formatDate } from "../../utils/dateFormatter";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";

export default function EmployeeSprintAssignmentView({ token }) {
  const { id } = useParams();
  const [sprint, setSprint] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const loadSprint = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `${API_BASE}/sprints/${encodeURIComponent(id)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(
            response.status === 403
              ? "This sprint is not assigned to your account."
              : data.error || "Unable to load this sprint.",
          );
        setSprint(data);
      } catch (loadError) {
        if (loadError.name !== "AbortError")
          setError(loadError.message || "Unable to load this sprint.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    if (id && token) loadSprint();
    else {
      setError("Sign in to view this sprint.");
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
        Loading assigned sprint…
      </div>
    );
  if (error || !sprint)
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold text-slate-700">
          {error || "Sprint not found."}
        </p>
        <Link
          to="/employee/board"
          className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to sprint board
        </Link>
      </section>
    );

  const projectId = sprint.projectId?._id || sprint.projectId;
  return (
    <div className="space-y-5 font-sans">
      <Link
        to="/employee/board"
        className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 hover:text-blue-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to sprint board
      </Link>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            {sprint.sprintId || sprint.sprintCode || "Sprint"}
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold capitalize text-emerald-700">
            {sprint.status || "planning"}
          </span>
        </div>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
          {sprint.name}
        </h1>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
          {sprint.description ||
            sprint.goal ||
            "No sprint goal has been added."}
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
                  {sprint.projectId?.name || "View assigned project"}
                </p>
              </div>
            </Link>
          )}
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4">
            <CalendarDays className="h-4 w-4 text-blue-600" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Sprint timeline
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-800">
                {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
              </p>
            </div>
          </div>
          {sprint.goal && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4 sm:col-span-2">
              <Target className="h-4 w-4 text-blue-600" />
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Sprint goal
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {sprint.goal}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
