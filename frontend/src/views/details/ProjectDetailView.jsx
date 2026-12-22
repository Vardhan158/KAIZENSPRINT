import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  Briefcase,
  Kanban,
  CheckSquare,
  Zap,
  ArrowLeft,
  ListTodo,
  CircleCheck,
  Users,
  Rocket,
  CalendarDays,
  Gauge,
  Mail,
  Hash,
  Search,
  Plus,
  Eye,
  Target,
  Layers3,
  Pencil,
  Trash2,
  Archive,
  ClipboardCheck,
  Download,
} from "lucide-react";
import KanbanBoardView from "../KanbanBoardView";
import TaskBacklogView from "../TaskBacklogView";
import CreateSprintModal from "../../modals/CreateSprintModal";
import EditSprintModal from "../../modals/EditSprintModal";
import EditProjectModal from "../../modals/EditProjectModal";
import { formatDate } from "../../utils/dateFormatter";
import toast from "../../utils/toast";
import { API_BASE } from "../../config/api";

const getInitials = (name = "") =>
  String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";

function ProjectOverviewSkeleton() {
  return (
    <div
      className="space-y-5 animate-pulse"
      aria-label="Loading project overview"
      role="status"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[...Array(4)].map((_, index) => (
          <div
            key={index}
            className="h-28 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-100 to-white"
          />
        ))}
      </div>
      <div className="h-32 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="h-4 w-40 rounded bg-slate-100" />
        <div className="mt-5 h-3 rounded-full bg-slate-100" />
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="h-64 rounded-2xl border border-slate-200 bg-white xl:col-span-2" />
        <div className="h-64 rounded-2xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}

function InfoItem({ icon: Icon, label, value }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <span className="mt-0.5 rounded-lg bg-white p-2 text-[#2563EB] shadow-sm ring-1 ring-slate-100">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <p className="mt-1 break-words text-xs font-semibold text-slate-800">
          {value || "Not specified"}
        </p>
      </div>
    </div>
  );
}

const statusStyle = {
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Completed: "bg-blue-50 text-blue-700 border-blue-200",
  "On Hold": "bg-amber-50 text-amber-700 border-amber-200",
  Planning: "bg-purple-50 text-purple-700 border-purple-200",
  Planned: "bg-purple-50 text-purple-700 border-purple-200",
  "In Review": "bg-cyan-50 text-cyan-700 border-cyan-200",
  Archived: "bg-slate-100 text-slate-600 border-slate-200",
  Cancelled: "bg-rose-50 text-rose-700 border-rose-200",
};
const priorityStyle = {
  Low: "bg-slate-50 text-slate-600 border-slate-200",
  Medium: "bg-blue-50 text-blue-700 border-blue-200",
  High: "bg-indigo-50 text-indigo-700 border-indigo-200",
  Critical: "bg-violet-50 text-violet-700 border-violet-200",
  "Not set": "bg-slate-50 text-slate-600 border-slate-200",
};

