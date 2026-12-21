import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock3,
  Flag,
  GitBranch,
  Layers3,
  ListFilter,
  Rows3,
  Calendar,
} from "lucide-react";
import TaskDetailDrawer from "../modals/TaskDetailDrawer";

const dayLength = 86_400_000;
const weekWidth = 136;
const dayWidth = weekWidth / 7;
const dateLabel = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const recordId = (value) => String(value?._id ?? value ?? "");
const isDone = (task) => task.status === "done";

function calendarDay(value) {
  if (!value) return null;
  const date = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = Date.parse(date);
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === date
    ? time / dayLength
    : null;
}

function dateRange(start, end) {
  if (start == null || end == null || end < start) return null;
  return { start, end };
}

function completion(tasks) {
  const done = tasks.filter(isDone).length;
  return {
    done,
    total: tasks.length,
    percent: tasks.length ? Math.round((100 * done) / tasks.length) : 0,
  };
}

const statusTone = (status) => {
  const normalized = String(status || "")
    .toLowerCase()
    .replaceAll(" ", "_");
  if (["done", "completed"].includes(normalized))
    return "bg-emerald-500 border-emerald-600";
  if (["in_progress", "active", "testing"].includes(normalized))
    return "bg-blue-500 border-blue-600";
  if (["review"].includes(normalized)) return "bg-violet-500 border-violet-600";
  if (["blocked", "on_hold"].includes(normalized))
    return "bg-rose-500 border-rose-600";
  return "bg-slate-400 border-slate-500";
};

/**
 * Restructured Hierarchy: Sprint → Projects → Tasks
 */
function makeHierarchyRows(sprints, projects, tasks) {
  function taskRow(task) {
    const end = calendarDay(task.dueDate);
    const inferredStart = end != null ? end : null;
    const start = calendarDay(task.startDate) ?? inferredStart;
    return {
      id: task._id,
      kind: "task",
      name: task.title,
      code: task.taskId,
      status: (task.status || "todo").replaceAll("_", " "),
      range: dateRange(start, end),
      dependency: String(task.dependencies ?? "").trim(),
      done: isDone(task),
    };
  }

  return sprints.flatMap((sprint) => {
    const sprintIdStr = recordId(sprint._id);
    // Find projects associated with this sprint via sprintIds
    const sprintProjects = projects.filter((p) =>
      (p.sprintIds || []).map(recordId).includes(sprintIdStr),
    );
    const sprintTasks = tasks.filter(
      (task) => recordId(task.sprintId) === sprintIdStr,
    );
    const sprintStart = calendarDay(sprint.startDate);

    const sprintRow = {
      id: sprint._id,
      kind: "sprint",
      name: sprint.name,
      code: sprint.sprintId,
      status: sprint.status,
      range: dateRange(sprintStart, calendarDay(sprint.endDate)),
      progress: completion(sprintTasks),
    };

    return [
      sprintRow,
      ...sprintProjects.flatMap((project) => {
        const projIdStr = recordId(project._id);
        const projTasksInSprint = sprintTasks.filter(
          (task) => recordId(task.projectId) === projIdStr,
        );
        const projectRow = {
          id: `${sprintIdStr}-${project._id}`,
          kind: "project",
          name: project.name,
          code: project.key,
          status: project.status,
          range: dateRange(
            calendarDay(project.startDate),
            calendarDay(project.endDate),
          ),
          progress: completion(projTasksInSprint),
        };
        return [projectRow, ...projTasksInSprint.map((task) => taskRow(task))];
      }),
    ];
  });
}

