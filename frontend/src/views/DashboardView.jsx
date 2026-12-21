import {
  Activity,
  AlertTriangle,
  Briefcase,
  Calendar,
  CheckCircle,
  CheckSquare,
  Clock,
  Database,
  Filter,
  FolderKanban,
  HeartPulse,
  History,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import MetricCard from "../components/MetricCard";
import LoadingState from "../components/LoadingState";

const statusStyles = {
  Overloaded: "bg-rose-50 text-rose-700 border-rose-200",
  Available: "bg-amber-50 text-amber-700 border-amber-200",
  Healthy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Not Calculated": "bg-slate-100 text-slate-600 border-slate-200",
  Unavailable: "bg-slate-100 text-slate-600 border-slate-200",
};

function EmployeeAvatar({ name, src }) {
  const [imageFailed, setImageFailed] = useState(!src);
  const initials = String(name || "Employee")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

  return imageFailed ? (
    <div
      className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white flex items-center justify-center text-xs font-bold shrink-0"
      aria-label={`${name} initials`}
    >
      {initials}
    </div>
  ) : (
    <img
      loading="lazy"
      src={src}
      alt={`${name} avatar`}
      onError={() => setImageFailed(true)}
      className="w-10 h-10 rounded-full object-cover bg-slate-200 shrink-0"
    />
  );
}

export default function DashboardView({
  data,
  projects = [],
  sprints = [],
  onPlanSprint,
  onCreateTask,
  onCreateProject,
  onAddEmployee,
}) {
  const navigate = useNavigate();
  const [selectedProjectFilter, setSelectedProjectFilter] = useState("all");
  const [selectedSprintFilter, setSelectedSprintFilter] = useState("all");
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] =
    useState("all");
  const [selectedDateRange, setSelectedDateRange] = useState("month");

  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeSprints = Array.isArray(sprints) ? sprints : [];
  if (!data) {
    return (
      <div className="glass-card rounded-2xl">
        <LoadingState label="Loading dashboard data…" />
      </div>
    );
  }

  if (data.error || !data.metrics) {
    return (
      <div className="glass-card p-10 rounded-2xl text-center border-amber-200 bg-amber-50">
        <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto mb-3" />
        <p className="text-sm font-semibold text-[#0F172A]">
          Dashboard data is unavailable
        </p>
        <p className="text-xs text-[#475569] mt-1">
          The overview could not be retrieved from the backend API.
        </p>
      </div>
    );
  }

  const {
    metrics,
    taskDistribution = {},
    sprintProgress = [],
    sprintHealth = [],
    workload = [],
    recentActivities = [],
    upcomingDeadlines = [],
    projectProgress = [],
    systemHealth,
    generatedAt,
  } = data;
  const filteredProjectProgress = projectProgress.filter(
    (proj) =>
      selectedProjectFilter === "all" ||
      String(proj._id) === String(selectedProjectFilter),
  );
  const departments = [
    ...new Set(workload.map((item) => item.user?.department).filter(Boolean)),
  ].sort();
  const visibleWorkload = workload.filter(
    (item) =>
      selectedDepartmentFilter === "all" ||
      item.user?.department === selectedDepartmentFilter,
  );
  const selectedProject =
    selectedProjectFilter === "all"
      ? null
      : safeProjects.find(
          (project) => String(project._id) === selectedProjectFilter,
        );
  const scopedProjectProgress = selectedProject
    ? filteredProjectProgress
    : projectProgress;
  const scopedMetrics = selectedProject
    ? {
        ...metrics,
        totalTasks: scopedProjectProgress.reduce(
          (sum, project) => sum + (project.totalTasks || 0),
          0,
        ),
        completedTasks: scopedProjectProgress.reduce(
          (sum, project) => sum + (project.completedTasks || 0),
          0,
        ),
        activeProjects: scopedProjectProgress.filter(
          (project) => String(project.status).toLowerCase() === "active",
        ).length,
        overdueTasks:
          metrics.projectMetrics?.[selectedProjectFilter]?.overdueTasks ?? null,
        blockedTasks:
          metrics.projectMetrics?.[selectedProjectFilter]?.blockedTasks ?? null,
      }
    : metrics;
  const dateCutoff =
    selectedDateRange === "month"
      ? new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      : selectedDateRange === "quarter"
        ? new Date(
            new Date().getFullYear(),
            Math.floor(new Date().getMonth() / 3) * 3,
            1,
          )
        : selectedDateRange === "year"
          ? new Date(new Date().getFullYear(), 0, 1)
          : null;
  const filteredActivities = recentActivities.filter(
    (activity) => !dateCutoff || new Date(activity.createdAt) >= dateCutoff,
  );
  const visibleSprints = sprintProgress
    .filter((sprint) => sprint.status !== "completed")
    .filter(
      (sprint) =>
        selectedSprintFilter === "all" ||
        String(sprint._id) === String(selectedSprintFilter),
    )
    .filter(
      (sprint) =>
        selectedProjectFilter === "all" ||
        String(sprint.projectId?._id || sprint.projectId) ===
          String(selectedProjectFilter),
    )
    .slice(0, 4);

  const filteredUpcomingDeadlines = upcomingDeadlines.filter(
    (task) =>
      selectedProjectFilter === "all" ||
      String(task.projectId?._id || task.projectId) ===
        String(selectedProjectFilter),
  );

  const filteredSprintHealth = sprintHealth
    .filter(
      (sprint) =>
        selectedSprintFilter === "all" ||
        String(sprint._id) === String(selectedSprintFilter),
    )
    .filter(
      (sprint) =>
        selectedProjectFilter === "all" ||
        String(sprint.projectId?._id || sprint.projectId) ===
          String(selectedProjectFilter),
    );
  const healthIsOperational = systemHealth?.status === "Operational";
  const refreshedAt = generatedAt
    ? new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(generatedAt))
    : "Unavailable";
  const cards = [
    {
      title: "Total projects",
      value: selectedProject
        ? 1
        : (metrics.totalProjects ?? safeProjects.length),
      detail: "Projects in workspace",
      icon: Briefcase,
      tone: "indigo",
      onClick: () => navigate("/admin/projects"),
    },
    {
      title: "Active projects",
      value: scopedMetrics.activeProjects,
      detail: "Projects currently active",
      icon: FolderKanban,
      tone: "cyan",
      onClick: () => navigate("/admin/projects"),
    },
    {
      title: "Total employees",
      value: metrics.totalEmployees,
      detail: `${metrics.activeEmployees ?? metrics.totalEmployees} active`,
      icon: Users,
      tone: "indigo",
      onClick: () => navigate("/admin/employees"),
    },
    {
      title: "Active sprints",
      value: metrics.activeSprints,
      detail: `${metrics.upcomingSprints ?? 0} upcoming · ${metrics.completedSprints ?? 0} completed`,
      icon: Calendar,
      tone: "blue",
      onClick: () => navigate("/admin/sprints"),
    },
    {
      title: "Completed tasks",
      value: scopedMetrics.completedTasks,
      detail: "Tasks marked done",
      icon: CheckCircle,
      tone: "emerald",
      onClick: () => navigate("/admin/tasks"),
    },
    {
      title: "Pending tasks",
      value: Math.max(
        0,
        scopedMetrics.totalTasks - scopedMetrics.completedTasks,
      ),
      detail: "Tasks not completed",
      icon: CheckSquare,
      tone: "indigo",
      onClick: () => navigate("/admin/tasks"),
    },
    {
      title: "Open bugs",
      value: metrics.openBugs ?? metrics.activeBugs ?? 0,
      detail: `${metrics.resolvedBugs ?? 0} resolved`,
      icon: AlertTriangle,
      tone: "rose",
      onClick: () => navigate("/admin/bugs"),
    },
    {
      title: "Overdue tasks",
      value: scopedMetrics.overdueTasks ?? "—",
      detail:
        selectedProject && scopedMetrics.overdueTasks === null
          ? "Project detail unavailable"
          : "Open tasks past due date",
      icon: Clock,
      tone: "amber",
      onClick: () => navigate("/admin/tasks"),
    },
  ];

  const currentDate = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date());

  return (
    <div className="space-y-8 text-[#0F172A]">
      <section className="rounded-2xl overflow-hidden bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#4F46E5] px-6 py-4 shadow-md shadow-blue-600/10 flex items-center justify-between gap-6">
        <div>
          <h2 className="text-xl font-extrabold text-white tracking-tight">
            Overview
          </h2>
          <p className="text-xs text-blue-100/90 font-medium mt-0.5">
            Current delivery, capacity, and operational status
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white text-xs font-semibold backdrop-blur-md">
            <Calendar className="w-3.5 h-3.5 text-blue-200" />
            <span>{currentDate}</span>
          </div>
          <div
            title={`Health check status: ${systemHealth?.database || "Connected"}`}
            className={`hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg border ${healthIsOperational ? "bg-emerald-400/15 border-emerald-200/30 text-emerald-50" : "bg-amber-400/15 border-amber-200/30 text-amber-50"}`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span className="text-xs font-bold">
              System {systemHealth?.status || "Operational"}
            </span>
          </div>
        </div>
      </section>

      {/* Compact Dashboard Filter Toolbar */}
      <div className="bg-white px-4 py-2.5 rounded-xl border border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-[#2563EB]" />
          <span className="font-bold text-slate-700 uppercase tracking-wide text-[11px]">
            Filter View:
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedDateRange}
            onChange={(e) => setSelectedDateRange(e.target.value)}
            aria-label="Dashboard date range"
            className="rounded-lg border border-slate-300 bg-slate-50/50 px-3 py-1.5 text-xs font-medium text-[#0F172A]"
          >
            <option value="month">This month</option>
            <option value="quarter">This quarter</option>
            <option value="year">This year</option>
            <option value="all">All time</option>
          </select>
          <select
            value={selectedProjectFilter}
            onChange={(e) => setSelectedProjectFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50/50 px-3 py-1.5 text-xs font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:bg-white transition-colors"
          >
            <option value="all">All Projects</option>
            {safeProjects.map((proj) => (
              <option key={proj._id} value={proj._id}>
                {proj.name} ({proj.key})
              </option>
            ))}
          </select>

          <select
            value={selectedDepartmentFilter}
            onChange={(e) => setSelectedDepartmentFilter(e.target.value)}
            aria-label="Filter by department"
            className="rounded-lg border border-slate-300 bg-slate-50/50 px-3 py-1.5 text-xs font-medium text-[#0F172A]"
          >
            <option value="all">All departments</option>
            {departments.map((department) => (
              <option key={department} value={department}>
                {department}
              </option>
            ))}
          </select>

          <select
            value={selectedSprintFilter}
            onChange={(e) => setSelectedSprintFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50/50 px-3 py-1.5 text-xs font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:bg-white transition-colors"
          >
            <option value="all">All Sprints</option>
            {safeSprints.map((sprint) => (
              <option key={sprint._id} value={sprint._id}>
                {sprint.name}
              </option>
            ))}
          </select>

          {(selectedProjectFilter !== "all" ||
            selectedSprintFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSelectedProjectFilter("all");
                setSelectedSprintFilter("all");
              }}
              className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer px-1"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <section
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
        aria-label="Workspace metrics"
      >
        {cards.map(({ title, value, detail, icon: Icon, tone, onClick }) => (
          <MetricCard
            key={title}
            title={title}
            value={value}
            detail={detail}
            icon={<Icon className="w-5 h-5" />}
            iconTone={tone}
            onClick={onClick}
          />
        ))}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start w-full min-w-0">
        {/* Left Vertical Card Stack (2fr / lg:col-span-2) */}
        <div className="lg:col-span-2 flex flex-col gap-6 w-full min-w-0">
          <div className="glass-card p-6 rounded-2xl space-y-6 w-full min-w-0">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <span className="p-2 rounded-lg bg-blue-50 text-[#2563EB]">
                  <TrendingUp className="w-4 h-4" />
                </span>
                Sprint progress
              </h3>
              <span className="text-[11px] font-medium text-[#475569]">
                Task completion
              </span>
            </div>
            <div className="space-y-4">
              {visibleSprints.length === 0 ? (
                <div className="py-8 text-center space-y-3 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center mx-auto shadow-sm">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">
                      No Active Sprints Found
                    </p>
                    <p className="text-[11px] text-[#475569] mt-0.5">
                      Plan your next high-impact sprint to start tracking
                      delivery progress.
                    </p>
                  </div>
                  {onPlanSprint && (
                    <button
                      type="button"
                      onClick={onPlanSprint}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1d4ed8] text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                    >
                      <span>+ Plan Sprint</span>
                    </button>
                  )}
                </div>
              ) : (
                visibleSprints.map((sprint) => (
                  <div key={sprint._id}>
                    <div className="flex justify-between gap-4 text-xs font-semibold mb-2">
                      <span className="text-[#475569] truncate">
                        {sprint.name}
                      </span>
                      <span className="text-[#2563EB] shrink-0">
                        {sprint.progress}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#2563EB] to-[#4F46E5] rounded-full"
                        style={{ width: `${sprint.progress}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-[#64748B] mt-1.5">
                      {sprint.completedTasks} of {sprint.totalTasks} tasks
                      complete
                    </p>
                  </div>
                ))
              )}
            </div>
            <div className="pt-5 border-t border-slate-200">
              {(() => {
                const statuses = [
                  {
                    key: "backlog",
                    label: "Backlog",
                    color: "bg-slate-400",
                    textColor: "text-slate-700",
                  },
                  {
                    key: "todo",
                    label: "To do",
                    color: "bg-cyan-500",
                    textColor: "text-cyan-700",
                  },
                  {
                    key: "in_progress",
                    label: "In progress",
                    color: "bg-blue-600",
                    textColor: "text-blue-700",
                  },
                  {
                    key: "review",
                    label: "Review",
                    color: "bg-violet-500",
                    textColor: "text-violet-700",
                  },
                  {
                    key: "testing",
                    label: "Testing",
                    color: "bg-amber-500",
                    textColor: "text-amber-700",
                  },
                  {
                    key: "done",
                    label: "Done",
                    color: "bg-emerald-500",
                    textColor: "text-emerald-700",
                  },
                ];
                const workflowStatuses =
                  taskDistribution.workflowStatuses || {};
                const totalDistributionTasks = statuses.reduce(
                  (sum, s) => sum + (workflowStatuses[s.key] || 0),
                  0,
                );

                return (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-[#475569]">
                        Task distribution chart
                      </h4>
                      <span className="text-[10px] font-semibold text-slate-500">
                        {totalDistributionTasks} total tasks
                      </span>
                    </div>

                    {totalDistributionTasks === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">
                        No task distribution data available.
                      </p>
                    ) : (
                      <>
                        <div className="w-full bg-slate-100 h-3.5 rounded-xl overflow-hidden flex shadow-xs gap-0.5 p-0.5">
                          {statuses.map((s) => {
                            const count = workflowStatuses[s.key] || 0;
                            if (count === 0) return null;
                            const pct = (count / totalDistributionTasks) * 100;
                            return (
                              <div
                                key={s.key}
                                style={{ width: `${Math.max(pct, 4)}%` }}
                                className={`h-full first:rounded-l-lg last:rounded-r-lg transition-all duration-300 hover:opacity-90 hover:scale-y-110 cursor-pointer relative group ${s.color}`}
                                title={`${s.label}: ${count} tasks (${pct.toFixed(1)}%)`}
                              />
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                          {statuses.map((s) => {
                            const count = workflowStatuses[s.key] || 0;
                            const pct =
                              totalDistributionTasks > 0
                                ? (
                                    (count / totalDistributionTasks) *
                                    100
                                  ).toFixed(0)
                                : 0;
                            return (
                              <div
                                key={s.key}
                                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 transition-all hover:border-blue-300 hover:bg-white cursor-pointer group min-w-0"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${s.color}`}
                                  />
                                  <span className="text-xs font-medium text-[#475569] truncate group-hover:text-[#0F172A]">
                                    {s.label}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-xs font-bold text-[#0F172A]">
                                    {count}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    ({pct}%)
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {(() => {
                      const blockedCount = taskDistribution.flags?.blocked ?? 0;
                      const hasBlocked = blockedCount > 0;
                      return (
                        <div
                          className={`mt-3 p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${hasBlocked ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-50 text-slate-700"}`}
                        >
                          <span className="font-semibold flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full ${hasBlocked ? "bg-rose-500 animate-pulse" : "bg-slate-400"}`}
                            />
                            Blocked dependency flag
                          </span>
                          <span
                            className={`font-bold px-2 py-0.5 rounded-md shadow-xs ${hasBlocked ? "text-rose-700 bg-white" : "text-slate-700 bg-white border border-slate-200"}`}
                          >
                            {blockedCount}
                          </span>
                        </div>
                      );
                    })()}
                    <p className="text-[10px] text-[#64748B] mt-1.5 leading-relaxed">
                      Blocked is a dependency flag. Flagged tasks remain counted
                      once in their primary workflow status.
                    </p>
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="w-full min-w-0">
            <ProgressPanel
              title="Project progress"
              icon={FolderKanban}
              empty="No project data available."
              items={filteredProjectProgress}
              onCreateProject={onCreateProject}
            />
          </div>

          <div className="w-full min-w-0">
            <RecentActivitiesPanel
              items={filteredActivities.map((activity) => ({
                id: activity._id,
                title: activity.details,
                meta: `${activity.userName} - ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(activity.createdAt))}`,
                badge: activity.action.replaceAll("_", " "),
              }))}
              onViewAll={() => navigate("/admin/audit-logs")}
            />
          </div>
        </div>

        {/* Right Vertical Card Stack (3fr / lg:col-span-3) */}
        <div className="lg:col-span-3 flex flex-col gap-6 w-full min-w-0">
          <div className="glass-card p-6 rounded-2xl space-y-6 w-full min-w-0">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
                  <Users className="w-4 h-4" />
                </span>
                Team workload
              </h3>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-[#475569] hidden sm:inline">
                  Updated {refreshedAt}
                </span>
                {onAddEmployee && (
                  <button
                    type="button"
                    onClick={onAddEmployee}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 transition cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" /> + Add Employee
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
              {workload.length === 0 ? (
                <p className="text-sm text-[#475569] py-8 text-center">
                  No employee workload data available.
                </p>
              ) : (
                visibleWorkload.map((item) => {
                  const percentage =
                    item.loadPercentage === null
                      ? 0
                      : Math.min(item.loadPercentage, 100);
                  const barColor =
                    item.status === "Overloaded"
                      ? "bg-rose-500"
                      : item.status === "Available"
                        ? "bg-amber-500"
                        : "bg-[#2563EB]";
                  return (
                    <div
                      key={item.user._id}
                      className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EmployeeAvatar
                          name={item.user.name}
                          src={item.user.avatar}
                        />
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-[#0F172A] truncate">
                            {item.user.name}
                          </h4>
                          <p className="text-[10px] text-[#475569] truncate">
                            {item.user.designation || "Engineer"}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 shrink-0 w-full sm:w-auto min-w-0">
                        <div className="w-full sm:w-40 min-w-0">
                          <div className="flex justify-between text-[10px] font-medium text-[#475569] mb-1">
                            <span>{item.estimatedHours}h allocated</span>
                            <span className="font-bold">
                              {item.capacity === null
                                ? "—"
                                : `${item.capacity}h cap`}
                            </span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                          <p className="text-[9px] text-[#64748B] mt-1 truncate">
                            {item.capacityBasis
                              ? `${item.capacityBasis.workingDays}d work · ${item.capacityBasis.leaveDays}d leave · ${item.capacityBasis.availabilityPercentage}% avail`
                              : "No active period"}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] px-2.5 py-1 rounded-full border font-bold whitespace-nowrap flex items-center gap-1.5 ${statusStyles[item.status] || statusStyles["Not Calculated"]}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${item.status === "Overloaded" ? "bg-rose-500" : item.status === "Available" ? "bg-amber-500" : item.status === "Healthy" ? "bg-emerald-500" : "bg-slate-400"}`}
                          />
                          {item.status}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
              {metrics.overdueTasks > 0 || metrics.blockedTasks > 0 ? (
                <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
                  <h4 className="text-xs font-bold text-amber-800 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" /> Delivery attention
                  </h4>
                  <p className="text-xs text-amber-900/80 mt-2">
                    {metrics.overdueTasks} overdue tasks and{" "}
                    {metrics.blockedTasks} dependency-blocked tasks require
                    review.
                  </p>
                </div>
              ) : (
                <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
                  <h4 className="text-xs font-bold text-emerald-800 flex items-center gap-2">
                    <CheckCircle className="w-4 h-4" /> Delivery attention
                  </h4>
                  <p className="text-xs text-emerald-900/80 mt-2">
                    All clear! Zero overdue or blocked tasks currently require
                    attention.
                  </p>
                </div>
              )}
              <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
                <h4 className="text-xs font-bold text-blue-800 flex items-center gap-2">
                  <Activity className="w-4 h-4" /> Reviews in queue
                </h4>
                <p className="text-xs text-blue-900/80 mt-2">
                  {metrics.reviewTasks} tasks are currently in review or
                  testing.
                </p>
              </div>
            </div>
          </div>

          <div className="w-full min-w-0">
            <UpcomingDeadlinesPanel
              items={filteredUpcomingDeadlines.map((task) => ({
                id: task._id,
                title: task.title,
                taskId: task.taskId,
                dueDateFormatted: new Intl.DateTimeFormat(undefined, {
                  dateStyle: "medium",
                }).format(new Date(task.dueDate)),
                priority: task.priority || "Medium",
              }))}
              onViewAll={() => navigate("/admin/tasks")}
              onCreateTask={onCreateTask}
            />
          </div>

          <div className="w-full min-w-0">
            <SprintHealthPanel
              items={filteredSprintHealth}
              onViewAll={() => navigate("/admin/timeline")}
              onPlanSprint={onPlanSprint}
            />
          </div>
        </div>
      </section>
    </div>
  );
}

function EmptyState({ text }) {
  return <p className="text-sm text-[#475569] py-8 text-center">{text}</p>;
}

function DashboardList({ title, icon: Icon, empty, items }) {
  return (
    <div className="glass-card p-6 rounded-2xl space-y-5">
      <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
        <span className="p-2 rounded-lg bg-blue-50 text-[#2563EB]">
          <Icon className="w-4 h-4" />
        </span>
        {title}
      </h3>
      {items.length === 0 ? (
        <EmptyState text={empty} />
      ) : (
        <div className="divide-y divide-slate-100">
          {items.slice(0, 6).map((item) => (
            <div
              key={item.id}
              className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0F172A] truncate">
                  {item.title}
                </p>
                <p className="text-[10px] text-[#475569] mt-1">{item.meta}</p>
              </div>
              <span className="text-[9px] uppercase font-bold text-[#2563EB] bg-blue-50 px-2 py-1 rounded-md whitespace-nowrap">
                {item.badge}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProgressPanel({ title, icon: Icon, empty, items, onCreateProject }) {
  return (
    <div className="glass-card p-6 rounded-2xl space-y-5">
      <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
        <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
          <Icon className="w-4 h-4" />
        </span>
        {title}
      </h3>
      {items.length === 0 ? (
        <div className="py-8 text-center space-y-3 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-sm">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#0F172A]">
              No Project Progress Data
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              Create your first project to track milestones and delivery
              progress.
            </p>
          </div>
          {onCreateProject && (
            <button
              type="button"
              onClick={onCreateProject}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1d4ed8] text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <span>+ Create Project</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {items.slice(0, 6).map((item) => (
            <div
              key={item._id}
              className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-2 transition-all hover:border-blue-300 hover:bg-white"
            >
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-[#0F172A] truncate">{item.name}</span>
                <span className="text-[#2563EB] shrink-0 font-bold">
                  {item.progress}%
                </span>
              </div>
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#2563EB] to-[#4F46E5] rounded-full transition-all duration-500"
                  style={{ width: `${item.progress}%` }}
                />
              </div>
              <p className="text-[10px] text-[#475569]">
                {item.completedTasks} of {item.totalTasks} tasks complete
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RecentActivitiesPanel({ items, onViewAll }) {
  return (
    <div className="glass-card p-6 rounded-2xl space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
          <span className="p-2 rounded-lg bg-blue-50 text-[#2563EB]">
            <History className="w-4 h-4" />
          </span>
          Recent activities
        </h3>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-bold text-[#2563EB] hover:text-[#1d4ed8] hover:underline transition-colors cursor-pointer"
          >
            View All →
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <EmptyState text="No recent workspace activity." />
      ) : (
        <div className="relative pl-5 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
          {items.slice(0, 5).map((item) => (
            <div key={item.id} className="relative group">
              {/* Timeline Dot */}
              <span className="absolute -left-[17px] top-1 w-2.5 h-2.5 rounded-full bg-[#2563EB] ring-4 ring-white shadow-xs" />
              <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-1.5 transition-all hover:border-blue-300 hover:bg-white">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-semibold text-[#0F172A] leading-relaxed whitespace-normal break-words">
                    {item.title}
                  </p>
                  <span className="text-[9px] uppercase font-bold text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                    {item.badge}
                  </span>
                </div>
                <p className="text-[10px] text-[#475569]">{item.meta}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const priorityStyles = {
  Urgent: "bg-rose-50 text-rose-700 border-rose-200",
  High: "bg-amber-50 text-amber-700 border-amber-200",
  Medium: "bg-blue-50 text-blue-700 border-blue-200",
  Low: "bg-slate-100 text-slate-700 border-slate-200",
  Blocker: "bg-purple-50 text-purple-700 border-purple-200",
};

function UpcomingDeadlinesPanel({ items, onViewAll, onCreateTask }) {
  return (
    <div className="glass-card p-6 rounded-2xl space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
          <span className="p-2 rounded-lg bg-blue-50 text-[#2563EB]">
            <Clock className="w-4 h-4" />
          </span>
          Upcoming deadlines
        </h3>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-bold text-[#2563EB] hover:text-[#1d4ed8] hover:underline transition-colors cursor-pointer"
          >
            View All →
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center space-y-3 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center mx-auto shadow-sm">
            <CheckSquare className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#0F172A]">
              No Upcoming Deadlines
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              All tasks are up to date with no pending deadlines.
            </p>
          </div>
          {onCreateTask && (
            <button
              type="button"
              onClick={onCreateTask}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1d4ed8] text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <span>+ Create Task</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.slice(0, 5).map((task) => {
            const priorityTone =
              priorityStyles[task.priority] || priorityStyles.Medium;
            return (
              <div
                key={task.id}
                className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 flex items-center justify-between gap-4 transition-all hover:border-blue-300 hover:bg-white"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold text-[#0F172A] truncate">
                    {task.title}
                  </p>
                  <p className="text-[10px] text-[#475569] flex items-center gap-1.5">
                    <span className="font-mono text-slate-500">
                      {task.taskId}
                    </span>
                    <span>•</span>
                    <span className="text-blue-600 font-medium">
                      Due {task.dueDateFormatted}
                    </span>
                  </p>
                </div>
                <span
                  className={`text-[9px] uppercase font-bold px-2.5 py-1 rounded-full border whitespace-nowrap shrink-0 ${priorityTone}`}
                >
                  {task.priority}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SprintHealthPanel({ items, onViewAll, onPlanSprint }) {
  return (
    <div className="glass-card p-6 rounded-2xl space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
          <span className="p-2 rounded-lg bg-emerald-50 text-emerald-600">
            <HeartPulse className="w-4 h-4" />
          </span>
          Sprint health & metrics
        </h3>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-bold text-[#2563EB] hover:text-[#1d4ed8] hover:underline transition-colors cursor-pointer"
          >
            View Timeline →
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center space-y-3 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-6">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
            <HeartPulse className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#0F172A]">
              No Sprint Health Data
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              Plan and run sprints to monitor real-time delivery health metrics.
            </p>
          </div>
          {onPlanSprint && (
            <button
              type="button"
              onClick={onPlanSprint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1d4ed8] text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <span>+ Plan Sprint</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.slice(0, 5).map((sprint) => {
            const healthTone =
              sprint.health === "At risk"
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : sprint.health === "Complete"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-blue-50 text-blue-700 border-blue-200";
            return (
              <div
                key={sprint._id}
                className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/70 space-y-3 transition-all hover:border-blue-300 hover:bg-white"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] truncate">
                      {sprint.name}
                    </p>
                    <p className="text-[10px] text-[#475569] mt-0.5">
                      {sprint.completedTasks} of {sprint.totalTasks} tasks
                      complete ({sprint.progress}%)
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap shrink-0 ${healthTone}`}
                  >
                    {sprint.health}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#2563EB] to-emerald-500 rounded-full"
                    style={{ width: `${sprint.progress}%` }}
                  />
                </div>

                {/* Actionable Metrics Chips */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-md border font-medium ${sprint.blockedTasks > 0 ? "bg-rose-50 text-rose-700 border-rose-200 font-bold" : "bg-slate-100 text-slate-600 border-slate-200"}`}
                  >
                    {sprint.blockedTasks} blocked
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-md border font-medium ${sprint.overdueTasks > 0 ? "bg-amber-50 text-amber-700 border-amber-200 font-bold" : "bg-slate-100 text-slate-600 border-slate-200"}`}
                  >
                    {sprint.overdueTasks} overdue
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
