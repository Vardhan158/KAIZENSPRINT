import { useState, useEffect, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  Mail,
  Phone,
  Calendar,
  Pencil,
  Briefcase,
  CheckSquare,
  CheckCircle2,
  Clock,
  BarChart3,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import EditUserModal from "../../modals/EditUserModal";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";

const formatDate = (dateStr) => {
  if (!dateStr) return "Not available";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const statusStyle = {
  todo: "bg-slate-100 text-slate-700 border-slate-200",
  in_progress: "bg-blue-50 text-blue-700 border-blue-200",
  review: "bg-amber-50 text-amber-700 border-amber-200",
  testing: "bg-purple-50 text-purple-700 border-purple-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export default function EmployeeDetailView({ token, currentUser }) {
  const { id } = useParams();

  const [employee, setEmployee] = useState(null);
  const [workload, setWorkload] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [workLogs, setWorkLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const loadEmployeeDetails = useCallback(
    async (signal) => {
      setLoading(true);
      setError("");
      try {
        let empData = null;
        const empRes = await fetch(`${API_BASE}/v1/employees/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        });
        if (empRes.ok) {
          empData = await empRes.json();
        } else {
          // Fallback: check directory or list to resolve employee by _id or employeeId
          const dirRes = await fetch(`${API_BASE}/v1/employees/directory`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          });
          if (dirRes.ok) {
            const dirPayload = await dirRes.json();
            const found = (dirPayload.employees || []).find(
              (e) =>
                String(e._id) === String(id) ||
                String(e.employeeId) === String(id),
            );
            if (found) empData = found;
          }
          if (!empData) {
            const listRes = await fetch(`${API_BASE}/v1/employees`, {
              headers: { Authorization: `Bearer ${token}` },
              signal,
            });
            if (listRes.ok) {
              const listData = await listRes.json();
              const found = (listData || []).find(
                (e) =>
                  String(e._id) === String(id) ||
                  String(e.employeeId) === String(id),
              );
              if (found) empData = found;
            }
          }
        }

        if (!empData) {
          throw new Error("Employee not found in the directory.");
        }

        setEmployee(empData);
        const targetId = empData._id || id;

        const [workRes, taskRes, projRes, logsRes] = await Promise.all([
          fetch(`${API_BASE}/v1/employees/${targetId}/workload`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${API_BASE}/v1/employees/${targetId}/tasks`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${API_BASE}/v1/employees/${targetId}/projects`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${API_BASE}/v1/employees/${targetId}/work-logs`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
        ]);

        if (workRes.ok) setWorkload(await workRes.json());
        if (taskRes.ok) setTasks((await taskRes.json()) || []);
        if (projRes.ok) setProjects((await projRes.json()) || []);
        if (logsRes.ok) setWorkLogs((await logsRes.json()) || []);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message || "Unable to retrieve employee details.");
        }
      } finally {
        setLoading(false);
      }
    },
    [id, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadEmployeeDetails(controller.signal);
    return () => controller.abort();
  }, [loadEmployeeDetails]);

  if (loading || (!employee && !error)) {
    return <EmployeeDetailSkeleton />;
  }

  if (error && !employee) {
    return (
      <div className="p-16 text-center bg-white rounded-2xl border border-slate-200 shadow-sm space-y-4 font-sans">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
          <AlertCircle className="h-6 w-6" />
        </span>
        <h3 className="text-lg font-bold text-[#0F172A]">
          Employee not found or failed to load
        </h3>
        <p className="text-sm text-[#475569]">
          {error ||
            "The requested employee record could not be retrieved from the backend."}
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => loadEmployeeDetails()}
            className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Try again
          </button>
          <Link
            to="/admin/employees"
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
          >
            Back to Directory
          </Link>
        </div>
      </div>
    );
  }

  const assignedTasks = tasks;
  const completedTasks = assignedTasks.filter((t) => t.status === "done");
  const inProgressTasks = assignedTasks.filter(
    (t) => t.status === "in_progress",
  );
  const reviewTasks = assignedTasks.filter((t) => t.status === "review");

  const projectsMap = new Map();
  projects.forEach((p) => projectsMap.set(p._id, p));
  assignedTasks.forEach((t) => {
    if (t.projectId && typeof t.projectId === "object" && t.projectId._id) {
      projectsMap.set(t.projectId._id, t.projectId);
    }
  });
  const assignedProjects = Array.from(projectsMap.values());

  const employeeStatus =
    employee.accountStatus === "Inactive" ? "Inactive" : "Active";
  const roleLabel =
    String(employee.role || "employee").toLowerCase() === "admin"
      ? "Admin"
      : "Employee";
  const joiningDateFormatted = formatDate(
    employee.joiningDate || employee.createdAt,
  );

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header Banner */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link
            to="/admin/employees"
            title="Back to Directory"
            aria-label="Back to Directory"
            className="p-2.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          {employee.avatar ? (
            <img
              src={employee.avatar}
              alt={employee.name}
              onError={(e) => {
                e.target.onerror = null;
                e.target.src =
                  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";
              }}
              className="w-16 h-16 rounded-2xl object-cover ring-2 ring-indigo-500/20 shadow-xs"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-100 text-base font-extrabold text-indigo-700 ring-2 ring-indigo-500/20 shadow-xs">
              {initials(employee.name)}
            </span>
          )}
          <div>
            <div className="flex items-center space-x-3">
              <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-lg border border-blue-200 uppercase">
                {employee.employeeId || "EMP-2025"}
              </span>
              <span
                className={`text-xs px-3 py-1 rounded-full font-bold uppercase border ${
                  employeeStatus === "Inactive"
                    ? "bg-slate-100 text-slate-600 border-slate-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}
              >
                {employeeStatus}
              </span>
            </div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] mt-1">
              {employee.name}
            </h2>
            <div className="flex items-center gap-2 mt-1">
              {employee.designation && (
                <span className="text-xs font-semibold text-indigo-600">
                  {employee.designation}
                </span>
              )}
              {employee.designation && (
                <span className="text-slate-300">•</span>
              )}
              <span className="text-xs font-medium text-[#475569]">
                {roleLabel}
              </span>
            </div>
            {employee.department && (
              <p className="mt-1 text-xs text-slate-500">
                {employee.department}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-[0.98] cursor-pointer"
          >
            <Pencil className="w-4 h-4" /> Edit Employee
          </button>
        </div>
      </div>

      {/* KPI Stats Bar with Consistent Icons & Subtle Hover Effects */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#475569] uppercase">
              Assigned Tasks
            </p>
            <p className="mt-2 text-2xl font-extrabold text-[#0F172A]">
              {assignedTasks.length}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-100 shadow-xs">
            <CheckSquare className="w-5 h-5" />
          </div>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#475569] uppercase">
              Completed Tasks
            </p>
            <p className="mt-2 text-2xl font-extrabold text-emerald-600">
              {completedTasks.length}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 shadow-xs">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#475569] uppercase">
              In Progress / Review
            </p>
            <p className="mt-2 text-2xl font-extrabold text-[#2563EB]">
              {inProgressTasks.length + reviewTasks.length}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shadow-xs">
            <Clock className="w-5 h-5" />
          </div>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#475569] uppercase">
              Workload Utilization
            </p>
            <p className="mt-2 text-2xl font-extrabold text-indigo-600">
              {workload?.workloadPercentage !== null &&
              workload?.workloadPercentage !== undefined
                ? `${workload.workloadPercentage}%`
                : "Not Calculated"}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 text-purple-600 border border-purple-100 shadow-xs">
            <BarChart3 className="w-5 h-5" />
          </div>
        </article>
      </div>

      {/* Main Grid: Personal Info & Assigned Projects */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Personal Info Card */}
        <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-5">
          <h3 className="font-bold text-[#0F172A] text-sm flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2563EB]" /> Personal &amp;
            Account Info
          </h3>
          <div className="space-y-4 text-xs text-[#475569]">
            <div className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <Mail className="w-4 h-4 text-[#2563EB] shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] uppercase font-bold text-slate-400">
                  Email Address
                </span>
                <span className="font-semibold text-[#0F172A] truncate block">
                  {employee.email}
                </span>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                Reporting Manager
              </span>
              <span className="font-semibold text-[#0F172A]">
                {employee.reportingManager?.name || "Not assigned"}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                Skills
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(employee.skills || []).length ? (
                  employee.skills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-700"
                    >
                      {skill}
                    </span>
                  ))
                ) : (
                  <span className="font-semibold text-[#0F172A]">
                    No skills listed
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <Phone className="w-4 h-4 text-purple-600 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] uppercase font-bold text-slate-400">
                  Mobile Number
                </span>
                <span className="font-semibold text-[#0F172A]">
                  {employee.mobileNumber || "Not provided"}
                </span>
              </div>
            </div>
            <div className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] uppercase font-bold text-slate-400">
                  Joining Date
                </span>
                <span className="font-semibold text-[#0F172A]">
                  {joiningDateFormatted}
                </span>
              </div>
            </div>
            <div className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
              <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] uppercase font-bold text-slate-400">
                  Working Hours / Capacity
                </span>
                <span className="font-semibold text-[#0F172A]">
                  {workload?.workingHoursPerDay && workload?.capacityHours
                    ? `${workload.workingHoursPerDay} hrs/day (${workload.capacityHours} hrs/week)`
                    : "Not Calculated"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Assigned Projects & Tasks */}
        <div className="md:col-span-2 rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <h3 className="font-bold text-[#0F172A] text-sm flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#2563EB]" /> Assigned Projects
              ({assignedProjects.length})
            </h3>
          </div>

          {assignedProjects.length === 0 ? (
            <p className="text-xs text-[#475569] py-4">
              No specific projects currently associated with this employee.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {assignedProjects.map((proj) => (
                <div
                  key={proj._id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 hover:border-blue-300 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                      {proj.key || "PRJ"}
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {proj.status || "Active"}
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-[#0F172A]">
                    {proj.name}
                  </h4>
                  <p className="text-xs text-[#475569] line-clamp-2">
                    {proj.description || "No description provided."}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200">
            <h3 className="font-bold text-[#0F172A] text-sm mb-4 flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-[#2563EB]" /> Assigned Tasks
              ({assignedTasks.length})
            </h3>
            {assignedTasks.length === 0 ? (
              <p className="text-xs text-[#475569] py-4">
                No tasks currently assigned to this employee.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] text-left text-xs">
                  <thead className="bg-slate-50 font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Task ID</th>
                      <th className="px-4 py-3">Task Title</th>
                      <th className="px-4 py-3">Priority</th>
                      <th className="px-4 py-3">Story Points</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {assignedTasks.map((t) => (
                      <tr
                        key={t._id}
                        className="hover:bg-blue-50/50 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono font-bold text-[#2563EB]">
                          {t.taskId || "TASK"}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">
                          {t.title}
                        </td>
                        <td className="px-4 py-3 font-semibold capitalize text-slate-700">
                          {t.priority}
                        </td>
                        <td className="px-4 py-3 font-bold text-indigo-600">
                          {t.storyPoints == null
                            ? "Not set"
                            : `${t.storyPoints} pts`}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase ${statusStyle[t.status] || statusStyle.todo}`}
                          >
                            {String(t.status || "todo").replace("_", " ")}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-[#0F172A]">
          <Clock className="h-4 w-4 text-emerald-600" /> Time Logs (
          {workLogs.length})
        </h3>
        {workLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No time logs recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Task</th>
                  <th className="p-3">Project</th>
                  <th className="p-3">Hours</th>
                  <th className="p-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {workLogs.map((log) => (
                  <tr key={log._id}>
                    <td className="p-3">{formatDate(log.createdAt)}</td>
                    <td className="p-3">
                      {log.taskId} · {log.taskTitle}
                    </td>
                    <td className="p-3">{log.project?.name || "—"}</td>
                    <td className="p-3 font-semibold">{log.hours}</td>
                    <td className="p-3">{log.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <EditUserModal
          currentUser={currentUser}
          token={token}
          employee={employee}
          onClose={() => setEditing(false)}
          onUpdated={() => loadEmployeeDetails()}
        />
      )}
    </div>
  );
}

