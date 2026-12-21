import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import TaskDetailDrawer from "../modals/TaskDetailDrawer";
import { getTaskAssigneeIds } from "../utils/taskAssignees";

const keyOf = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDate = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`) : null;
const colors = {
  "Project start": "bg-blue-50 text-blue-800 border-blue-200",
  "Project end": "bg-indigo-50 text-indigo-800 border-indigo-200",
  "Sprint start": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "Sprint end": "bg-teal-50 text-teal-800 border-teal-200",
  "Sprint review": "bg-violet-50 text-violet-800 border-violet-200",
  "Task deadline": "bg-amber-50 text-amber-800 border-amber-200",
  "Bug target": "bg-rose-50 text-rose-800 border-rose-200",
  Milestone: "bg-purple-50 text-purple-800 border-purple-200",
};

export default function AdminCalendarView({
  tasks = [],
  sprints = [],
  projects = [],
  bugs = [],
  users = [],
  token,
  fetchAllData,
}) {
  const [mode, setMode] = useState("month");
  const [cursor, setCursor] = useState(new Date());
  const [projectFilter, setProjectFilter] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const events = useMemo(() => {
    const output = [];
    const add = (
      date,
      type,
      title,
      itemType,
      itemId,
      projectId,
      employeeIds = [],
      details = "",
    ) => {
      const parsed = parseDate(date);
      if (parsed && !Number.isNaN(parsed.getTime()))
        output.push({
          date: keyOf(parsed),
          type,
          title,
          itemType,
          itemId: String(itemId || ""),
          projectId: String(projectId?._id || projectId || ""),
          employeeIds: employeeIds.map((id) => String(id?._id || id)),
          details,
        });
    };
    projects.forEach((project) => {
      const members = [...(project.members || []), project.lead].filter(
        Boolean,
      );
      add(
        project.startDate,
        "Project start",
        `${project.key || ""} ${project.name}`,
        "project",
        project._id,
        project._id,
        members,
        project.description || project.status || "",
      );
      add(
        project.endDate,
        "Project end",
        `${project.key || ""} ${project.name}`,
        "project",
        project._id,
        project._id,
        members,
        project.description || project.status || "",
      );
      (project.milestones || []).forEach((milestone) =>
        add(
          milestone.dueDate,
          "Milestone",
          milestone.name,
          "project",
          project._id,
          project._id,
          members,
          milestone.status || "",
        ),
      );
    });
    sprints.forEach((sprint) => {
      const sprintProject =
        sprint.projectId?._id || sprint.projectId || sprint.projectIds?.[0];
      const members = sprint.members || [];
      add(
        sprint.startDate,
        "Sprint start",
        sprint.name,
        "sprint",
        sprint._id,
        sprintProject,
        members,
        sprint.goal || sprint.status || "",
      );
      add(
        sprint.endDate,
        "Sprint end",
        sprint.name,
        "sprint",
        sprint._id,
        sprintProject,
        members,
        sprint.status || "",
      );
      add(
        sprint.endDate,
        "Sprint review",
        `${sprint.name} review`,
        "sprint",
        sprint._id,
        sprintProject,
        members,
        "Review event at sprint end",
      );
    });
    tasks.forEach((task) =>
      add(
        task.dueDate,
        "Task deadline",
        `${task.taskId || ""} ${task.title}`,
        "task",
        task._id,
        task.projectId,
        getTaskAssigneeIds(task),
        `${task.status || "todo"} · ${task.priority || "medium"}`,
      ),
    );
    bugs.forEach((bug) =>
      add(
        bug.targetResolutionDate,
        "Bug target",
        `${bug.bugId || ""} ${bug.title}`,
        "bug",
        bug._id,
        bug.projectId,
        [bug.assignedTo, bug.qaReviewer, bug.reportedBy].filter(Boolean),
        `${bug.workflowStatus || "Open"} · ${bug.severity || "Major"}`,
      ),
    );
    return output
      .filter(
        (event) =>
          (!projectFilter || event.projectId === projectFilter) &&
          (!employeeFilter || event.employeeIds.includes(employeeFilter)),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [projects, sprints, tasks, bugs, projectFilter, employeeFilter]);
  const dateCells = useMemo(() => {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    if (mode === "month") {
      const gridStart = new Date(start);
      gridStart.setDate(start.getDate() - start.getDay());
      return Array.from({ length: 42 }, (_, index) => {
        const date = new Date(gridStart);
        date.setDate(date.getDate() + index);
        return date;
      });
    }
    if (mode === "week") {
      const gridStart = new Date(cursor);
      gridStart.setDate(cursor.getDate() - cursor.getDay());
      return Array.from({ length: 7 }, (_, index) => {
        const date = new Date(gridStart);
        date.setDate(date.getDate() + index);
        return date;
      });
    }
    return [
      new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()),
    ];
  }, [cursor, mode]);
  const move = (amount) => {
    const next = new Date(cursor);
    if (mode === "month") next.setMonth(next.getMonth() + amount);
    else next.setDate(next.getDate() + amount * (mode === "week" ? 7 : 1));
    setCursor(next);
  };
  const open = (event) => {
    if (event.itemType === "task") setSelectedTaskId(event.itemId);
    else setSelectedEvent(event);
  };
  const periodLabel =
    mode === "month"
      ? cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : mode === "week"
        ? `${dateCells[0].toLocaleDateString()} – ${dateCells[6].toLocaleDateString()}`
        : cursor.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          });
  const today = keyOf(new Date());
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <CalendarDays className="text-blue-600" />
            Calendar Management
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Dates and events from projects, sprints, tasks, bugs, and
            milestones.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by project"
            className="rounded-lg border px-3 py-2 text-sm"
            value={projectFilter}
            onChange={(event) => setProjectFilter(event.target.value)}
          >
            <option value="">All projects</option>
            {projects.map((project) => (
              <option key={project._id} value={project._id}>
                {project.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by employee"
            className="rounded-lg border px-3 py-2 text-sm"
            value={employeeFilter}
            onChange={(event) => setEmployeeFilter(event.target.value)}
          >
            <option value="">All employees</option>
            {users.map((user) => (
              <option key={user._id} value={user._id}>
                {user.name}
              </option>
            ))}
          </select>
        </div>
      </header>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div className="flex items-center gap-2">
            <button
              aria-label="Previous"
              className="rounded-lg border p-2"
              onClick={() => move(-1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              className="rounded-lg border px-3 py-2 text-sm"
              onClick={() => setCursor(new Date())}
            >
              Today
            </button>
            <button
              aria-label="Next"
              className="rounded-lg border p-2"
              onClick={() => move(1)}
            >
              <ChevronRight size={16} />
            </button>
            <h2 className="ml-2 font-semibold">{periodLabel}</h2>
          </div>
          <div className="flex rounded-lg bg-slate-100 p-1">
            {["month", "week", "day"].map((item) => (
              <button
                key={item}
                onClick={() => setMode(item)}
                className={`rounded-md px-3 py-1.5 text-sm capitalize ${mode === item ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        {mode !== "day" && (
          <div className="grid grid-cols-7 border-b bg-slate-50 text-center text-xs font-semibold uppercase text-slate-500">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="py-3">
                {day}
              </div>
            ))}
          </div>
        )}
        <div className={mode === "day" ? "" : "grid grid-cols-7"}>
          {dateCells.map((date) => {
            const key = keyOf(date);
            const dayEvents = events.filter((event) => event.date === key);
            return (
              <div
                key={key}
                className={`${mode === "day" ? "min-h-48" : "min-h-32"} border-b border-r p-2 ${mode === "month" && date.getMonth() !== cursor.getMonth() ? "bg-slate-50/70" : ""}`}
              >
                <div
                  className={`mb-2 flex h-7 w-7 items-center justify-center rounded-full text-sm ${today === key ? "bg-blue-600 font-bold text-white" : "text-slate-700"}`}
                >
                  {date.getDate()}
                </div>
                <div className="space-y-1">
                  {dayEvents.map((event, index) => (
                    <button
                      key={`${event.type}-${event.itemId}-${index}`}
                      onClick={() => open(event)}
                      title={`${event.type}: ${event.title}`}
                      className={`block w-full truncate rounded border px-1.5 py-1 text-left text-[11px] font-medium ${colors[event.type]}`}
                    >
                      {event.type}: {event.title}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="flex flex-wrap gap-2">
        {Object.entries(colors).map(([type, color]) => (
          <span
            key={type}
            className={`rounded-full border px-2.5 py-1 text-xs ${color}`}
          >
            {type}
          </span>
        ))}
      </section>
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex justify-between">
              <h2 className="font-bold">{selectedEvent.type}</h2>
              <button onClick={() => setSelectedEvent(null)} aria-label="Close">
                ×
              </button>
            </div>
            <p className="text-sm font-medium">{selectedEvent.title}</p>
            <p className="text-sm text-slate-500">
              {new Date(`${selectedEvent.date}T00:00:00`).toLocaleDateString()}
            </p>
            <p className="text-sm text-slate-600">
              {selectedEvent.details || "No additional details."}
            </p>
            <button
              onClick={() => {
                const path =
                  selectedEvent.itemType === "project"
                    ? `/admin/projects/${selectedEvent.itemId}`
                    : selectedEvent.itemType === "sprint"
                      ? `/admin/sprints/${selectedEvent.itemId}`
                      : "/admin/bugs";
                window.location.assign(path);
              }}
              className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"
            >
              Open {selectedEvent.itemType} details
            </button>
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
    </div>
  );
}
