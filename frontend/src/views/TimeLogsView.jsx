import { useEffect, useMemo, useState } from "react";
import { Download, Clock3, Pencil, RefreshCw } from "lucide-react";
import { API_BASE } from "../config/api";

const input =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700";
const dateKey = (value) =>
  value ? new Date(value).toISOString().slice(0, 10) : "";

export default function TimeLogsView({
  token,
  users = [],
  projects = [],
  sprints = [],
}) {
  const [logs, setLogs] = useState([]);
  const [filters, setFilters] = useState({
    employeeId: "",
    projectId: "",
    sprintId: "",
    from: "",
    to: "",
    period: "all",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams(
        Object.fromEntries(
          Object.entries(filters).filter(
            ([key, value]) => key !== "period" && value,
          ),
        ),
      );
      const response = await fetch(`${API_BASE}/v1/work-logs?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not load time logs.");
      setLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load();
  }, [
    token,
    filters.employeeId,
    filters.projectId,
    filters.sprintId,
    filters.from,
    filters.to,
  ]);
  const visible = useMemo(() => {
    if (filters.period === "all") return logs;
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    if (filters.period === "day") {
      const key = dateKey(start);
      return logs.filter(
        (log) => dateKey(log.workDate || log.createdAt) === key,
      );
    }
    start.setDate(start.getDate() - 6);
    return logs.filter(
      (log) => new Date(log.workDate || log.createdAt) >= start,
    );
  }, [logs, filters.period]);
  const actual = visible.reduce(
    (sum, row) => sum + (Number(row.hours) || 0),
    0,
  );
  const estimated = visible.reduce(
    (sum, row) => sum + (Number(row.estimatedHours) || 0),
    0,
  );
  const exportCsv = () => {
    const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const lines = [
      [
        "Date",
        "Employee",
        "Type",
        "Project",
        "Sprint",
        "Work item ID",
        "Work item",
        "Estimated hours",
        "Actual hours",
        "Description",
      ],
      ...visible.map((row) => [
        dateKey(row.workDate || row.createdAt),
        row.author?.name,
        row.itemType || "Task",
        row.project?.name,
        row.sprint?.name,
        row.taskId,
        row.taskTitle,
        row.estimatedHours ?? "Not set",
        row.hours,
        row.note,
      ]),
    ].map((line) => line.map(quote).join(","));
    const url = URL.createObjectURL(
      new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "kaizensprint-time-logs.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  const correct = async (row) => {
    const value = window.prompt(
      `Correct actual hours for ${row.taskId}:`,
      String(row.hours),
    );
    if (value === null) return;
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24)
      return window.alert("Enter a duration between 0 and 24 hours.");
    const description = window.prompt(
      "Correct work description:",
      row.note || "",
    );
    if (description === null) return;
    const response = await fetch(`${API_BASE}/v1/work-logs/${row._id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ hours, description }),
    });
    const data = await response.json();
    if (!response.ok) return window.alert(data.error || "Correction failed.");
    await load();
  };
  return (
    <div className="space-y-6 p-1">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Time Logs</h1>
          <p className="mt-1 text-sm text-slate-500">
            Actual effort recorded against employee work items.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className={`${input} flex items-center gap-2`}>
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={exportCsv}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"
          >
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </header>
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Estimated effort</p>
          <p className="mt-2 text-2xl font-bold">{estimated.toFixed(1)}h</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Actual logged</p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {actual.toFixed(1)}h
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-600"
              style={{
                width: `${Math.min(100, estimated ? (actual / estimated) * 100 : actual ? 100 : 0)}%`,
              }}
            />
          </div>
        </div>
      </section>
      <section className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <select
          className={input}
          value={filters.employeeId}
          onChange={(e) =>
            setFilters({ ...filters, employeeId: e.target.value })
          }
        >
          <option value="">All employees</option>
          {users.map((user) => (
            <option key={user._id} value={user._id}>
              {user.name}
            </option>
          ))}
        </select>
        <select
          className={input}
          value={filters.projectId}
          onChange={(e) =>
            setFilters({ ...filters, projectId: e.target.value, sprintId: "" })
          }
        >
          <option value="">All projects</option>
          {projects.map((project) => (
            <option key={project._id} value={project._id}>
              {project.name}
            </option>
          ))}
        </select>
        <select
          className={input}
          value={filters.sprintId}
          onChange={(e) => setFilters({ ...filters, sprintId: e.target.value })}
        >
          <option value="">All sprints</option>
          {sprints
            .filter(
              (sprint) =>
                !filters.projectId ||
                String(sprint.projectId?._id || sprint.projectId) ===
                  filters.projectId,
            )
            .map((sprint) => (
              <option key={sprint._id} value={sprint._id}>
                {sprint.name}
              </option>
            ))}
        </select>
        <input
          aria-label="From date"
          className={input}
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
        />
        <input
          aria-label="To date"
          className={input}
          type="date"
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
        />
        <select
          aria-label="Timesheet period"
          className={input}
          value={filters.period}
          onChange={(e) => setFilters({ ...filters, period: e.target.value })}
        >
          <option value="all">All matching dates</option>
          <option value="day">Today</option>
          <option value="week">Last 7 days</option>
        </select>
      </section>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4 font-semibold">
          <Clock3 size={17} />
          Entries{" "}
          <span className="text-sm font-normal text-slate-500">
            ({visible.length})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                {[
                  "Date",
                  "Employee",
                  "Work item",
                  "Project / Sprint",
                  "Estimated",
                  "Actual",
                  "Description",
                  "Audit",
                ].map((label) => (
                  <th key={label} className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((row) => (
                <tr key={row._id}>
                  <td className="px-4 py-3">
                    {new Date(
                      row.workDate || row.createdAt,
                    ).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">{row.author?.name || "Unknown"}</td>
                  <td className="px-4 py-3">
                    <b>{row.taskId}</b>
                    <div className="text-xs text-slate-500">
                      {row.itemType || "Task"} · {row.taskTitle}
                    </div>
                    {row.overlap && (
                      <span className="text-xs font-semibold text-rose-700">
                        Time overlap
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.project?.name || "—"}
                    <div className="text-xs text-slate-500">
                      {row.sprint?.name || "No sprint"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {row.estimatedHours == null
                      ? "Not set"
                      : `${row.estimatedHours}h`}
                  </td>
                  <td className="px-4 py-3 font-semibold">{row.hours}h</td>
                  <td className="max-w-[220px] px-4 py-3 text-slate-600">
                    {row.note || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {row.auditHistory?.length
                        ? `${row.auditHistory.length} correction(s)`
                        : "—"}
                      <button
                        title="Correct entry"
                        onClick={() => correct(row)}
                        className="rounded p-1 text-blue-700 hover:bg-blue-50"
                      >
                        <Pencil size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td
                    colSpan="8"
                    className="px-4 py-12 text-center text-slate-500"
                  >
                    {busy
                      ? "Loading time logs…"
                      : "No time logs match these filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="px-5 pb-4 text-xs text-slate-400">
          Overlaps are flagged when entries include start and end timestamps.
          Older duration-only entries cannot be checked for interval overlap.
        </p>
      </section>
    </div>
  );
}
