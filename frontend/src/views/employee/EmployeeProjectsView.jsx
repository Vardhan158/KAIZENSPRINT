import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { io } from "socket.io-client";
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  FolderKanban,
  Layers3,
  UsersRound,
} from "lucide-react";
import { formatDate } from "../../utils/dateFormatter";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || "https://kaizensprint.onrender.com";

const statusClasses = {
  active: "border-emerald-200 bg-emerald-50 text-emerald-700",
  completed: "border-blue-200 bg-blue-50 text-blue-700",
  "on hold": "border-amber-200 bg-amber-50 text-amber-700",
  planned: "border-violet-200 bg-violet-50 text-violet-700",
  planning: "border-violet-200 bg-violet-50 text-violet-700",
};

const priorityClasses = {
  low: "border-slate-200 bg-slate-50 text-slate-600",
  medium: "border-blue-200 bg-blue-50 text-blue-700",
  high: "border-amber-200 bg-amber-50 text-amber-700",
  critical: "border-rose-200 bg-rose-50 text-rose-700",
};

const initials = (name = "") =>
  String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";
const idOf = (value) => String(value?._id || value || "");

function ProjectSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex justify-between">
        <div className="h-6 w-20 rounded-lg bg-blue-100" />
        <div className="h-6 w-24 rounded-full bg-slate-100" />
      </div>
      <div className="mt-5 h-6 w-2/3 rounded bg-slate-200" />
      <div className="mt-3 h-3 w-full rounded bg-slate-100" />
      <div className="mt-2 h-3 w-4/5 rounded bg-slate-100" />
      <div className="mt-6 h-3 w-full rounded bg-slate-100" />
      <div className="mt-5 flex justify-between">
        <div className="h-9 w-28 rounded-lg bg-slate-100" />
        <div className="h-9 w-28 rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

