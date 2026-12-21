import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FolderKanban,
  Hash,
  Layers3,
  UsersRound,
} from "lucide-react";
import { formatDate } from "../../utils/dateFormatter";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || "https://kaizensprint.onrender.com";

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

function DetailSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-5 w-36 rounded bg-slate-200" />
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="h-6 w-24 rounded bg-blue-100" />
        <div className="mt-4 h-8 w-2/3 rounded bg-slate-200" />
        <div className="mt-3 h-4 w-full rounded bg-slate-100" />
        <div className="mt-2 h-4 w-4/5 rounded bg-slate-100" />
        <div className="mt-5 h-3 w-full rounded bg-slate-100" />
      </section>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="h-28 rounded-2xl border border-slate-200 bg-white p-5"
          >
            <div className="h-3 w-24 rounded bg-slate-100" />
            <div className="mt-5 h-7 w-14 rounded bg-slate-200" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function EmployeeProjectDetailView({ token, currentUser }) {
  const { id } = useParams();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id || !token) {
      setError("Sign in to view this project.");
      setLoading(false);
      return undefined;
    }
    let active = true;
    const refreshOverview = async () => {
      try {
        const response = await fetch(
          `${API_BASE}/v1/projects/${encodeURIComponent(id)}/overview`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const requestError = new Error(
            response.status === 403
              ? "You are not assigned to this project."
              : payload.error || "Unable to load this project.",
          );
          requestError.status = response.status;
          throw requestError;
        }
        if (active) {
          setOverview(payload);
          setError("");
        }
      } catch (loadError) {
        if (active) {
          if (loadError.status === 403 || loadError.status === 404)
            setOverview(null);
          setError(loadError.message || "Unable to load this project.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    void refreshOverview();
    const socket = io(SOCKET_URL, { auth: { token } });
    [
      "project_created",
      "project_updated",
      "project_deleted",
      "task_created",
      "task_updated",
      "task_deleted",
      "sprint_created",
      "sprint_updated",
      "sprint_deleted",
    ].forEach((eventName) => {
      socket.on(eventName, refreshOverview);
    });
    return () => {
      active = false;
      socket.disconnect();
    };
  }, [id, token]);

  if (loading && !overview) return <DetailSkeleton />;
  if (error && !overview)
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold text-slate-700">{error}</p>
        <Link
          to="/employee/projects"
          className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-600 hover:text-blue-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to my projects
        </Link>
      </section>
    );

  const project = overview?.project;
  if (!project)
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold text-slate-700">
          Project not found.
        </p>
        <Link
          to="/employee/projects"
          className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to my projects
        </Link>
      </section>
    );

  const members = Array.isArray(project.members)
    ? project.members.filter((member) => member && typeof member === "object")
    : [];
  const lead =
    project.lead && typeof project.lead === "object" ? project.lead : null;
  const teamMembers =
    lead && !members.some((member) => idOf(member) === idOf(lead))
      ? [lead, ...members]
      : members;
  const userId = idOf(currentUser?.id || currentUser?._id);
  const isLead = idOf(project.lead) === userId;
  const totalTasks = Number(overview.totalTasks) || 0;
  const completedTasks = Number(overview.completedTasks) || 0;
  const progress = Number(overview.progressPercent) || 0;
  const status = String(project.status || "Active");
  const priority = String(project.priority || "");

  return (
    <div className="space-y-4 font-sans">
      <Link
        to="/employee/projects"
        className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 transition hover:text-blue-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to My Projects
      </Link>
      {error && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          Could not refresh project data. Showing the last loaded details.
        </div>
      )}

      <section className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-indigo-50/70 p-5 shadow-sm sm:p-6">
        <div className="absolute -right-12 -top-20 h-48 w-48 rounded-full bg-indigo-100/50 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-mono text-xs font-extrabold tracking-wide text-blue-700">
              <Hash className="h-3.5 w-3.5" />
              {project.key}
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${status.toLowerCase() === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : status.toLowerCase() === "completed" ? "border-blue-200 bg-blue-50 text-blue-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
            >
              {status}
            </span>
            {priority && (
              <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-bold uppercase text-violet-700">
                {priority} priority
              </span>
            )}
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${isLead ? "bg-violet-100 text-violet-700" : "bg-blue-100 text-blue-700"}`}
            >
              Your role · {isLead ? "Project Lead" : "Team Member"}
            </span>
          </div>
          <h1 className="mt-3 break-words text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {project.name}
          </h1>
          <p className="mt-2 max-w-4xl whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
            {project.description || "No project description has been added."}
          </p>
          <div className="mt-4 rounded-2xl border border-white/90 bg-white/80 p-3.5 shadow-sm sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Overall project progress
              </span>
              <span className="text-sm font-extrabold tabular-nums text-slate-900">
                {progress}%
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-500 transition-[width] duration-500"
                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] font-medium text-slate-500">
              {completedTasks} of {totalTasks} tasks completed
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard
          icon={<CheckCircle2 className="h-4 w-4 text-blue-600" />}
          label="Task progress"
          value={`${completedTasks} / ${totalTasks}`}
          detail={`${progress}% complete`}
        />
        <MetricCard
          icon={<Layers3 className="h-4 w-4 text-violet-600" />}
          label="Active sprints"
          value={Number(overview.activeSprints) || 0}
          detail="Current project sprints"
        />
        <MetricCard
          icon={<UsersRound className="h-4 w-4 text-indigo-600" />}
          label="Team members"
          value={teamMembers.length}
          detail={`${teamMembers.length} assigned ${teamMembers.length === 1 ? "member" : "members"}`}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Project information
            </h2>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <InfoTile
              icon={<CalendarDays className="h-4 w-4 text-blue-600" />}
              label="Start date"
              value={formatDate(project.startDate)}
            />
            <InfoTile
              icon={<Clock3 className="h-4 w-4 text-violet-600" />}
              label="Expected end date"
              value={formatDate(project.endDate)}
            />
            <InfoTile
              icon={<FolderKanban className="h-4 w-4 text-indigo-600" />}
              label="Methodology"
              value={project.methodology || "Not specified"}
            />
            <InfoTile
              icon={<Hash className="h-4 w-4 text-blue-600" />}
              label="Project key"
              value={project.key}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Project team
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Project lead and assigned teammates
              </p>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-bold text-slate-600">
              {teamMembers.length}{" "}
              {teamMembers.length === 1 ? "member" : "members"}
            </span>
          </div>
          <div className="mt-3 grid gap-2.5">
            {lead && (
              <TeamCard key={`lead-${idOf(lead)}`} member={lead} isLead />
            )}
            {teamMembers
              .filter((member) => idOf(member) !== idOf(lead))
              .map((member) => (
                <TeamCard key={idOf(member)} member={member} isLead={false} />
              ))}
            {!lead && !members.length && (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                No team member details are available.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function MetricCard({ icon, label, value, detail }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {label}
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-50">
          {icon}
        </span>
      </div>
      <p className="mt-3 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900">
        {value}
      </p>
      <p className="mt-1 text-[11px] font-medium text-slate-500">{detail}</p>
    </div>
  );
}

function InfoTile({ icon, label, value }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {label}
        </p>
        <p
          className="mt-1 truncate text-xs font-bold text-slate-800"
          title={value}
        >
          {value || "Not set"}
        </p>
      </div>
    </div>
  );
}

function TeamCard({ member, isLead }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-white p-3 transition hover:border-blue-200 hover:bg-blue-50/30">
      {member.avatar ? (
        <img
          src={member.avatar}
          alt=""
          className="h-10 w-10 shrink-0 rounded-xl object-cover ring-2 ring-slate-100"
        />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-500 text-xs font-bold text-white">
          {initials(member.name)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-extrabold text-slate-800">
          {member.name || "Employee"}
        </p>
        {String(member.designation || "").trim() && (
          <p className="mt-0.5 truncate text-[10px] font-medium text-slate-500">
            {member.designation}
          </p>
        )}
      </div>
      {isLead && (
        <span className="shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-violet-700">
          Project Lead
        </span>
      )}
    </div>
  );
}
