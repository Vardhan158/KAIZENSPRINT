import { useState, useEffect, useRef } from "react";
import {
  Plus,
  Search,
  FolderPlus,
  Eye,
  Pencil,
  Trash2,
  CheckCircle2,
  Clock,
  Layers,
  FolderKanban,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import CreateProjectModal from "../modals/CreateProjectModal";
import EditProjectModal from "../modals/EditProjectModal";
import ConfirmModal from "../modals/ConfirmModal";
import toast from "../utils/toast";
import { getInitials } from "../utils/initials";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || "https://kaizensprint.onrender.com";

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

function AnimatedCount({ value, loading }) {
  const [displayValue, setDisplayValue] = useState(value);
  const previousValue = useRef(value);

  useEffect(() => {
    if (loading) return undefined;
    const from = previousValue.current;
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 0
      : 420;
    if (from === value) return undefined;

    let frameId;
    let startTime;
    const animate = (timestamp) => {
      if (startTime === undefined) startTime = timestamp;
      const progress =
        duration === 0 ? 1 : Math.min((timestamp - startTime) / duration, 1);
      const eased = 1 - (1 - progress) ** 3;
      setDisplayValue(Math.round(from + (value - from) * eased));
      if (progress < 1) frameId = window.requestAnimationFrame(animate);
      else previousValue.current = value;
    };
    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [value, loading]);

  return loading ? (
    <span className="mt-3 block h-8 w-12 animate-pulse rounded-lg bg-slate-200/80" />
  ) : (
    <span className="mt-2 block text-3xl font-extrabold tabular-nums tracking-tight text-[#0F172A]">
      {displayValue}
    </span>
  );
}

export default function ProjectsView({
  projects = [],
  users = [],
  tasks = [],
  currentUser,
  token,
  fetchAllData,
  loading = false,
}) {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [deletingProject, setDeletingProject] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeUsers = Array.isArray(users) ? users : [];

  // Real-time Socket.io Sync for projects
  useEffect(() => {
    if (!token) return;
    const socket = io(SOCKET_URL, { auth: { token } });
    socket.on("project_created", fetchAllData);
    socket.on("project_updated", fetchAllData);
    socket.on("project_deleted", fetchAllData);
    return () => socket.disconnect();
  }, [token, fetchAllData]);

  // Compute KPI metrics dynamically from MongoDB records
  const totalProjects = safeProjects.length;
  const activeProjects = safeProjects.filter(
    (p) => String(p.status || "").toLowerCase() === "active",
  ).length;
  const completedProjects = safeProjects.filter(
    (p) => String(p.status || "").toLowerCase() === "completed",
  ).length;
  const onHoldProjects = safeProjects.filter(
    (p) => String(p.status || "").toLowerCase() === "on hold",
  ).length;

  // Filter projects by search and status
  const filteredProjects = safeProjects.filter((p) => {
    const matchesSearch =
      String(p.name || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(p.key || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(p.description || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(p.lead?.name || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(p.department || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === "All" ||
      String(p.status || "").toLowerCase() === statusFilter.toLowerCase();

    return matchesSearch && matchesStatus;
  });

  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    setDeleting(true);

    try {
      const response = await fetch(
        `${API_BASE}/projects/${deletingProject._id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || "Failed to delete project.");
      }

      toast.success(`${deletingProject.name} deleted successfully.`);
      setDeletingProject(null);
      await fetchAllData();
    } catch (err) {
      toast.error(err.message || "Failed to delete project.");
    } finally {
      setDeleting(false);
    }
  };

  const metrics = [
    {
      label: "Total Projects",
      value: totalProjects,
      icon: FolderKanban,
      iconClass: "bg-blue-50 text-[#2563EB]",
      cardTint: "from-blue-50/70 via-white to-white",
      filterValue: "All",
    },
    {
      label: "Active",
      value: activeProjects,
      icon: Layers,
      iconClass: "bg-emerald-50 text-emerald-600",
      cardTint: "from-emerald-50/70 via-white to-white",
      filterValue: "Active",
    },
    {
      label: "Completed",
      value: completedProjects,
      icon: CheckCircle2,
      iconClass: "bg-indigo-50 text-indigo-600",
      cardTint: "from-indigo-50/70 via-white to-white",
      filterValue: "Completed",
    },
    {
      label: "On Hold",
      value: onHoldProjects,
      icon: Clock,
      iconClass: "bg-violet-50 text-violet-600",
      cardTint: "from-violet-50/70 via-white to-white",
      filterValue: "On Hold",
    },
  ];

  return (
    <section className="space-y-6 font-sans">
      {/* Header Section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Project Management
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Create, manage, and track enterprise projects across workspace
            teams.
          </p>
        </div>
        {currentUser?.role === "admin" && (
          <button
            type="button"
            onClick={() => setShowCreateProjectModal(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-200/70 transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-4 focus:ring-blue-100 cursor-pointer motion-reduce:transform-none motion-reduce:transition-none"
          >
            <Plus className="h-4 w-4" /> Create Project
          </button>
        )}
      </div>

      {/* Clickable KPI Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(
          ({ label, value, icon: Icon, iconClass, cardTint, filterValue }) => {
            const isActive = statusFilter === filterValue;
            return (
              <button
                type="button"
                key={label}
                onClick={() => setStatusFilter(filterValue)}
                aria-pressed={isActive}
                className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] motion-reduce:transform-none motion-reduce:transition-none ${cardTint} ${
                  isActive
                    ? "border-blue-300 shadow-blue-100/70 ring-1 ring-blue-100"
                    : "border-slate-200 hover:border-blue-200"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-gradient-to-br from-white/80 to-transparent blur-2xl transition-opacity duration-200 group-hover:opacity-80 motion-reduce:transition-none"
                />
                <span className="relative flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 transition-colors group-hover:text-slate-700">
                      {label}
                    </span>
                    <AnimatedCount value={value} loading={loading} />
                  </span>
                  <span
                    className={`rounded-xl p-3 shadow-sm transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none ${iconClass}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                </span>
              </button>
            );
          },
        )}
      </div>

      {/* Main Table Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Controls Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-gradient-to-r from-white via-white to-blue-50/40 p-5 md:flex-row md:items-center">
          <label className="relative flex-1">
            <span className="sr-only">Search projects</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by project name, key, lead or description..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-[#0F172A] transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-100"
            />
          </label>
          <label>
            <span className="sr-only">Filter by status</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-w-48 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm text-[#0F172A] transition-colors hover:border-slate-300 focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Completed">Completed</option>
              <option value="On Hold">On Hold</option>
              <option value="Planning">Planning</option>
              <option value="In Review">In Review</option>
              <option value="Archived">Archived</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </label>
        </div>

        {/* Skeleton Loading State */}
        {loading && (
          <div className="animate-pulse p-4 sm:p-5">
            <div className="mb-3 grid grid-cols-7 gap-3 border-b border-slate-100 px-2 pb-3">
              {[...Array(7)].map((_, index) => (
                <div key={index} className="h-3 rounded bg-slate-100" />
              ))}
            </div>
            {[...Array(4)].map((_, row) => (
              <div
                key={row}
                className="grid h-[68px] grid-cols-7 items-center gap-3 border-b border-slate-100 px-2"
              >
                <div className="h-6 w-12 rounded-lg bg-blue-100/80" />
                <div className="h-4 w-4/5 rounded bg-slate-200" />
                <div className="flex min-w-0 items-center gap-2">
                  <div className="h-7 w-7 shrink-0 rounded-full bg-slate-200" />
                  <div className="h-3 w-3/4 rounded bg-slate-100" />
                </div>
                <div className="flex -space-x-2">
                  <div className="h-7 w-7 rounded-full border-2 border-white bg-blue-100" />
                  <div className="h-7 w-7 rounded-full border-2 border-white bg-indigo-100" />
                  <div className="h-7 w-7 rounded-full border-2 border-white bg-violet-100" />
                </div>
                <div className="space-y-2">
                  <div className="h-3 w-full rounded bg-slate-100" />
                  <div className="h-1.5 w-full rounded bg-slate-200" />
                </div>
                <div className="h-6 w-4/5 rounded-full bg-emerald-100" />
                <div className="ml-auto flex gap-2">
                  <div className="h-7 w-7 rounded-lg bg-slate-100" />
                  <div className="h-7 w-7 rounded-lg bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && safeProjects.length === 0 && (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-[#2563EB]">
              <FolderPlus className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-lg font-bold text-[#0F172A]">
              No projects yet
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
              Add the first project to start building your organization
              workspace.
            </p>
            {currentUser?.role === "admin" && (
              <button
                type="button"
                onClick={() => setShowCreateProjectModal(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Create Project
              </button>
            )}
          </div>
        )}

        {/* Search / Filter Empty State (No Results) */}
        {!loading &&
          safeProjects.length > 0 &&
          filteredProjects.length === 0 && (
            <div className="px-6 py-16 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-[#2563EB]">
                <FolderKanban className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-lg font-bold text-[#0F172A]">
                No matching projects
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#475569]">
                Adjust search or status filter to find another project.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchTerm("");
                  setStatusFilter("All");
                }}
                className="mt-3 font-bold text-[#2563EB] hover:underline cursor-pointer text-xs"
              >
                Reset filters
              </button>
            </div>
          )}

        {/* Project Records Table */}
        {!loading && filteredProjects.length > 0 && (
          <div className="w-full">
            <table className="w-full table-fixed text-left">
              <colgroup>
                <col className="w-[9%]" />
                <col className="w-[19%]" />
                <col className="w-[16%]" />
                <col className="w-[19%]" />
                <col className="w-[13%]" />
                <col className="w-[11%]" />
                <col className="w-[13%]" />
              </colgroup>
              <thead className="bg-gradient-to-r from-slate-50 via-slate-50 to-blue-50/60 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  <th className="px-2 py-3">Project Key</th>
                  <th className="px-2 py-3">Project Name</th>
                  <th className="px-2 py-3">Project Lead</th>
                  <th className="px-2 py-3">Team Members</th>
                  <th className="px-2 py-3">Progress</th>
                  <th className="px-2 py-3">Status</th>
                  <th className="px-2 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProjects.map((project) => {
                  const projStatus = project.status || "Active";
                  const projTasks = Array.isArray(tasks)
                    ? tasks.filter(
                        (t) =>
                          String(t.projectId?._id || t.projectId) ===
                          String(project._id),
                      )
                    : [];
                  const doneCount = projTasks.filter(
                    (t) => t.status === "done",
                  ).length;
                  const ratio = projTasks.length
                    ? Math.round((doneCount / projTasks.length) * 100)
                    : 0;
                  const projectMembers = Array.isArray(project.members)
                    ? project.members
                    : [];
                  const memberDetails = projectMembers
                    .map((member) => {
                      if (member && typeof member === "object") return member;
                      return (
                        safeUsers.find(
                          (user) => String(user._id) === String(member),
                        ) || null
                      );
                    })
                    .filter(Boolean);
                  const visibleMembers = memberDetails.slice(0, 3);
                  return (
                    <tr
                      key={project._id}
                      className="group h-[68px] transition-colors duration-150 hover:bg-blue-50/40 motion-reduce:transition-none"
                    >
                      <td className="px-2 py-3 align-middle">
                        <span className="inline-flex w-fit max-w-full items-center whitespace-nowrap rounded-lg border border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50/70 px-2.5 py-1 font-mono text-xs font-bold uppercase text-[#2563EB] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                          {project.key}
                        </span>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/admin/projects/${project._id}`)
                          }
                          className="block max-w-full truncate text-left text-sm font-semibold text-[#0F172A] transition-colors hover:text-[#2563EB] hover:underline hover:decoration-blue-300 hover:underline-offset-4 focus:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-blue-300 motion-reduce:transition-none"
                          title={project.name}
                        >
                          {project.name}
                        </button>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative h-8 w-8 shrink-0">
                            {project.lead?.avatar ? (
                              <img
                                src={project.lead.avatar}
                                alt=""
                                onError={(e) => {
                                  e.target.style.display = "none";
                                  if (e.target.nextSibling)
                                    e.target.nextSibling.style.display = "flex";
                                }}
                                className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                              />
                            ) : null}
                            <span
                              aria-hidden="true"
                              className={`absolute inset-0 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[10px] font-bold text-[#2563EB] ring-1 ring-slate-200 ${project.lead?.avatar ? "hidden" : "flex"}`}
                            >
                              {getInitials(project.lead?.name || "Lead")}
                            </span>
                          </div>
                          <span
                            className="truncate whitespace-nowrap text-sm font-medium text-[#0F172A]"
                            title={project.lead?.name || "Unassigned"}
                          >
                            {project.lead?.name || "Unassigned"}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="flex shrink-0 items-center pl-1">
                            {visibleMembers.map((member, index) => (
                              <span
                                key={
                                  member._id ||
                                  `${member.email || member.name}-${index}`
                                }
                                title={[
                                  member.name,
                                  member.email,
                                  member.designation,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                                className="relative -ml-2 flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-blue-50 text-[9px] font-bold text-[#2563EB] shadow-sm first:ml-0"
                                style={{
                                  zIndex: visibleMembers.length - index,
                                }}
                              >
                                {member.avatar ? (
                                  <img
                                    src={member.avatar}
                                    alt=""
                                    onError={(e) => {
                                      e.target.style.display = "none";
                                      if (e.target.nextSibling)
                                        e.target.nextSibling.style.display =
                                          "flex";
                                    }}
                                    className="h-full w-full object-cover"
                                  />
                                ) : null}
                                <span
                                  className={`absolute inset-0 flex items-center justify-center bg-blue-50 text-[9px] font-bold text-[#2563EB] ${member.avatar ? "hidden" : "flex"}`}
                                >
                                  {getInitials(member.name)}
                                </span>
                              </span>
                            ))}
                            {projectMembers.length > visibleMembers.length && (
                              <span
                                title={
                                  memberDetails
                                    .slice(3)
                                    .map((member) =>
                                      [member.name, member.email]
                                        .filter(Boolean)
                                        .join(" · "),
                                    )
                                    .join("\n") ||
                                  `${projectMembers.length - visibleMembers.length} more team members`
                                }
                                className="relative -ml-2 flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-slate-100 px-1 text-[9px] font-bold text-slate-600 shadow-sm"
                              >
                                +{projectMembers.length - visibleMembers.length}
                              </span>
                            )}
                          </div>
                          <span
                            className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 px-1.5 text-[10px] font-bold text-[#2563EB]"
                            title={`${projectMembers.length} team ${projectMembers.length === 1 ? "member" : "members"}`}
                            aria-label={`${projectMembers.length} team ${projectMembers.length === 1 ? "member" : "members"}`}
                          >
                            {projectMembers.length}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <div
                          className="space-y-1.5"
                          title={`${doneCount} of ${projTasks.length} tasks complete`}
                        >
                          <div className="flex justify-between gap-1 text-[10px] font-medium text-slate-500">
                            <span>
                              {doneCount}/{projTasks.length} done
                            </span>
                            <span className="font-bold tabular-nums text-[#2563EB]">
                              {ratio}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/70">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-indigo-500 to-violet-500 transition-[width] duration-500 ease-out motion-reduce:transition-none"
                              style={{ width: `${ratio}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-middle">
                        <span
                          className={`inline-flex max-w-full truncate rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-wide shadow-sm ${statusStyle[projStatus] || statusStyle.Active}`}
                          title={projStatus}
                        >
                          {projStatus}
                        </span>
                      </td>
                      <td className="px-1 py-3 align-middle text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            title={`View details for ${project.name}`}
                            aria-label={`View ${project.name} details`}
                            onClick={() =>
                              navigate(`/admin/projects/${project._id}`)
                            }
                            className="rounded-lg p-1.5 text-[#2563EB] transition duration-150 hover:scale-105 hover:bg-blue-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 cursor-pointer motion-reduce:transform-none motion-reduce:transition-none"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {currentUser?.role === "admin" && (
                            <>
                              <button
                                type="button"
                                title={`Edit ${project.name}`}
                                aria-label={`Edit ${project.name}`}
                                onClick={() => setEditingProject(project)}
                                className="rounded-lg p-1.5 text-indigo-600 transition duration-150 hover:scale-105 hover:bg-indigo-50 hover:text-indigo-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 cursor-pointer motion-reduce:transform-none motion-reduce:transition-none"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title={`Delete ${project.name}`}
                                aria-label={`Delete ${project.name}`}
                                onClick={() => setDeletingProject(project)}
                                className="rounded-lg p-1.5 text-rose-600 transition duration-150 hover:scale-105 hover:bg-rose-50 hover:text-rose-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 cursor-pointer motion-reduce:transform-none motion-reduce:transition-none"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      {showCreateProjectModal && (
        <CreateProjectModal
          users={safeUsers}
          token={token}
          onClose={() => setShowCreateProjectModal(false)}
          onCreated={fetchAllData}
        />
      )}

      {editingProject && (
        <EditProjectModal
          project={editingProject}
          users={safeUsers}
          token={token}
          onClose={() => setEditingProject(null)}
          onUpdated={fetchAllData}
        />
      )}

      {deletingProject && (
        <ConfirmModal
          isOpen={Boolean(deletingProject)}
          title="Delete Project"
          itemName={deletingProject.name}
          message={`Are you sure you want to delete ${deletingProject.name}?`}
          warning="All associated tasks, sprints, and project records will be permanently removed."
          confirmLabel="Delete Project"
          cancelLabel="Cancel"
          confirmVariant="danger"
          loading={deleting}
          onConfirm={handleDeleteConfirm}
          onClose={() => setDeletingProject(null)}
        />
      )}
    </section>
  );
}