export default function EmployeeProjectsView({ currentUser, token }) {
  const [myProjects, setMyProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setError("Sign in to view your projects.");
      return undefined;
    }

    let active = true;
    const refreshProjects = async () => {
      try {
        const response = await fetch(`${API_BASE}/v1/projects`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await response.json().catch(() => []);
        if (!response.ok)
          throw new Error(payload.error || "Unable to load assigned projects.");
        if (active) {
          setMyProjects(Array.isArray(payload) ? payload : []);
          setError("");
        }
      } catch (loadError) {
        if (active)
          setError(loadError.message || "Unable to load assigned projects.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void refreshProjects();
    const socket = io(SOCKET_URL, { auth: { token } });
    [
      "project_created",
      "project_updated",
      "project_deleted",
      "sprint_created",
      "sprint_updated",
      "task_created",
      "task_updated",
      "task_deleted",
    ].forEach((eventName) => {
      socket.on(eventName, refreshProjects);
    });
    return () => {
      active = false;
      socket.disconnect();
    };
  }, [token]);

  const userId = idOf(currentUser?.id || currentUser?._id);

  return (
    <div className="space-y-6 font-sans">
      <header className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-indigo-50/70 p-6 shadow-sm sm:p-8">
        <div className="absolute -right-8 -top-16 h-48 w-48 rounded-full bg-blue-100/40 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-700">
              <FolderKanban className="h-3.5 w-3.5" />
              Project workspace
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">
              My Projects
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[#475569]">
              Your assigned workspaces, team progress and delivery timelines.
            </p>
          </div>
          {!loading && (
            <div className="rounded-xl border border-white bg-white/80 px-4 py-3 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Assigned projects
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#2563EB]">
                {myProjects.length}
              </p>
            </div>
          )}
        </div>
      </header>

      {error && !myProjects.length && !loading && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-medium text-rose-700"
        >
          {error}
        </div>
      )}
      {error && myProjects.length > 0 && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          Project updates could not be refreshed. Showing the last loaded data.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {loading &&
          !myProjects.length &&
          Array.from({ length: 4 }, (_, index) => (
            <ProjectSkeleton key={index} />
          ))}
        {!loading && !error && myProjects.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm sm:col-span-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <FolderKanban className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-800">
              No assigned projects yet
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Projects assigned to you will appear here.
            </p>
          </div>
        )}
        {myProjects.map((project) => {
          const lead =
            project.lead && typeof project.lead === "object"
              ? project.lead
              : null;
          const members = Array.isArray(project.members)
            ? project.members.filter(
                (member) => member && typeof member === "object",
              )
            : [];
          const teamMembers =
            lead && !members.some((member) => idOf(member) === idOf(lead))
              ? [lead, ...members]
              : members;
          const taskCount = Number(project.totalTasks) || 0;
          const completedCount = Number(project.completedTasks) || 0;
          const progress = Number(project.progressPercent) || 0;
          const memberLabel = teamMembers.length === 1 ? "member" : "members";
          const activeSprintCount = Number(project.activeSprints) || 0;
          const sprintLabel =
            activeSprintCount === 1 ? "active sprint" : "active sprints";
          const isLead = idOf(project.lead) === userId;
          const status = String(project.status || "Active");
          const priority = String(project.priority || "");
          return (
            <article
              key={project._id}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg hover:shadow-blue-900/5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-mono text-xs font-extrabold tracking-wide text-blue-700">
                  {project.key}
                </span>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${statusClasses[status.toLowerCase()] || "border-slate-200 bg-slate-50 text-slate-700"}`}
                  >
                    {status}
                  </span>
                  {priority && (
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${priorityClasses[priority.toLowerCase()] || "border-indigo-200 bg-indigo-50 text-indigo-700"}`}
                    >
                      {priority} priority
                    </span>
                  )}
                </div>
              </div>

              <h2
                className="mt-4 truncate text-lg font-extrabold tracking-tight text-slate-900"
                title={project.name}
              >
                {project.name}
              </h2>
              <p className="mt-1 min-h-10 line-clamp-2 break-words text-xs leading-5 text-slate-500">
                {project.description ||
                  "No project description has been added."}
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  {lead?.avatar ? (
                    <img
                      src={lead.avatar}
                      alt=""
                      className="h-9 w-9 rounded-xl object-cover ring-2 ring-white"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-500 text-xs font-bold text-white">
                      {initials(lead?.name)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Project lead
                    </p>
                    <p className="truncate text-xs font-bold text-slate-800">
                      {lead?.name || "Not assigned"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Your role
                    </p>
                    <p className="mt-0.5 text-xs font-bold text-slate-800">
                      {isLead ? "Project Lead" : "Team Member"}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${isLead ? "bg-violet-100 text-violet-700" : "bg-blue-100 text-blue-700"}`}
                  >
                    {isLead ? "Lead" : "Member"}
                  </span>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-slate-100 bg-white p-3.5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Task progress
                  </span>
                  <span className="text-xs font-extrabold tabular-nums text-slate-800">
                    {progress}%{" "}
                    <span className="font-medium text-slate-400">
                      ({completedCount}/{taskCount})
                    </span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-500 transition-[width] duration-500"
                    style={{
                      width: `${Math.min(100, Math.max(0, progress))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-3">
                  <div
                    className="flex items-center"
                    aria-label={`${teamMembers.length} ${memberLabel}`}
                  >
                    {teamMembers.slice(0, 4).map((member, index) => (
                      <span
                        key={idOf(member)}
                        className="relative -ml-2 first:ml-0"
                        style={{ zIndex: 5 - index }}
                        title={member.name}
                      >
                        {member.avatar ? (
                          <img
                            src={member.avatar}
                            alt={member.name || ""}
                            className="h-7 w-7 rounded-full border-2 border-white object-cover"
                          />
                        ) : (
                          <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-200 text-[9px] font-bold text-slate-600">
                            {initials(member.name)}
                          </span>
                        )}
                      </span>
                    ))}
                    {teamMembers.length > 4 && (
                      <span
                        className="relative -ml-2 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-indigo-100 text-[9px] font-bold text-indigo-700"
                        title={`${teamMembers.length - 4} more team members`}
                      >
                        +{teamMembers.length - 4}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                    <UsersRound className="h-3.5 w-3.5 text-slate-400" />
                    {teamMembers.length} {memberLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                    <Layers3 className="h-3.5 w-3.5 text-violet-500" />
                    {activeSprintCount} {sprintLabel}
                  </span>
                </div>
                <div className="flex w-full items-center justify-between gap-3 text-[10px] font-medium text-slate-500 sm:w-auto sm:justify-end">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <CalendarDays className="h-3 w-3 text-blue-500" />
                    {formatDate(project.startDate)}
                  </span>
                  <span className="text-slate-300">→</span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Clock3 className="h-3 w-3 text-violet-500" />
                    {formatDate(project.endDate)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <Link
                  to={`/employee/projects/${encodeURIComponent(project._id)}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
                >
                  View Project{" "}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