function DependencyLines({ rows, firstDay, width }) {
  const markerId = useId();
  const overlay = useRef(null);
  const [layout, setLayout] = useState({ height: 0, centers: new Map() });

  useLayoutEffect(() => {
    const body = overlay.current.parentElement;
    const elements = Array.from(body.querySelectorAll("[data-timeline-row]"));
    function measure() {
      setLayout({
        height: body.clientHeight,
        centers: new Map(
          elements.map((element) => [
            element.dataset.timelineRow,
            element.offsetTop + element.offsetHeight / 2,
          ]),
        ),
      });
    }
    measure();
    const observer = new ResizeObserver(measure);
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [rows]);

  const tasksByKey = new Map();
  rows
    .filter((row) => row.kind === "task")
    .forEach((row) => {
      tasksByKey.set(row.id, row);
      if (row.code) tasksByKey.set(row.code.toUpperCase(), row);
    });

  return (
    <svg
      ref={overlay}
      className="pointer-events-none absolute top-0 right-0 z-10 text-indigo-500"
      width={width}
      height={layout.height}
      aria-hidden="true"
    >
      <defs>
        <marker
          id={markerId}
          markerWidth="7"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L7 4 L0 8 Z" fill="currentColor" />
        </marker>
      </defs>
      {rows.map((target) => {
        if (!target.dependency || !target.range) return null;
        const source =
          tasksByKey.get(target.dependency) ??
          tasksByKey.get(target.dependency.toUpperCase());
        if (!source?.range || source.id === target.id) return null;
        const fromY = layout.centers.get(source.id);
        const toY = layout.centers.get(target.id);
        if (fromY == null || toY == null) return null;
        const fromX = (source.range.end - firstDay + 1) * dayWidth - 2;
        const toX = Math.max(
          10,
          (target.range.start - firstDay) * dayWidth + 2,
        );
        const bend = Math.min(width - 4, fromX + 10);
        const approach = Math.max(1, toX - 9);
        const betweenY = toY + Math.sign(fromY - toY) * 15;
        const path =
          toX - fromX > 20
            ? `M${fromX},${fromY} H${(fromX + toX) / 2} V${toY} H${toX}`
            : `M${fromX},${fromY} H${bend} V${betweenY} H${approach} V${toY} H${toX}`;
        return (
          <path
            key={target.id}
            data-dependency={`${source.code} → ${target.code}`}
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            markerEnd={`url(#${markerId})`}
          />
        );
      })}
    </svg>
  );
}

export default function SprintTimelineView({
  tasks = [],
  sprints = [],
  projects = [],
  token,
  fetchAllData,
}) {
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [showTasks, setShowTasks] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const rows = makeHierarchyRows(sprints, projects, tasks);
  const visibleRows = rows.filter((row) => {
    if (row.kind === "task") {
      if (!showTasks) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
    }
    return true;
  });
  const ranges = rows.flatMap((row) => (row.range ? [row.range] : []));
  const [today] = useState(() => Math.floor(Date.now() / dayLength));
  const firstDay = ranges.reduce(
    (min, range) => Math.min(min, range.start),
    ranges[0]?.start ?? today,
  );
  const lastDay = ranges.reduce(
    (max, range) => Math.max(max, range.end),
    firstDay,
  );
  const weeks = Math.ceil((lastDay - firstDay + 1) / 7);
  const width = weeks * weekWidth;
  const todayOffset = (today - firstDay) * dayWidth;
  const taskStats = useMemo(() => {
    const taskRows = rows.filter((row) => row.kind === "task");
    const complete = taskRows.filter((row) => row.done).length;
    const active = taskRows.filter(
      (row) =>
        !row.done && ["in progress", "testing", "review"].includes(row.status),
    ).length;
    return {
      total: taskRows.length,
      complete,
      active,
      percent: taskRows.length
        ? Math.round((complete / taskRows.length) * 100)
        : 0,
    };
  }, [rows]);

  return (
    <section className="space-y-6 font-sans">
      <div className="rounded-3xl bg-gradient-to-br from-[#0f172a] via-[#172554] to-[#1d4ed8] p-6 text-white shadow-xl shadow-blue-950/10 md:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-200">
              <GitBranch className="h-4 w-4" /> Governance &amp; Roadmap
            </div>
            <h2 className="text-3xl font-extrabold tracking-tight">
              Sprint → Projects → Tasks Timeline
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-blue-100">
              Governance roadmap structured hierarchically from Sprint to
              Projects and Tasks.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-xs font-semibold backdrop-blur-sm">
            <CalendarDays className="h-4 w-4 text-blue-200" />
            {weeks} week{weeks === 1 ? "" : "s"} planned
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Total tasks",
            value: taskStats.total,
            icon: Layers3,
            tone: "text-blue-600 bg-blue-50",
          },
          {
            label: "Completed",
            value: `${taskStats.complete} · ${taskStats.percent}%`,
            icon: CheckCircle2,
            tone: "text-emerald-600 bg-emerald-50",
          },
          {
            label: "In motion",
            value: taskStats.active,
            icon: CircleDot,
            tone: "text-violet-600 bg-violet-50",
          },
          {
            label: "Today",
            value: dateLabel.format(today * dayLength),
            icon: Clock3,
            tone: "text-amber-600 bg-amber-50",
          },
        ].map(({ label, value, icon: Icon, tone }) => (
          <div
            key={label}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {label}
              </span>
              <span className={`rounded-xl p-2 ${tone}`}>
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-xl font-extrabold text-[#0F172A]">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />
            In progress
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Completed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
            Review
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
            Planned
          </span>
        </div>
        <span className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <Flag className="h-3.5 w-3.5 text-rose-500" />
          Arrows show task dependencies
        </span>
      </div>
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A]">
          <ListFilter className="h-4 w-4 text-indigo-600" />
          Roadmap view (Sprint → Projects → Tasks)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50"
          >
            <option value="all">All task statuses</option>
            <option value="todo">To do</option>
            <option value="in progress">In progress</option>
            <option value="review">Review</option>
            <option value="testing">Testing</option>
            <option value="done">Completed</option>
          </select>
          <button
            type="button"
            onClick={() => setShowTasks((value) => !value)}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${showTasks ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}
          >
            <Rows3 className="h-3.5 w-3.5" />
            {showTasks ? "Tasks visible" : "Tasks hidden"}
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-[#475569] font-normal">
          No sprints found.
        </p>
      ) : (
        <div
          className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"
          tabIndex={0}
          role="region"
          aria-label="Scrollable Gantt timeline"
        >
          <div
            className="w-max"
            style={{ "--timeline-label-width": "clamp(10rem, 30vw, 21rem)" }}
          >
            <div className="flex border-b border-slate-200 bg-slate-100">
              <div className="sticky left-0 z-20 flex w-(--timeline-label-width) shrink-0 items-center border-r border-slate-200 bg-slate-100 px-4 text-sm font-bold text-[#0F172A]">
                Sprint / project / task
              </div>
              {Array.from({ length: weeks }, (_, index) => {
                const start = firstDay + index * 7;
                const end = start + 6;
                return (
                  <div
                    key={start}
                    className="shrink-0 border-r border-slate-200 py-2 text-center text-xs font-semibold whitespace-nowrap text-[#475569]"
                    style={{ width: weekWidth }}
                  >
                    {dateLabel.format(start * dayLength)} –{" "}
                    {dateLabel.format(end * dayLength)}
                    <div className="mt-0.5 font-normal text-slate-500 text-[11px]">
                      {[
                        ...new Set(
                          [start, end].map((day) =>
                            new Date(day * dayLength).getUTCFullYear(),
                          ),
                        ),
                      ].join(" – ")}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="relative">
              {todayOffset >= 0 && todayOffset <= width && (
                <div
                  className="pointer-events-none absolute bottom-0 top-0 z-30 border-l-2 border-dashed border-rose-400"
                  style={{
                    left: `calc(var(--timeline-label-width) + ${todayOffset}px)`,
                  }}
                >
                  <span className="absolute -top-6 -left-4 rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    TODAY
                  </span>
                </div>
              )}
              {visibleRows.map((row) => {
                const labelBackground =
                  row.kind === "sprint"
                    ? "bg-indigo-50"
                    : row.kind === "project"
                      ? "bg-slate-100"
                      : "bg-white";
                const label = (
                  <>
                    <span className="block [overflow-wrap:anywhere] text-sm font-semibold text-[#0F172A]">
                      {row.name}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-2 text-xs text-[#475569]">
                      {row.code && (
                        <span className="text-indigo-700 font-bold">
                          {row.code}
                        </span>
                      )}
                      {row.status && (
                        <span className="capitalize font-medium">
                          {row.status}
                        </span>
                      )}
                      {row.progress && (
                        <span className="font-medium">
                          {row.progress.done}/{row.progress.total} done ·{" "}
                          {row.progress.percent}%
                        </span>
                      )}
                    </span>
                    {row.dependency && (
                      <span className="mt-1 block [overflow-wrap:anywhere] text-xs text-indigo-700 font-medium">
                        Depends on {row.dependency}
                      </span>
                    )}
                  </>
                );
                return (
                  <div
                    key={row.id}
                    data-timeline-row={row.id}
                    className="flex min-h-14 border-b border-slate-200 last:border-b-0"
                  >
                    <div
                      className={`sticky left-0 z-20 flex w-(--timeline-label-width) shrink-0 items-center border-r border-slate-200 ${labelBackground}`}
                    >
                      {row.kind === "task" ? (
                        <button
                          type="button"
                          className="w-full py-2 pr-3 pl-8 text-left hover:bg-slate-50 focus-visible:outline-indigo-600 cursor-pointer"
                          onClick={() => setSelectedTaskId(row.id)}
                        >
                          {label}
                        </button>
                      ) : (
                        <div
                          className={`w-full py-2 pr-3 ${row.kind === "project" ? "pl-6" : "pl-4"}`}
                        >
                          {label}
                        </div>
                      )}
                    </div>
                    <div
                      className={`relative flex shrink-0 items-center ${labelBackground} transition-colors hover:bg-blue-50/40`}
                      style={{
                        width,
                        backgroundImage:
                          "linear-gradient(to right, transparent calc(100% - 1px), #e2e8f0 calc(100% - 1px))",
                        backgroundSize: `${weekWidth}px 100%`,
                      }}
                    >
                      {row.range ? (
                        <div
                          className={`absolute h-5 rounded-md border shadow-sm ${row.kind === "sprint" ? "border-indigo-400 bg-indigo-200" : row.kind === "project" ? "border-slate-400 bg-slate-300" : statusTone(row.status)}`}
                          data-timeline-bar={row.code}
                          title={`${row.name} · ${new Date(row.range.start * dayLength).toISOString().slice(0, 10)} to ${new Date(row.range.end * dayLength).toISOString().slice(0, 10)}`}
                          style={{
                            left: (row.range.start - firstDay) * dayWidth,
                            width:
                              (row.range.end - row.range.start + 1) * dayWidth,
                          }}
                        >
                          {row.progress && (
                            <div
                              className={`h-full rounded-md ${row.kind === "sprint" ? "bg-indigo-700" : "bg-slate-600"}`}
                              style={{ width: `${row.progress.percent}%` }}
                            />
                          )}
                        </div>
                      ) : (
                        <span className="pl-3 text-xs text-slate-500 font-normal">
                          No valid date range
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              <DependencyLines
                rows={visibleRows}
                firstDay={firstDay}
                width={width}
              />
            </div>
          </div>
        </div>
      )}
      {selectedTaskId && (
        <TaskDetailDrawer
          taskId={selectedTaskId}
          token={token}
          onClose={() => setSelectedTaskId(null)}
          fetchAllData={fetchAllData}
        />
      )}
    </section>
  );
}