export default function ProjectDetailView({
  projects = [],
  tasks = [],
  sprints = [],
  users = [],
  bugs = [],
  currentUser,
  fetchAllData,
  token,
  subTab = "overview",
  loading = false,
}) {
  const { id } = useParams();
  const routeSection = useParams().section;
  const activeTab = routeSection || subTab;
  const [showCreateSprintModal, setShowCreateSprintModal] = useState(false);
  const [editingProject, setEditingProject] = useState(false);
  const [activity, setActivity] = useState([]);
  const [completionData, setCompletionData] = useState(null);
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [acceptanceVerified, setAcceptanceVerified] = useState(false);
  const [approvedExceptions, setApprovedExceptions] = useState({});
  const [completionBusy, setCompletionBusy] = useState(false);
  const project =
    projects.find((p) => p._id === id || p.key === id) || projects[0];

  useEffect(() => {
    if (!project?._id || activeTab !== "activity" || !token) return;
    const controller = new AbortController();
    fetch(`${API_BASE}/projects/${project._id}/activity`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : []))
      .then((records) => setActivity(Array.isArray(records) ? records : []))
      .catch((error) => {
        if (error.name !== "AbortError") setActivity([]);
      });
    return () => controller.abort();
  }, [activeTab, project?._id, token]);

  useEffect(() => {
    if (!project?._id || activeTab !== "reports" || !token) return;
    const controller = new AbortController();
    fetch(`${API_BASE}/projects/${project._id}/completion-review`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) =>
        response.ok
          ? response.json()
          : Promise.reject(
              new Error("Could not load project completion review."),
            ),
      )
      .then(setCompletionData)
      .catch((error) => {
        if (error.name !== "AbortError") toast.error(error.message);
      });
    return () => controller.abort();
  }, [activeTab, project?._id, token, project?.status]);

  const handleCompleteProject = async () => {
    const report = completionData?.report;
    const requiredRecords = [
      ...(report?.incompleteTasks || []).map((item) => ({
        type: "task",
        item,
      })),
      ...(report?.unresolvedBugs || []).map((item) => ({ type: "bug", item })),
    ];
    const exceptions = requiredRecords.map(({ type, item }) => ({
      recordType: type,
      recordId: item._id,
      reason: approvedExceptions[`${type}:${item._id}`]?.reason || "",
    }));
    if (
      requiredRecords.some(
        ({ type, item }) =>
          !approvedExceptions[`${type}:${item._id}`]?.approved ||
          !String(
            approvedExceptions[`${type}:${item._id}`]?.reason || "",
          ).trim(),
      )
    ) {
      toast.warning(
        "Approve each unfinished task or unresolved bug and add its exception reason.",
      );
      return;
    }
    setCompletionBusy(true);
    try {
      const response = await fetch(
        `${API_BASE}/projects/${project._id}/complete`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            acceptanceCriteriaVerified: acceptanceVerified,
            deliveryNotes,
            approvedExceptions: exceptions,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not complete project.");
      await fetchAllData?.();
      setCompletionData((current) =>
        current
          ? {
              ...current,
              status: "Completed",
              completionReview: result.completionReview,
              report: result.completionReview?.snapshot || current.report,
            }
          : current,
      );
      toast.success("Project completed and final delivery snapshot saved.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setCompletionBusy(false);
    }
  };

  const handleArchiveProject = async () => {
    setCompletionBusy(true);
    try {
      const response = await fetch(
        `${API_BASE}/projects/${project._id}/archive`,
        { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not archive project.");
      await fetchAllData?.();
      setCompletionData((current) =>
        current
          ? {
              ...current,
              status: "Archived",
              completionReview: result.completionReview,
            }
          : current,
      );
      toast.success("Project archived. Historical records remain available.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setCompletionBusy(false);
    }
  };

  const handleDownloadFinalReport = async () => {
    try {
      const response = await fetch(
        `${API_BASE}/projects/${project._id}/final-report`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok)
        throw new Error("Could not generate the final project report.");
      const report = await response.json();
      const blob = new Blob([JSON.stringify(report, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.key.toLowerCase()}-final-report.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error.message);
    }
  };

  if (loading && activeTab === "overview") return <ProjectOverviewSkeleton />;

  if (!project) {
    return (
      <div className="p-8 text-center text-[#475569] space-y-4">
        <p>Project not found.</p>
        <Link
          to="/admin/projects"
          className="text-[#2563EB] underline text-sm font-semibold"
        >
          Back to Projects Workspace
        </Link>
      </div>
    );
  }

  const projectTasks = tasks.filter(
    (t) => String(t.projectId?._id || t.projectId) === String(project._id),
  );
  const projectBugs = bugs.filter(
    (bug) =>
      String(bug.projectId?._id || bug.projectId) === String(project._id),
  );
  const projectSprints = sprints.filter((s) => {
    const targetProjId = String(project._id);
    const primaryProjId = String(s.projectId?._id || s.projectId || "");
    const altProjIds = (Array.isArray(s.projectIds) ? s.projectIds : []).map(
      (p) => String(p?._id || p || "")
    );
    return primaryProjId === targetProjId || altProjIds.includes(targetProjId);
  });
  const completedTasks = projectTasks.filter(
    (task) => String(task.status || "").toLowerCase() === "done",
  ).length;
  const progress = projectTasks.length
    ? Math.round((completedTasks / projectTasks.length) * 100)
    : 0;
  const activeSprints = projectSprints.filter(
    (sprint) => String(sprint.status || "").toLowerCase() === "active",
  ).length;
  const projectMembers = (Array.isArray(project.members) ? project.members : [])
    .map((member) => {
      if (member && typeof member === "object") return member;
      return users.find((user) => String(user._id) === String(member)) || null;
    })
    .filter(Boolean);
  const leadId = String(project.lead?._id || project.lead || "");
  const projectLead =
    project.lead && typeof project.lead === "object"
      ? project.lead
      : users.find((user) => String(user._id) === leadId);
  const teamMembers =
    projectLead &&
    !projectMembers.some((member) => String(member._id) === leadId)
      ? [projectLead, ...projectMembers]
      : projectMembers;
  const projectMetrics = [
    {
      label: "Total Tasks",
      value: projectTasks.length,
      icon: ListTodo,
      tone: "text-blue-600 bg-blue-50",
      accent: "from-blue-50/80",
    },
    {
      label: "Completed Tasks",
      value: completedTasks,
      icon: CircleCheck,
      tone: "text-emerald-600 bg-emerald-50",
      accent: "from-emerald-50/80",
    },
    {
      label: "Active Sprints",
      value: activeSprints,
      icon: Rocket,
      tone: "text-indigo-600 bg-indigo-50",
      accent: "from-indigo-50/80",
    },
    {
      label: "Team Members",
      value: teamMembers.length,
      icon: Users,
      tone: "text-violet-600 bg-violet-50",
      accent: "from-violet-50/80",
    },
  ];

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Top Header */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center space-x-3">
            <Link
              to="/admin/projects"
              className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-md border border-blue-200 uppercase">
              {project.key}
            </span>
            <h2 className="text-2xl font-extrabold text-[#0F172A]">
              {project.name}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {String(currentUser?.role || "").toLowerCase() === "admin" && (
            <button
              type="button"
              onClick={() => setEditingProject(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit Project
            </button>
          )}
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${priorityStyle[project.priority] || priorityStyle["Not set"]}`}
          >
            {project.priority || "Not set"} Priority
          </span>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-bold ${statusStyle[project.status] || statusStyle.Active}`}
          >
            {project.status || "Active"}
          </span>
        </div>
      </div>

      {/* Sub Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        <Link
          to={`/admin/projects/${project._id}`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            activeTab === "overview"
              ? "border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          <Briefcase className="w-4 h-4" />
          <span>Overview</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/backlog`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            activeTab === "backlog"
              ? "border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          <CheckSquare className="w-4 h-4" />
          <span>Project Backlog</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/sprints`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            activeTab === "sprints"
              ? "border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          <Zap className="w-4 h-4" />
          <span>Sprint Planning</span>
        </Link>
        <Link
          to={`/admin/projects/${project._id}/board`}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            activeTab === "board"
              ? "border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 text-[#2563EB] font-bold shadow-sm"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          <Kanban className="w-4 h-4" />
          <span>Scrum Board</span>
        </Link>
        {[
          ["team", "Team"],
          ["epics", "Epics"],
          ["tasks", "Tasks"],
          ["bugs", "Bugs"],
          ["time-logs", "Time Logs"],
          ["reports", "Reports"],
          ["activity", "Activity"],
        ].map(([section, label]) => (
          <Link
            key={section}
            to={`/admin/projects/${project._id}/${section}`}
            className={`rounded-xl px-4 py-2.5 text-xs font-semibold transition ${activeTab === section ? "border border-blue-200 bg-blue-50 font-bold text-[#2563EB]" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </div>

      {/* View Switch */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {projectMetrics.map(
              ({ label, value, icon: Icon, tone, accent }) => (
                <article
                  key={label}
                  className={`group relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br ${accent} via-white to-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md motion-reduce:transform-none motion-reduce:transition-none`}
                >
                  <div
                    aria-hidden="true"
                    className="absolute -right-7 -top-8 h-24 w-24 rounded-full bg-white/70 blur-2xl"
                  />
                  <div className="relative flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        {label}
                      </p>
                      <p className="mt-3 text-3xl font-extrabold tabular-nums tracking-tight text-slate-900">
                        {value}
                      </p>
                    </div>
                    <span
                      className={`rounded-xl p-2.5 ${tone} transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                </article>
              ),
            )}
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Delivery progress
                </p>
                <h3 className="mt-1 text-base font-bold text-slate-900">
                  Overall project progress
                </h3>
              </div>
              <div className="text-right">
                <span className="text-2xl font-extrabold tabular-nums text-[#2563EB]">
                  {progress}%
                </span>
                <p className="text-xs text-slate-500">
                  {completedTasks} of {projectTasks.length} tasks complete ·
                  completed ÷ total
                </p>
              </div>
            </div>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-indigo-500 to-violet-500 transition-[width] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${progress}%` }}
              />
            </div>
            {projectTasks.length === 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Progress will appear when tasks are added to this project.
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h3 className="mb-3 text-base font-bold">Project milestones</h3>
            {(project.milestones || []).length ? (
              <div className="divide-y divide-slate-100">
                {project.milestones.map((milestone, index) => (
                  <div
                    key={`${milestone.name}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <span className="font-semibold">{milestone.name}</span>
                    <span className="text-slate-500">
                      {milestone.dueDate
                        ? formatDate(milestone.dueDate)
                        : "No due date"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1">
                      {milestone.status || "Planned"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Add milestones from Edit Project.
              </p>
            )}
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-3">
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 xl:col-span-2">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#2563EB]">
                    Workspace
                  </p>
                  <h3 className="mt-1 text-base font-bold text-slate-900">
                    Project information
                  </h3>
                </div>
                <span
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${priorityStyle[project.priority] || priorityStyle["Not set"]}`}
                >
                  {project.priority || "Not set"} priority
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                {project.description ||
                  "No project description has been added."}
              </p>
              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2">
                <InfoItem
                  icon={CalendarDays}
                  label="Project timeline"
                  value={`${formatDate(project.startDate)} – ${formatDate(project.endDate)}`}
                />
                <InfoItem
                  icon={Gauge}
                  label="Methodology"
                  value={project.methodology || "Not specified"}
                />
                <InfoItem
                  icon={Briefcase}
                  label="Project status"
                  value={project.status || "Active"}
                />
                <InfoItem icon={Hash} label="Project key" value={project.key} />
                <InfoItem
                  icon={Users}
                  label="Department"
                  value={project.department}
                />
              </div>
            </section>

            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-600">
                    People
                  </p>
                  <h3 className="mt-1 text-base font-bold text-slate-900">
                    Project team
                  </h3>
                </div>
                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold tabular-nums text-violet-700">
                  {teamMembers.length}{" "}
                  {teamMembers.length === 1 ? "member" : "members"}
                </span>
              </div>
              {teamMembers.length > 0 ? (
                <div className="grid grid-cols-1 gap-3">
                  {teamMembers.map((member, index) => {
                    const isLead = String(member._id) === leadId;
                    return (
                      <article
                        key={
                          member._id ||
                          `${member.email || member.name}-${index}`
                        }
                        className={`group flex min-w-0 items-center gap-3 rounded-xl border p-3 transition duration-150 hover:-translate-y-px hover:shadow-sm motion-reduce:transform-none motion-reduce:transition-none ${isLead ? "border-blue-200 bg-gradient-to-r from-blue-50/80 to-indigo-50/40" : "border-slate-200 bg-slate-50/60 hover:border-slate-300"}`}
                      >
                        {member.avatar ? (
                          <img
                            src={member.avatar}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-[#2563EB] ring-2 ring-white shadow-sm"
                          >
                            {getInitials(member.name)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <p className="max-w-full truncate text-xs font-bold text-slate-900">
                              {member.name || "Team Member"}
                            </p>
                            {isLead && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#2563EB]">
                                Project Lead
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[10px] text-slate-500">
                            {member.designation || "Team Member"}
                            {member.employeeId ? ` · ${member.employeeId}` : ""}
                          </p>
                          {member.email && (
                            <p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[10px] text-slate-500">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="truncate">{member.email}</span>
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500">
                  No team members are assigned yet.
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {(activeTab === "backlog" || activeTab === "tasks") && (
        <TaskBacklogView
          tasks={projectTasks}
          users={users}
          projects={projects}
          sprints={sprints}
          currentUser={currentUser}
          token={token}
          fetchAllData={fetchAllData}
          fixedProjectId={project._id}
        />
      )}

      {activeTab === "team" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="mb-4 text-base font-bold">Project Team</h3>
          <p className="mb-4 text-xs text-slate-500">
            The project manager and members are configured in Edit Project.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {teamMembers.map((member) => (
              <div
                key={member._id}
                className="rounded-xl border border-slate-200 p-4"
              >
                <p className="font-semibold">{member.name}</p>
                <p className="text-xs text-slate-500">
                  {member.designation || member.email}
                  {String(member._id) === leadId ? " · Project Manager" : ""}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeTab === "epics" && (
        <ProjectIssueList
          title="Project Epics"
          items={projectTasks.filter(
            (task) => String(task.type || "").toLowerCase() === "epic",
          )}
        />
      )}
      {activeTab === "bugs" && (
        <ProjectIssueList title="Project Bugs" items={projectBugs} />
      )}
      {activeTab === "time-logs" && <ProjectTimeLogs tasks={projectTasks} />}
      {activeTab === "reports" && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  Project completion review
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Review delivery scope, open work, bugs, and actual effort
                  before closure.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadFinalReport}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Generate final report
              </button>
            </div>
            {completionData?.report && (
              <>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoItem
                    icon={Layers3}
                    label="Epics / Stories"
                    value={`${completionData.report.summary.epics} / ${completionData.report.summary.stories}`}
                  />
                  <InfoItem
                    icon={CheckSquare}
                    label="Incomplete Tasks"
                    value={completionData.report.summary.incompleteTasks}
                  />
                  <InfoItem
                    icon={Target}
                    label="Unresolved Bugs"
                    value={completionData.report.summary.unresolvedBugs}
                  />
                  <InfoItem
                    icon={Gauge}
                    label="Estimated / Actual Hours"
                    value={`${completionData.report.summary.estimatedHours}h / ${completionData.report.summary.actualHours}h`}
                  />
                </div>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h4 className="text-xs font-bold">
                      Epics ({completionData.report.epics?.length || 0})
                    </h4>
                    <div className="mt-2 divide-y divide-slate-100">
                      {(completionData.report.epics || []).map((item) => (
                        <p key={item._id} className="py-2 text-xs">
                          <b>{item.taskId}</b> · {item.title}{" "}
                          <span className="float-right text-slate-500">
                            {item.status}
                          </span>
                        </p>
                      ))}
                      {!completionData.report.epics?.length && (
                        <p className="py-2 text-xs text-slate-500">No Epics.</p>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h4 className="text-xs font-bold">
                      User Stories ({completionData.report.stories?.length || 0}
                      )
                    </h4>
                    <div className="mt-2 divide-y divide-slate-100">
                      {(completionData.report.stories || []).map((item) => (
                        <p key={item._id} className="py-2 text-xs">
                          <b>{item.taskId}</b> · {item.title}{" "}
                          <span className="float-right text-slate-500">
                            {item.status}
                          </span>
                        </p>
                      ))}
                      {!completionData.report.stories?.length && (
                        <p className="py-2 text-xs text-slate-500">
                          No User Stories.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
                {completionData.status === "Completed" ||
                completionData.status === "Archived" ? (
                  <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                    <p className="font-bold">
                      {completionData.status} · snapshot preserved
                    </p>
                    <p className="mt-1">
                      Acceptance criteria were verified.{" "}
                      {completionData.completionReview?.approvedExceptions
                        ?.length || 0}{" "}
                      approved exception(s) are recorded.
                    </p>
                    {completionData.completionReview?.deliveryNotes && (
                      <p className="mt-2 whitespace-pre-wrap">
                        {completionData.completionReview.deliveryNotes}
                      </p>
                    )}
                    {completionData.status === "Completed" &&
                      String(currentUser?.role || "").toLowerCase() ===
                        "admin" && (
                        <button
                          type="button"
                          disabled={completionBusy}
                          onClick={handleArchiveProject}
                          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 font-semibold text-white disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" /> Archive project
                        </button>
                      )}
                  </div>
                ) : (
                  <>
                    <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <h4 className="text-sm font-bold">Approved exceptions</h4>
                      <p className="text-xs text-slate-500">
                        Every incomplete task and unresolved bug needs an
                        approved exception and reason.
                      </p>
                      {[
                        ...(completionData.report.incompleteTasks || []).map(
                          (item) => ({ type: "task", item }),
                        ),
                        ...(completionData.report.unresolvedBugs || []).map(
                          (item) => ({ type: "bug", item }),
                        ),
                      ].map(({ type, item }) => {
                        const key = `${type}:${item._id}`;
                        const value = approvedExceptions[key] || {};
                        return (
                          <div
                            key={key}
                            className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[auto_1fr_2fr] sm:items-center"
                          >
                            <label className="flex items-center gap-2 text-xs font-semibold">
                              <input
                                type="checkbox"
                                checked={Boolean(value.approved)}
                                onChange={(event) =>
                                  setApprovedExceptions((current) => ({
                                    ...current,
                                    [key]: {
                                      ...current[key],
                                      approved: event.target.checked,
                                    },
                                  }))
                                }
                              />{" "}
                              Approve
                            </label>
                            <span className="text-xs">
                              <b>{type.toUpperCase()}</b> ·{" "}
                              {item.taskId || item.bugId} · {item.title}
                            </span>
                            <input
                              aria-label={`Exception reason for ${item.title}`}
                              value={value.reason || ""}
                              onChange={(event) =>
                                setApprovedExceptions((current) => ({
                                  ...current,
                                  [key]: {
                                    ...current[key],
                                    reason: event.target.value,
                                  },
                                }))
                              }
                              placeholder="Approved exception reason"
                              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                            />
                          </div>
                        );
                      })}
                      {!completionData.report.incompleteTasks?.length &&
                        !completionData.report.unresolvedBugs?.length && (
                          <p className="rounded-lg border border-emerald-200 bg-white p-3 text-xs text-emerald-700">
                            No incomplete tasks or unresolved bugs.
                          </p>
                        )}
                    </div>
                    <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={acceptanceVerified}
                        onChange={(event) =>
                          setAcceptanceVerified(event.target.checked)
                        }
                      />{" "}
                      I verified the project acceptance criteria.
                    </label>
                    <label className="mt-4 block text-xs font-semibold text-slate-700">
                      Final delivery notes
                      <textarea
                        value={deliveryNotes}
                        onChange={(event) =>
                          setDeliveryNotes(event.target.value)
                        }
                        rows={4}
                        className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                        placeholder="Record delivered scope, acceptance outcome, and final handoff notes."
                      />
                    </label>
                    {String(currentUser?.role || "").toLowerCase() ===
                      "admin" && (
                      <button
                        type="button"
                        disabled={
                          completionBusy ||
                          !acceptanceVerified ||
                          deliveryNotes.trim().length < 10
                        }
                        onClick={handleCompleteProject}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ClipboardCheck className="h-4 w-4" />
                        {completionBusy ? "Saving review…" : "Complete project"}
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {activeTab === "activity" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="mb-4 text-base font-bold">
            Project Activity ({activity.length})
          </h3>
          {activity.length ? (
            <div className="divide-y divide-slate-100">
              {activity.map((record) => (
                <div key={record._id} className="py-3">
                  <p className="text-xs font-semibold">
                    {String(record.action || "Project updated").replaceAll(
                      "_",
                      " ",
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {record.details || record.entityType} ·{" "}
                    {record.userName || "Workspace"} ·{" "}
                    {formatDate(record.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              No project activity records found.
            </p>
          )}
        </section>
      )}

      {activeTab === "sprints" && (
        <SprintPlanningWorkspace
          project={project}
          projectSprints={projectSprints}
          projectTasks={projectTasks}
          users={users}
          currentUser={currentUser}
          token={token}
          fetchAllData={fetchAllData}
          showCreateSprintModal={showCreateSprintModal}
          onCreateSprint={() => setShowCreateSprintModal(true)}
          onCloseCreateSprint={() => setShowCreateSprintModal(false)}
        />
      )}

      {activeTab === "board" && (
        <KanbanBoardView
          tasks={projectTasks}
          sprints={projectSprints}
          projects={[project]}
          users={users}
          currentUser={currentUser}
          fetchAllData={fetchAllData}
          token={token}
        />
      )}
      {editingProject && (
        <EditProjectModal
          project={project}
          users={users}
          token={token}
          onClose={() => setEditingProject(false)}
          onUpdated={fetchAllData}
        />
      )}
    </div>
  );
}

function ProjectIssueList({ title, items }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="mb-4 text-base font-bold">
        {title} ({items.length})
      </h3>
      {items.length ? (
        <div className="divide-y divide-slate-100">
          {items.map((item) => (
            <div
              key={item._id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div>
                <p className="text-sm font-semibold">{item.title}</p>
                <p className="text-xs text-slate-500">
                  {item.taskId || item.bugId || item.issueKey || "Item"} ·{" "}
                  {item.priority || item.severity || "No priority"}
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                {item.status || item.workflowStatus || "Open"}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          No records are associated with this project.
        </p>
      )}
    </section>
  );
}

function ProjectTimeLogs({ tasks }) {
  const logs = tasks.flatMap((task) =>
    (task.workLogs || []).map((log) => ({
      ...log,
      taskId: task.taskId,
      taskTitle: task.title,
    })),
  );
  const totalHours = logs.reduce(
    (sum, log) => sum + (Number(log.hours) || 0),
    0,
  );
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-base font-bold">
          Project Time Logs ({logs.length})
        </h3>
        <span className="text-sm font-semibold text-blue-700">
          {totalHours} h logged
        </span>
      </div>
      {logs.length ? (
        <div className="divide-y divide-slate-100">
          {logs.map((log, index) => (
            <div
              key={log._id || `${log.taskId}-${index}`}
              className="flex flex-wrap justify-between gap-3 py-3 text-xs"
            >
              <span className="font-semibold">
                {log.taskId} · {log.taskTitle}
              </span>
              <span>{log.hours || 0} h</span>
              <span className="text-slate-500">
                {log.note || log.description || ""}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          No time-log records are included with the project task data.
        </p>
      )}
    </section>
  );
}

function SprintPlanningWorkspace({
  project,
  projectSprints,
  projectTasks,
  users,
  currentUser,
  token,
  fetchAllData,
  showCreateSprintModal,
  onCreateSprint,
  onCloseCreateSprint,
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [editingSprint, setEditingSprint] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deletingSprint, setDeletingSprint] = useState(false);
  const isAdmin = String(currentUser?.role || "").toLowerCase() === "admin";
  const getSprintCategory = (sprint) => {
    const status = String(sprint.status || "").toLowerCase();
    if (status === "active") return "Active";
    if (status === "completed") return "Completed";
    return "Planned";
  };
  const plannedCount = projectSprints.filter(
    (sprint) => getSprintCategory(sprint) === "Planned",
  ).length;
  const activeCount = projectSprints.filter(
    (sprint) => getSprintCategory(sprint) === "Active",
  ).length;
  const completedCount = projectSprints.filter(
    (sprint) => getSprintCategory(sprint) === "Completed",
  ).length;
  const stats = [
    {
      label: "Total Sprints",
      value: projectSprints.length,
      icon: Layers3,
      tone: "blue",
    },
    {
      label: "Planned",
      value: plannedCount,
      icon: CalendarDays,
      tone: "violet",
    },
    { label: "Active", value: activeCount, icon: Rocket, tone: "emerald" },
    {
      label: "Completed",
      value: completedCount,
      icon: CircleCheck,
      tone: "indigo",
    },
  ];
  const filteredSprints = projectSprints.filter((sprint) => {
    const query = search.trim().toLowerCase();
    const matchesSearch =
      !query ||
      [sprint.name, sprint.goal, sprint.sprintId, sprint.sprintCode].some(
        (value) =>
          String(value || "")
            .toLowerCase()
            .includes(query),
      );
    return (
      matchesSearch &&
      (statusFilter === "All" || getSprintCategory(sprint) === statusFilter)
    );
  });
  const initialMembers = project.lead
    ? [String(project.lead?._id || project.lead)]
    : [];
  const handleDeleteSprint = async () => {
    if (!pendingDelete || deletingSprint) return;
    setDeletingSprint(true);
    try {
      const response = await fetch(`${API_BASE}/sprints/${pendingDelete._id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to delete sprint.");
      toast.success("Planned sprint deleted.");
      setPendingDelete(null);
      await fetchAllData?.();
    } catch (error) {
      toast.error(error.message || "Unable to delete sprint.");
    } finally {
      setDeletingSprint(false);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-blue-50/60 p-5 shadow-sm sm:p-6">
        <div className="absolute -right-10 -top-16 h-40 w-40 rounded-full bg-violet-100/50 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-blue-700">
              <Target className="h-3.5 w-3.5" />
              Sprint workspace
            </div>
            <h3 className="mt-2 text-xl font-extrabold tracking-tight text-[#0F172A]">
              Sprint Planning
            </h3>
            <p className="mt-1 text-xs text-[#475569]">
              Plan and track delivery cycles for {project.name}.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={onCreateSprint}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" />
              Create Sprint
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tone }) => {
          const colors = {
            blue: "from-blue-50/80 text-blue-600 bg-blue-50",
            violet: "from-violet-50/80 text-violet-600 bg-violet-50",
            emerald: "from-emerald-50/80 text-emerald-600 bg-emerald-50",
            indigo: "from-indigo-50/80 text-indigo-600 bg-indigo-50",
          }[tone];
          return (
            <article
              key={label}
              className={`rounded-2xl border border-slate-200 bg-gradient-to-br ${colors.split(" ")[0]} via-white to-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  {label}
                </p>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-xl ${colors.split(" ").slice(2).join(" ")}`}
                >
                  <Icon className={`h-4 w-4 ${colors.split(" ")[1]}`} />
                </span>
              </div>
              <p className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-slate-900">
                {value}
              </p>
            </article>
          );
        })}
      </div>

      {projectSprints.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search sprints by name, goal or key..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-800 outline-none transition focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <label className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Status
            </span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-800 outline-none"
            >
              <option>All</option>
              <option>Planned</option>
              <option>Active</option>
              <option>Completed</option>
            </select>
          </label>
        </div>
      )}

      {projectSprints.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center shadow-sm sm:py-12">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-50 to-violet-50 text-blue-600">
            <CalendarDays className="h-6 w-6" />
          </span>
          <h4 className="mt-4 text-base font-extrabold text-slate-900">
            No sprints planned yet
          </h4>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-500">
            Create the first sprint for {project.name} to organize work into a
            focused delivery cycle.
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={onCreateSprint}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create Sprint
            </button>
          )}
        </section>
      ) : filteredSprints.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
          <p className="text-sm font-bold text-slate-800">
            No matching sprints
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try another search or status filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStatusFilter("All");
            }}
            className="mt-3 text-xs font-bold text-blue-600 hover:text-blue-700"
          >
            Clear filters
          </button>
        </section>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredSprints.map((sprint) => {
            const isCompletedSprint =
              String(sprint.status || "").toLowerCase() === "completed";
            const closureSnapshot = sprint.closureSnapshot || null;
            const historicalSnapshotUnavailable =
              isCompletedSprint && !closureSnapshot;
            const sprintTasks = isCompletedSprint
              ? (closureSnapshot?.committedTasks || []).map((task) => ({
                  ...task,
                  _id: task.taskMongoId || task._id,
                }))
              : projectTasks.filter(
                  (task) =>
                    String(task.sprintId?._id || task.sprintId || "") ===
                    String(sprint._id),
                );
            const taskCount = historicalSnapshotUnavailable
              ? null
              : isCompletedSprint
                ? Number(closureSnapshot.committedTaskCount) || 0
                : sprintTasks.length;
            const completedTasks = historicalSnapshotUnavailable
              ? null
              : isCompletedSprint
                ? Number(closureSnapshot.completedTaskCount) || 0
                : sprintTasks.filter(
                    (task) =>
                      String(task.status || "").toLowerCase() === "done",
                  ).length;
            const progress = historicalSnapshotUnavailable
              ? null
              : isCompletedSprint
                ? Number(closureSnapshot.completionPercentage) || 0
                : taskCount
                  ? Math.round((completedTasks / taskCount) * 100)
                  : 0;
            const category = getSprintCategory(sprint);
            const statusClass =
              category === "Active"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : category === "Completed"
                  ? "border-blue-200 bg-blue-50 text-blue-700"
                  : "border-violet-200 bg-violet-50 text-violet-700";
            return (
              <article
                key={sprint._id}
                className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg hover:shadow-blue-900/5 sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex max-w-[60%] items-center truncate rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-[10px] font-bold text-blue-700">
                    {sprint.sprintId || sprint.sprintCode}
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide ${statusClass}`}
                  >
                    {sprint.status || "planning"}
                  </span>
                </div>
                <h4
                  className="mt-3 truncate text-base font-extrabold tracking-tight text-slate-900"
                  title={sprint.name}
                >
                  {sprint.name}
                </h4>
                <div className="mt-2 flex items-start gap-2 rounded-xl bg-slate-50/80 p-3">
                  <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
                  <p className="line-clamp-2 break-words text-xs leading-5 text-slate-600">
                    {sprint.goal || "No sprint goal added."}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5 text-blue-500" />
                    {formatDate(sprint.startDate)} –{" "}
                    {formatDate(sprint.endDate)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ListTodo className="h-3.5 w-3.5 text-indigo-500" />
                    {historicalSnapshotUnavailable
                      ? "Historical task data unavailable"
                      : `${taskCount} committed tasks`}
                  </span>
                </div>
                {sprintTasks.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {sprintTasks.slice(0, 3).map((task) => (
                      <div
                        key={task._id}
                        className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5"
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${String(task.status || "").toLowerCase() === "done" ? "bg-emerald-500" : "bg-blue-500"}`}
                        />
                        <span className="shrink-0 font-mono text-[9px] font-bold text-blue-700">
                          {task.taskId}
                        </span>
                        <span
                          className="truncate text-[10px] font-medium text-slate-600"
                          title={task.title}
                        >
                          {task.title}
                        </span>
                      </div>
                    ))}
                    {sprintTasks.length > 3 && (
                      <p className="pl-2 text-[10px] font-semibold text-slate-500">
                        +{sprintTasks.length - 3} more assigned tasks
                      </p>
                    )}
                  </div>
                )}
                <div className="mt-3">
                  <div className="mb-1.5 flex items-center justify-between text-[10px]">
                    <span className="font-bold uppercase tracking-wide text-slate-500">
                      Progress
                    </span>
                    <span className="font-extrabold tabular-nums text-slate-700">
                      {historicalSnapshotUnavailable
                        ? "Snapshot unavailable"
                        : `${progress}%`}{" "}
                      {!historicalSnapshotUnavailable && (
                        <span className="font-medium text-slate-400">
                          ({completedTasks}/{taskCount})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-500 transition-[width] duration-500"
                      style={{ width: `${progress || 0}%` }}
                    />
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1">
                    {isAdmin && category === "Planned" && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingSprint(sprint)}
                          title="Edit planned sprint"
                          aria-label={`Edit ${sprint.name}`}
                          className="rounded-lg p-2 text-slate-500 transition hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(sprint)}
                          title="Delete planned sprint"
                          aria-label={`Delete ${sprint.name}`}
                          className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                  <Link
                    to={`/admin/projects/${project._id}/sprints/${sprint._id}`}
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View Sprint
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showCreateSprintModal && (
        <CreateSprintModal
          projects={[project]}
          users={users}
          tasks={tasks}
          sprints={projectSprints}
          token={token}
          fixedProjectId={project._id}
          fixedProjectName={project.name}
          fixedProjectKey={project.key}
          initialMembers={initialMembers}
          onClose={onCloseCreateSprint}
          onCreated={fetchAllData}
        />
      )}
      {editingSprint && (
        <EditSprintModal
          sprint={editingSprint}
          users={users}
          tasks={tasks}
          sprints={projectSprints}
          token={token}
          onClose={() => setEditingSprint(null)}
          onUpdated={fetchAllData}
        />
      )}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-sprint-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Trash2 className="h-5 w-5" />
            </span>
            <h3
              id="delete-sprint-title"
              className="mt-4 text-lg font-bold text-slate-900"
            >
              Delete planned sprint?
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Delete <strong>{pendingDelete.name}</strong>? Sprints with linked
              tasks, issues or standup history are protected.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deletingSprint}
                onClick={() => setPendingDelete(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingSprint}
                onClick={handleDeleteSprint}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deletingSprint ? "Deletingâ€¦" : "Delete Sprint"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
