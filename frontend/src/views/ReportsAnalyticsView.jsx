import { useEffect, useMemo, useState } from "react";
import {
  Download,
  FileDown,
  Printer,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { API_BASE } from "../config/api";
import { getTaskAssigneeIds } from "../utils/taskAssignees";

const reports = [
  [
    "project_progress",
    "REP-01 · Project Progress",
    "Project completion and delivery status",
  ],
  [
    "sprint_performance",
    "REP-02 · Sprint Performance",
    "Planned versus completed work",
  ],
  [
    "burndown",
    "REP-03 · Sprint Burndown",
    "Recorded remaining work during sprints",
  ],
  [
    "velocity",
    "REP-04 · Sprint Velocity",
    "Completed Story Points across sprints",
  ],
  [
    "task_status",
    "REP-05 · Task Status",
    "Task distribution by workflow status",
  ],
  [
    "employee_work",
    "REP-06 · Employee Work Summary",
    "Assigned and completed work for planning",
  ],
  ["capacity", "REP-07 · Team Capacity", "Availability and allocation"],
  ["time_logs", "REP-08 · Time Log Report", "Actual employee working hours"],
  ["effort", "REP-09 · Estimated vs Actual", "Effort estimation variance"],
  ["bugs", "REP-10 · Bug Analysis", "Severity, aging and resolution"],
  ["risks", "REP-11 · Overdue & Blocked Work", "Delivery risks and blockers"],
];
const keyOf = (value) => String(value?._id || value || "");
const dateOf = (value) => (value ? String(value).slice(0, 10) : "");
const hours = (value) =>
  `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}h`;
const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

export default function ReportsAnalyticsView({
  tasks = [],
  bugs = [],
  sprints = [],
  projects = [],
  users = [],
  token,
}) {
  const [selectedReport, setSelectedReport] = useState("project_progress");
  const [projectId, setProjectId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [department, setDepartment] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [capacityPeriod, setCapacityPeriod] = useState("week");
  const [capacity, setCapacity] = useState([]);
  const navigate = useNavigate();
  useEffect(() => {
    setPage(0);
  }, [selectedReport, projectId, employeeId, sprintId, department, from, to]);
  useEffect(() => {
    if (selectedReport !== "capacity" || !token) return;
    fetch(`${API_BASE}/v1/reports/capacity?period=${capacityPeriod}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = await response.json();
        if (response.ok) setCapacity(data.employees || []);
      })
      .catch(() => {});
  }, [selectedReport, capacityPeriod, token]);

  const data = useMemo(() => {
    const allowedEmployees = new Set(
      users
        .filter(
          (user) =>
            (!department || user.department === department) &&
            (!employeeId || keyOf(user) === employeeId),
        )
        .map(keyOf),
    );
    const taskMatches = (task) => {
      if (projectId && keyOf(task.projectId) !== projectId) return false;
      if (sprintId && keyOf(task.sprintId) !== sprintId) return false;
      const assignees = getTaskAssigneeIds(task);
      if (
        (employeeId || department) &&
        !assignees.some((id) => allowedEmployees.has(String(id)))
      )
        return false;
      const date = dateOf(task.dueDate || task.createdAt);
      if (from && (!date || date < from)) return false;
      if (to && (!date || date > to)) return false;
      return true;
    };
    const taskScopeMatches = (task) =>
      (!projectId || keyOf(task.projectId) === projectId) &&
      (!sprintId || keyOf(task.sprintId) === sprintId);
    const selectedTasks = tasks.filter(taskMatches);
    const bugMatches = (bug) => {
      if (projectId && keyOf(bug.projectId) !== projectId) return false;
      if (sprintId && keyOf(bug.sprintId) !== sprintId) return false;
      const owners = [bug.assignedTo, bug.qaReviewer, bug.reportedBy]
        .filter(Boolean)
        .map(keyOf);
      if (
        (employeeId || department) &&
        !owners.some((id) => allowedEmployees.has(id))
      )
        return false;
      const date = dateOf(bug.createdAt);
      if (from && (!date || date < from)) return false;
      if (to && (!date || date > to)) return false;
      return true;
    };
    const selectedBugs = bugs.filter(bugMatches);
    const selectedProjects = projects.filter(
      (project) =>
        (!projectId || keyOf(project) === projectId) &&
        (!(department || employeeId) ||
          [project.lead, ...(project.members || [])]
            .map(keyOf)
            .some((id) => allowedEmployees.has(id))),
    );
    const selectedSprints = sprints.filter(
      (sprint) =>
        (!sprintId || keyOf(sprint) === sprintId) &&
        (!projectId || keyOf(sprint.projectId) === projectId) &&
        (!(department || employeeId) ||
          (sprint.members || [])
            .map(keyOf)
            .some((id) => allowedEmployees.has(id)) ||
          selectedTasks.some(
            (task) =>
              keyOf(task.sprintId) === keyOf(sprint) &&
              getTaskAssigneeIds(task).some((id) =>
                allowedEmployees.has(String(id)),
              ),
          )) &&
        (!from || !sprint.endDate || dateOf(sprint.endDate) >= from) &&
        (!to || !sprint.startDate || dateOf(sprint.startDate) <= to),
    );
    const projectName = (id) =>
      projects.find((item) => keyOf(item) === keyOf(id))?.name || "—";
    const sprintName = (id) =>
      sprints.find((item) => keyOf(item) === keyOf(id))?.name || "—";
    const employeeNames = (task) =>
      getTaskAssigneeIds(task)
        .map((id) => users.find((user) => keyOf(user) === String(id))?.name)
        .filter(Boolean)
        .join(", ") || "Unassigned";
    const totals = {
      tasks: selectedTasks.length,
      done: selectedTasks.filter((task) => task.status === "done").length,
      estimated: selectedTasks.reduce(
        (sum, task) => sum + (Number(task.estimatedHours) || 0),
        0,
      ),
      actual: selectedTasks.reduce(
        (sum, task) =>
          sum +
          (task.workLogs || []).reduce(
            (total, log) => total + (Number(log.hours) || 0),
            0,
          ),
        0,
      ),
    };
    const rowsByReport = {
      project_progress: selectedProjects.map((project) => {
        const related = selectedTasks.filter(
          (task) => keyOf(task.projectId) === keyOf(project),
        );
        const done = related.filter((task) => task.status === "done").length;
        return {
          id: project._id,
          title: project.name,
          project: project.name,
          sprint: "—",
          employee:
            users.find((user) => keyOf(user) === keyOf(project.lead))?.name ||
            "—",
          metric: `${done}/${related.length} tasks · ${related.length ? Math.round((done / related.length) * 100) : 0}%`,
          details: {
            status: project.status,
            startDate: project.startDate,
            endDate: project.endDate,
            tasks: related.map((task) => ({
              id: task.taskId,
              title: task.title,
              status: task.status,
            })),
          },
          link: `/admin/projects/${project._id}`,
          score: related.length ? Math.round((done / related.length) * 100) : 0,
        };
      }),
      sprint_performance: selectedSprints.map((sprint) => {
        const snapshot = sprint.closureSnapshot;
        const live = selectedTasks.filter(
          (task) => keyOf(task.sprintId) === keyOf(sprint),
        );
        const planned =
          snapshot?.committedTaskCount ??
          sprint.plannedScope?.length ??
          live.length;
        const done =
          snapshot?.completedTaskCount ??
          live.filter((task) => task.status === "done").length;
        const points =
          snapshot?.plannedStoryPoints ??
          sprint.plannedScope?.reduce(
            (sum, item) => sum + (Number(item.storyPoints) || 0),
            0,
          ) ??
          live.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
        const completedPoints =
          snapshot?.completedStoryPoints ??
          live
            .filter((task) => task.status === "done")
            .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
        return {
          id: sprint._id,
          title: sprint.name,
          project: projectName(sprint.projectId),
          sprint: sprint.name,
          employee: "—",
          metric: `${done}/${planned} tasks · ${completedPoints}/${points} SP`,
          details: {
            status: sprint.status,
            completion:
              snapshot?.completionPercentage ??
              (planned ? Math.round((done / planned) * 100) : 0),
            scopeChanges: sprint.scopeChanges || [],
            carryover: snapshot?.carriedOverTaskCount ?? null,
          },
          link: `/admin/sprints/${sprint._id}`,
          score: completedPoints,
        };
      }),
      burndown: selectedSprints.map((sprint) => {
        const snapshot = sprint.closureSnapshot;
        const live = selectedTasks.filter(
          (task) => keyOf(task.sprintId) === keyOf(sprint),
        );
        const planned =
          snapshot?.plannedStoryPoints ??
          sprint.plannedScope?.reduce(
            (sum, item) => sum + (Number(item.storyPoints) || 0),
            0,
          ) ??
          live.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
        const remaining = snapshot
          ? Math.max(0, planned - (Number(snapshot.completedStoryPoints) || 0))
          : live
              .filter((task) => task.status !== "done")
              .reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0);
        return {
          id: sprint._id,
          title: sprint.name,
          project: projectName(sprint.projectId),
          sprint: sprint.name,
          employee: "—",
          metric: `${remaining} SP remaining of ${planned} SP`,
          details: {
            status: sprint.status,
            recordedTrend:
              "Daily status history is not stored for this sprint; only current or closure snapshot totals are available.",
          },
          link: `/admin/sprints/${sprint._id}`,
          score: remaining,
        };
      }),
      velocity: selectedSprints
        .filter((sprint) => String(sprint.status).toLowerCase() === "completed")
        .map((sprint) => {
          const snapshot = sprint.closureSnapshot;
          return {
            id: sprint._id,
            title: sprint.name,
            project: projectName(sprint.projectId),
            sprint: sprint.name,
            employee: "—",
            metric: snapshot
              ? `${snapshot.completedStoryPoints || 0} completed / ${snapshot.plannedStoryPoints || 0} planned SP`
              : "Historical snapshot unavailable",
            details: snapshot
              ? {
                  plannedStoryPoints: snapshot.plannedStoryPoints,
                  completedStoryPoints: snapshot.completedStoryPoints,
                  completionPercentage: snapshot.completionPercentage,
                  closedAt: snapshot.closedAt,
                }
              : {
                  unavailable:
                    "No closure snapshot was stored. Historical velocity is omitted.",
                },
            link: `/admin/sprints/${sprint._id}`,
            score: Number(snapshot?.completedStoryPoints) || 0,
          };
        }),
      task_status: [
        ...new Set(selectedTasks.map((task) => task.status || "unknown")),
      ]
        .sort()
        .map((status) => {
          const related = selectedTasks.filter(
            (task) => (task.status || "unknown") === status,
          );
          return {
            id: status,
            title: status.replaceAll("_", " "),
            project: "All selected",
            sprint: "—",
            employee: "—",
            metric: `${related.length} tasks · ${selectedTasks.length ? Math.round((related.length / selectedTasks.length) * 100) : 0}%`,
            details: related.map((task) => ({
              id: task.taskId,
              title: task.title,
              project: projectName(task.projectId),
              assignees: employeeNames(task),
            })),
            score: related.length,
          };
        }),
      employee_work: users
        .filter((user) => allowedEmployees.has(keyOf(user)))
        .map((user) => {
          const assigned = selectedTasks.filter((task) =>
            getTaskAssigneeIds(task).includes(keyOf(user)),
          );
          const related = assigned.filter(
            (task) =>
              !tasks.some((child) => keyOf(child.parentTaskId) === keyOf(task)),
          );
          const completed = related.filter((task) => task.status === "done");
          const effort = related.reduce(
            (sum, task) => sum + (Number(task.estimatedHours) || 0),
            0,
          );
          return {
            id: user._id,
            title: user.name,
            project:
              [
                ...new Set(assigned.map((task) => projectName(task.projectId))),
              ].join(", ") || "—",
            sprint:
              [
                ...new Set(assigned.map((task) => sprintName(task.sprintId))),
              ].join(", ") || "—",
            employee: user.name,
            metric: `${completed.length}/${related.length} completed · ${hours(effort)} estimated`,
            details: {
              department: user.department,
              designation: user.designation,
              tasks: assigned.map((task) => ({
                id: task.taskId,
                title: task.title,
                project: projectName(task.projectId),
                sprint: sprintName(task.sprintId),
                status: task.status,
                estimatedHours: task.estimatedHours ?? null,
                storyPoints: task.storyPoints ?? null,
              })),
            },
            link: `/admin/employees/${user._id}`,
            score: completed.length,
          };
        }),
      capacity: capacity
        .filter(
          (row) =>
            (!projectId ||
              row.tasks.some((task) => keyOf(task.projectId) === projectId)) &&
            (!employeeId || keyOf(row.user) === employeeId) &&
            (!department || row.user.department === department),
        )
        .map((row) => ({
          id: row.user._id,
          title: row.user.name,
          project:
            [...new Set(row.tasks.map((task) => task.projectName))].join(
              ", ",
            ) || "—",
          sprint:
            [...new Set(row.tasks.map((task) => task.sprintName))].join(", ") ||
            "—",
          employee: row.user.name,
          metric: `${hours(row.allocated)} / ${hours(row.capacity)} · ${row.utilization ?? "N/A"}%`,
          details: {
            department: row.user.department,
            remaining: row.remaining,
            overallocation: row.overallocation,
            unestimatedCount: row.unestimatedCount,
            tasks: row.tasks,
          },
          score: row.utilization || 0,
        })),
      time_logs: [
        ...tasks.filter(taskScopeMatches).flatMap((task) =>
          (task.workLogs || [])
            .filter((log) => {
              const authorId = keyOf(log.author);
              const date = dateOf(
                log.workDate || log.loggedAt || log.createdAt,
              );
              return (
                (!(employeeId || department) ||
                  allowedEmployees.has(authorId)) &&
                (!from || (date && date >= from)) &&
                (!to || (date && date <= to))
              );
            })
            .map((log) => ({
              id: log._id,
              title: `${task.taskId} · ${task.title}`,
              project: projectName(task.projectId),
              sprint: sprintName(task.sprintId),
              employee:
                log.author?.name ||
                users.find((user) => keyOf(user) === keyOf(log.author))?.name ||
                "Unknown",
              metric: hours(log.hours),
              date: dateOf(log.workDate || log.loggedAt || log.createdAt),
              details: {
                type: "Task",
                description: log.note || log.description,
                workDate: log.workDate || log.loggedAt,
                estimatedHours: task.estimatedHours ?? null,
              },
              score: Number(log.hours) || 0,
            })),
        ),
        ...bugs.filter(taskScopeMatches).flatMap((bug) =>
          (bug.timeLogs || [])
            .filter((log) => {
              const authorId = keyOf(log.author);
              const date = dateOf(log.loggedAt || log.createdAt);
              return (
                (!(employeeId || department) ||
                  allowedEmployees.has(authorId)) &&
                (!from || (date && date >= from)) &&
                (!to || (date && date <= to))
              );
            })
            .map((log) => ({
              id: log._id,
              title: `${bug.bugId} · ${bug.title}`,
              project: projectName(bug.projectId),
              sprint: sprintName(bug.sprintId),
              employee:
                log.author?.name ||
                users.find((user) => keyOf(user) === keyOf(log.author))?.name ||
                "Unknown",
              metric: hours(log.hours),
              date: dateOf(log.loggedAt || log.createdAt),
              details: {
                type: "Bug",
                description: log.note || "",
                workDate: log.loggedAt,
              },
              score: Number(log.hours) || 0,
            })),
        ),
      ],
      effort: selectedTasks
        .filter(
          (task) => task.estimatedHours != null || (task.workLogs || []).length,
        )
        .map((task) => {
          const actual = (task.workLogs || []).reduce(
            (sum, log) => sum + (Number(log.hours) || 0),
            0,
          );
          const estimate =
            task.estimatedHours == null ? null : Number(task.estimatedHours);
          return {
            id: task._id,
            title: `${task.taskId} · ${task.title}`,
            project: projectName(task.projectId),
            sprint: sprintName(task.sprintId),
            employee: employeeNames(task),
            metric: `${estimate == null ? "Not set" : hours(estimate)} estimate · ${hours(actual)} actual`,
            date: dateOf(task.dueDate || task.createdAt),
            details: {
              variance:
                estimate == null ? "Not calculated" : hours(actual - estimate),
              workLogs: task.workLogs || [],
            },
            link: `/admin/tasks/${task._id}`,
            score: actual - (estimate || 0),
          };
        }),
      bugs: selectedBugs.map((bug) => {
        const closed = ["closed", "verified"].includes(
          String(bug.workflowStatus).toLowerCase(),
        );
        const ageDays = bug.createdAt
          ? Math.max(
              0,
              Math.floor(
                ((bug.resolvedAt ? new Date(bug.resolvedAt) : new Date()) -
                  new Date(bug.createdAt)) /
                  86400000,
              ),
            )
          : null;
        return {
          id: bug._id,
          title: `${bug.bugId} · ${bug.title}`,
          project: projectName(bug.projectId),
          sprint: sprintName(bug.sprintId),
          employee: bug.assignedTo?.name || "Unassigned",
          metric: `${bug.severity} · ${bug.workflowStatus || "Open"} · ${closed ? `${ageDays ?? "—"}d to resolution` : `${ageDays ?? "—"}d open`}`,
          date: dateOf(bug.createdAt),
          details: {
            severity: bug.severity,
            priority: bug.priority,
            createdAt: bug.createdAt,
            resolvedAt: bug.resolvedAt,
            resolutionDays: bug.resolvedAt && bug.createdAt ? ageDays : null,
            resolutionNotes: bug.resolutionNotes,
            targetResolutionDate: bug.targetResolutionDate,
          },
          link: "/admin/bugs",
          score: ageDays || 0,
        };
      }),
      risks: selectedTasks
        .filter(
          (task) =>
            task.isBlocked ||
            (task.dueDate &&
              dateOf(task.dueDate) < new Date().toISOString().slice(0, 10) &&
              task.status !== "done"),
        )
        .map((task) => ({
          id: task._id,
          title: `${task.taskId} · ${task.title}`,
          project: projectName(task.projectId),
          sprint: sprintName(task.sprintId),
          employee: employeeNames(task),
          metric: task.isBlocked
            ? `Blocked · ${task.blockReason || "Reason not recorded"}`
            : `Overdue · ${dateOf(task.dueDate)}`,
          date: dateOf(task.dueDate),
          details: {
            status: task.status,
            dueDate: task.dueDate,
            blockReason: task.blockReason,
          },
          link: `/admin/tasks/${task._id}`,
          score: task.isBlocked ? 2 : 1,
        })),
    };
    const rows = rowsByReport[selectedReport] || [];
    const numericTotal = rows.reduce(
      (sum, row) => sum + (Number(row.score) || 0),
      0,
    );
    return { rows, totals, numericTotal };
  }, [
    tasks,
    bugs,
    sprints,
    projects,
    users,
    capacity,
    selectedReport,
    projectId,
    employeeId,
    sprintId,
    department,
    from,
    to,
  ]);
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(data.rows.length / pageSize));
  const pageRows = printing
    ? data.rows
    : data.rows.slice(page * pageSize, (page + 1) * pageSize);
  const exportCsv = () => {
    const lines = [
      [
        "Report",
        "Record",
        "Project",
        "Sprint",
        "Employee",
        "Date",
        "Metric",
        "Details",
      ],
      ...data.rows.map((row) => [
        reports.find((item) => item[0] === selectedReport)?.[1],
        row.title,
        row.project,
        row.sprint,
        row.employee,
        row.date,
        row.metric,
        JSON.stringify(row.details),
      ]),
    ].map((line) => line.map(quote).join(","));
    const url = URL.createObjectURL(
      new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedReport}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const openDetails = (row) => {
    if (row.link) navigate(row.link);
  };
  const selected = reports.find((item) => item[0] === selectedReport);
  return (
    <section className="space-y-5 font-sans print:space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Reports &amp; Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Management reporting from project, sprint, task, bug, capacity, and
            time log records.
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button
            onClick={exportCsv}
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          >
            <Download size={15} />
            CSV / Excel
          </button>
          <button
            onClick={() => {
              setPrinting(true);
              setTimeout(() => {
                window.print();
                setPrinting(false);
              }, 100);
            }}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"
          >
            <Printer size={15} />
            PDF / Print
          </button>
        </div>
      </header>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
        {reports.map((report) => (
          <button
            key={report[0]}
            onClick={() => setSelectedReport(report[0])}
            className={`rounded-xl border p-3 text-left ${selectedReport === report[0] ? "border-blue-500 bg-blue-50" : "bg-white hover:border-slate-300"}`}
          >
            <b className="block text-xs text-slate-800">{report[1]}</b>
            <span className="mt-1 block text-[11px] text-slate-500">
              {report[2]}
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3 text-xs print:hidden">
        <select
          className="rounded-lg border px-3 py-2"
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
        >
          <option value="">All projects</option>
          {projects.map((project) => (
            <option key={project._id} value={project._id}>
              {project.name}
            </option>
          ))}
        </select>
        <select
          className="rounded-lg border px-3 py-2"
          value={employeeId}
          onChange={(event) => setEmployeeId(event.target.value)}
        >
          <option value="">All employees</option>
          {users.map((user) => (
            <option key={user._id} value={user._id}>
              {user.name}
            </option>
          ))}
        </select>
        <select
          className="rounded-lg border px-3 py-2"
          value={sprintId}
          onChange={(event) => setSprintId(event.target.value)}
        >
          <option value="">All sprints</option>
          {sprints.map((sprint) => (
            <option key={sprint._id} value={sprint._id}>
              {sprint.name}
            </option>
          ))}
        </select>
        <select
          className="rounded-lg border px-3 py-2"
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
        >
          <option value="">All departments</option>
          {[...new Set(users.map((user) => user.department).filter(Boolean))]
            .sort()
            .map((value) => (
              <option key={value}>{value}</option>
            ))}
        </select>
        <input
          aria-label="From date"
          type="date"
          className="rounded-lg border px-3 py-2"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
        <input
          aria-label="To date"
          type="date"
          className="rounded-lg border px-3 py-2"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
        {selectedReport === "capacity" && (
          <select
            className="rounded-lg border px-3 py-2"
            value={capacityPeriod}
            onChange={(event) => setCapacityPeriod(event.target.value)}
          >
            <option value="week">Weekly capacity</option>
            <option value="month">Monthly capacity</option>
          </select>
        )}
      </div>
      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b p-4">
          <div>
            <h2 className="font-bold text-slate-900">{selected?.[1]}</h2>
            <p className="text-xs text-slate-500">
              {selected?.[2]} · {data.rows.length} records
            </p>
          </div>
          <BarChart3 className="text-blue-600" />
        </div>
        {[
          "project_progress",
          "sprint_performance",
          "burndown",
          "velocity",
          "task_status",
        ].includes(selectedReport) && (
          <div className="flex flex-wrap gap-3 border-b bg-slate-50 p-4 text-xs">
            <span>
              Selected tasks: <b>{data.totals.tasks}</b>
            </span>
            <span>
              Completed: <b>{data.totals.done}</b>
            </span>
            <span>
              Estimated: <b>{hours(data.totals.estimated)}</b>
            </span>
            <span>
              Actual: <b>{hours(data.totals.actual)}</b>
            </span>
          </div>
        )}
        {selectedReport === "burndown" && (
          <p className="border-b px-4 py-3 text-xs text-amber-800">
            Daily historical points require recorded status snapshots. This
            report uses live remaining Story Points or the saved Sprint closure
            snapshot and does not invent a daily trajectory.
          </p>
        )}
        {selectedReport === "employee_work" && (
          <p className="border-b px-4 py-3 text-xs text-blue-800">
            Use this view to plan assignments and identify support needs. Task
            counts and Story Points are context, not employee performance
            rankings.
          </p>
        )}
        {(selectedReport === "velocity" || selectedReport === "bugs") && (
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            {selectedReport === "velocity"
              ? data.rows.map((row) => (
                  <div key={row.id} className="rounded-lg bg-slate-50 p-3">
                    <div className="mb-2 flex justify-between text-xs">
                      <span>{row.title}</span>
                      <b>
                        {row.details.completedStoryPoints ?? "—"} /{" "}
                        {row.details.plannedStoryPoints ?? "—"} SP
                      </b>
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-slate-200">
                      <div
                        className="h-full bg-emerald-600"
                        style={{
                          width: `${Math.max(0, Math.min(100, row.details.completionPercentage || 0))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))
              : ["Critical", "Major", "Minor", "Low", "Blocker"].map(
                  (severity) => {
                    const count = data.rows.filter(
                      (row) => row.details.severity === severity,
                    ).length;
                    const maximum = Math.max(
                      1,
                      ...["Critical", "Major", "Minor", "Low", "Blocker"].map(
                        (item) =>
                          data.rows.filter(
                            (row) => row.details.severity === item,
                          ).length,
                      ),
                    );
                    return (
                      <div
                        key={severity}
                        className="flex items-center gap-3 text-xs"
                      >
                        <span className="w-16">{severity}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded bg-slate-100">
                          <div
                            className="h-full bg-blue-600"
                            style={{ width: `${(count / maximum) * 100}%` }}
                          />
                        </div>
                        <b>{count}</b>
                      </div>
                    );
                  },
                )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                {[
                  "Record",
                  "Project",
                  "Sprint",
                  "Employee",
                  "Metric",
                  "Date",
                  "Details",
                ].map((label) => (
                  <th key={label} className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {pageRows.map((row) => (
                <tr key={row.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold">
                    {row.link ? (
                      <button
                        onClick={() => openDetails(row)}
                        className="text-blue-700 hover:underline"
                      >
                        {row.title}
                      </button>
                    ) : (
                      row.title
                    )}
                  </td>
                  <td className="px-4 py-3">{row.project || "—"}</td>
                  <td className="px-4 py-3">{row.sprint || "—"}</td>
                  <td className="px-4 py-3">{row.employee || "—"}</td>
                  <td className="px-4 py-3 font-medium">{row.metric}</td>
                  <td className="px-4 py-3">{row.date || "—"}</td>
                  <td className="px-4 py-3">
                    <details>
                      <summary className="cursor-pointer text-blue-700">
                        Drill down
                      </summary>
                      <pre className="mt-2 max-w-[360px] whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-[10px]">
                        {JSON.stringify(row.details, null, 2)}
                      </pre>
                    </details>
                  </td>
                </tr>
              ))}
              {!pageRows.length && (
                <tr>
                  <td colSpan="7" className="p-12 text-center text-slate-500">
                    No report records match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <footer className="flex items-center justify-between border-t px-4 py-3 text-xs text-slate-500 print:hidden">
          <span>
            Page {page + 1} of {pageCount} · {data.rows.length} records
          </span>
          <div className="flex gap-2">
            <button
              disabled={page === 0}
              onClick={() => setPage(Math.max(0, page - 1))}
              className="rounded border p-1 disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(Math.min(pageCount - 1, page + 1))}
              className="rounded border p-1 disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </footer>
      </article>
    </section>
  );
}