function EmployeeDetailSkeleton() {
  return (
    <div className="space-y-6 pb-12 font-sans animate-pulse">
      {/* Header Banner Skeleton */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <div className="w-10 h-10 rounded-xl bg-slate-200" />
          <div className="w-16 h-16 rounded-2xl bg-slate-200" />
          <div className="space-y-2">
            <div className="w-24 h-4 bg-slate-200 rounded" />
            <div className="w-48 h-6 bg-slate-200 rounded" />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-28 h-10 bg-slate-200 rounded-xl" />
        </div>
      </div>

      {/* KPI Stats Bar Skeleton */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <div className="w-24 h-3 bg-slate-200 rounded" />
            <div className="w-16 h-7 bg-slate-200 rounded" />
          </div>
        ))}
      </div>

      {/* Main Grid: Personal Info & Assigned Projects Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="w-36 h-5 bg-slate-200 rounded" />
          <div className="space-y-3">
            <div className="h-12 bg-slate-100 rounded-xl w-full" />
            <div className="h-12 bg-slate-100 rounded-xl w-full" />
            <div className="h-12 bg-slate-100 rounded-xl w-full" />
            <div className="h-12 bg-slate-100 rounded-xl w-full" />
          </div>
        </div>
        <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="w-36 h-5 bg-slate-200 rounded" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-24 bg-slate-100 rounded-xl w-full" />
            <div className="h-24 bg-slate-100 rounded-xl w-full" />
          </div>
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="w-32 h-5 bg-slate-200 rounded" />
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl w-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
