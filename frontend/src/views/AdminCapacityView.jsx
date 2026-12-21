import { useEffect, useMemo, useState } from "react";
import {
  Download,
  RefreshCw,
  AlertTriangle,
  Users,
  Clock3,
} from "lucide-react";
import { API_BASE } from "../config/api";
import toast from "../utils/toast";

const control = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
export default function AdminCapacityView({ token, users = [], fetchAllData }) {
  const [period, setPeriod] = useState("week");
  const [department, setDepartment] = useState("All");
  const [rows, setRows] = useState([]);
  const [projects, setProjects] = useState([]);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const response = await fetch(
        `${API_BASE}/v1/reports/capacity?period=${period}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to load team capacity.");
      setRows(data.employees || []);
      setProjects(data.projects || []);
      setConfig(data);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, [token, period]);
  const departments = [
    ...new Set(rows.map((row) => row.user.department).filter(Boolean)),
  ].sort();
  const visible = rows.filter(
    (row) => department === "All" || row.user.department === department,
  );
  const totalCapacity = visible.reduce((sum, row) => sum + row.capacity, 0);
  const totalAllocated = visible.reduce((sum, row) => sum + row.allocated, 0);
  const exportCsv = () => {
    const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [
      [
        "Employee",
        "Department",
        "Designation",
        "Available capacity",
        "Planned hours",
        "Remaining hours",
        "Utilization %",
        "Overallocated",
        "Unestimated tasks",
        "Project",
        "Sprint",
        "Task ID",
        "Task title",
        "Task estimate",
      ],
      ...visible.flatMap((row) =>
        row.tasks.length
          ? row.tasks.map((task) => [
              row.user.name,
              row.user.department,
              row.user.designation,
              row.capacity,
              row.allocated,
              row.remaining,
              row.utilization ?? "Not calculated",
              row.overallocation ? "Yes" : "No",
              row.unestimatedCount,
              task.projectName,
              task.sprintName,
              task.taskId,
              task.title,
              task.estimatedHours ?? "Not set",
            ])
          : [
              [
                row.user.name,
                row.user.department,
                row.user.designation,
                row.capacity,
                row.allocated,
                row.remaining,
                row.utilization ?? "Not calculated",
                row.overallocation ? "Yes" : "No",
                row.unestimatedCount,
              ],
            ],
      ),
    ]
      .map((line) => line.map(quote).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `team-capacity-${period}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const reassign = async (task, selectedEmployee, currentEmployee) => {
    const currentIds = (task.assigneeIds || []).map((item) =>
      String(item._id || item),
    );
    if (!currentIds.length && task.assigneeId)
      currentIds.push(String(task.assigneeId._id || task.assigneeId));
    const response = await fetch(`${API_BASE}/tasks/${task._id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        assigneeIds: [
          ...new Set([
            ...currentIds.filter((id) => id !== String(currentEmployee)),
            String(selectedEmployee),
          ]),
        ],
      }),
    });
    const data = await response.json();
    if (!response.ok)
      return toast.error(data.error || "Could not reassign task.");
    toast.success("Task reassigned.");
    await load();
    if (fetchAllData) await fetchAllData();
  };
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Team Capacity &amp; Workload
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Capacity and planned work across all active projects.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            className={control}
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          >
            <option value="week">Weekly capacity</option>
            <option value="month">Monthly capacity</option>
          </select>
          <button
            onClick={load}
            className={`${control} flex items-center gap-2`}
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={exportCsv}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"
          >
            <Download size={15} />
            Export
          </button>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-3">
        <select
          className={control}
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
        >
          <option>All</option>
          {departments.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <span className="text-sm text-slate-500">
          {config?.startDate
            ? `${new Date(config.startDate).toLocaleDateString()} – ${new Date(config.endDate).toLocaleDateString()}`
            : "Loading period…"}
        </span>
        {config && !config.configurationAvailable && (
          <span className="text-xs text-amber-700">
            Configure organization working days for accurate capacity.
          </span>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">Available capacity</p>
          <strong className="mt-1 block text-2xl">
            {totalCapacity.toFixed(1)}h
          </strong>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">Planned hours</p>
          <strong className="mt-1 block text-2xl">
            {totalAllocated.toFixed(1)}h
          </strong>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">Overallocated employees</p>
          <strong className="mt-1 block text-2xl text-rose-600">
            {visible.filter((row) => row.overallocation).length}
          </strong>
        </div>
      </div>
      <section className="space-y-3">
        {visible.map((row) => (
          <article
            key={row.user._id}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-900">{row.user.name}</h2>
                <p className="text-sm text-slate-500">
                  {row.user.designation || "Team member"} ·{" "}
                  {row.user.department || "No department"}
                </p>
              </div>
              <div
                className={`font-semibold ${row.overallocation ? "text-rose-600" : "text-slate-800"}`}
              >
                {row.allocated.toFixed(1)} / {row.capacity.toFixed(1)}h
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full ${row.overallocation ? "bg-rose-500" : "bg-teal-600"}`}
                style={{
                  width: `${Math.min(100, row.capacity ? (row.allocated / row.capacity) * 100 : 0)}%`,
                }}
              />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
              <span>
                {row.remaining >= 0
                  ? `${row.remaining.toFixed(1)}h remaining`
                  : `${Math.abs(row.remaining).toFixed(1)}h overallocated`}
              </span>
              <span>
                {row.utilization == null
                  ? "Capacity unavailable"
                  : `${row.utilization}% utilization`}
              </span>
              <span>
                {row.unestimatedCount
                  ? `${row.unestimatedCount} task(s) not estimated`
                  : "All tasks estimated"}
              </span>
            </div>
            {row.tasks.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-semibold text-blue-700">
                  Assignments across projects ({row.tasks.length})
                </summary>
                <div className="mt-3 divide-y rounded-lg border">
                  {row.tasks.map((task) => (
                    <div
                      key={task._id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                    >
                      <div>
                        <b>{task.taskId}</b> · {task.title}
                        <p className="text-xs text-slate-500">
                          {task.projectName || "Project"} ·{" "}
                          {task.sprintName || "No sprint"} ·{" "}
                          {task.estimatedHours == null ? (
                            <span className="text-amber-700">
                              Not estimated
                            </span>
                          ) : (
                            `${task.estimatedHours}h`
                          )}
                        </p>
                      </div>
                      <select
                        aria-label={`Reassign ${task.taskId}`}
                        className={control}
                        value=""
                        onChange={(event) =>
                          event.target.value &&
                          reassign(task, event.target.value, row.user._id)
                        }
                      >
                        <option value="">Reassign to…</option>
                        {users
                          .filter(
                            (user) =>
                              user._id !== row.user._id &&
                              String(user.accountStatus || "").toLowerCase() !==
                                "inactive",
                          )
                          .map((user) => (
                            <option key={user._id} value={user._id}>
                              {user.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </article>
        ))}
        {!visible.length && (
          <div className="rounded-xl border bg-white p-10 text-center text-sm text-slate-500">
            <Users className="mx-auto mb-2" />
            No employee capacity records match this department.
          </div>
        )}
      </section>
      <p className="flex items-center gap-2 text-xs text-slate-400">
        <Clock3 size={14} /> Planned hours use estimates for unfinished work in
        active projects. Missing estimates are counted separately and excluded
        from allocated hours.
      </p>
    </div>
  );
}
