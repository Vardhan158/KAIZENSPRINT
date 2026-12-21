import { useState, useEffect, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  Clock,
  CheckSquare,
  Users,
  ShieldAlert,
  BarChart3,
  Flame,
} from "lucide-react";
import toast from "../../utils/toast";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000/api";

const statusStyle = {
  todo: "bg-slate-100 text-slate-700 border-slate-200",
  in_progress: "bg-blue-50 text-blue-700 border-blue-200",
  review: "bg-amber-50 text-amber-700 border-amber-200",
  testing: "bg-purple-50 text-purple-700 border-purple-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

function useSmoothCount(targetValue) {
  const [displayValue, setDisplayValue] = useState(targetValue);
  useEffect(() => {
    let start = displayValue;
    if (start === targetValue) return;
    const duration = 300;
    const startTime = performance.now();
    const updateCount = (currentTime) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const current = Math.round(start + (targetValue - start) * progress);
      setDisplayValue(current);
      if (progress < 1) {
        requestAnimationFrame(updateCount);
      }
    };
    requestAnimationFrame(updateCount);
  }, [targetValue]);
  return displayValue;
}

export default function EmployeeWorkloadDetailView({ token }) {
  const { employeeId } = useParams();

  const [employee, setEmployee] = useState(null);
  const [workload, setWorkload] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadDetails = useCallback(
    async (signal) => {
      setLoading(true);
      try {
        const [empRes, workRes, taskRes] = await Promise.all([
          fetch(`${API_BASE}/v1/employees/${employeeId}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${API_BASE}/v1/employees/${employeeId}/workload`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${API_BASE}/v1/employees/${employeeId}/tasks`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
        ]);

        const empData = await empRes.json();
        const workData = await workRes.json();
        const taskData = await taskRes.json();

        if (empRes.ok) setEmployee(empData);
        if (workRes.ok) setWorkload(workData);
        if (taskRes.ok) setTasks(taskData || []);
      } catch (err) {
        if (err.name !== "AbortError") {
          toast.error("Unable to load employee workload details.");
        }
      } finally {
        setLoading(false);
      }
    },
    [employeeId, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDetails(controller.signal);
    return () => controller.abort();
  }, [loadDetails]);

  if (loading) {
    return (
      <div className="space-y-6 pb-12 font-sans animate-pulse">
        <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <div className="w-10 h-10 rounded-xl bg-slate-200" />
            <div className="w-14 h-14 rounded-2xl bg-slate-200" />
            <div className="space-y-2">
              <div className="w-24 h-4 bg-slate-200 rounded" />
              <div className="w-48 h-6 bg-slate-200 rounded" />
            </div>
          </div>
          <div className="w-24 h-8 bg-slate-200 rounded" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <div className="w-20 h-3 bg-slate-200 rounded" />
              <div className="w-16 h-7 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="w-32 h-5 bg-slate-200 rounded" />
          <div className="space-y-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="p-12 text-center text-[#475569] space-y-4">
        <p className="text-base font-semibold">Employee not found.</p>
        <Link
          to="/admin/workload"
          className="text-[#2563EB] underline text-sm font-semibold"
        >
          Back to Workload Center
        </Link>
      </div>
    );
  }

  const assignedTasks = tasks;
  const completedTasks = assignedTasks.filter((t) => t.status === "done");
  const activeTasks = assignedTasks.filter((t) => t.status !== "done");
  const estimatedHours =
    workload?.assignedHours ??
    activeTasks.reduce((sum, t) => sum + (Number(t.estimatedHours) || 0), 0);
  const totalCapacity =
    workload?.capacityHours ?? employee.workloadCapacity ?? null;
  const availableHours =
    totalCapacity == null ? null : Math.max(0, totalCapacity - estimatedHours);
  const workloadPercentage =
    workload?.workloadPercentage ??
    (totalCapacity > 0
      ? Math.round((estimatedHours / totalCapacity) * 100)
      : null);

  const isOverloaded = workloadPercentage > 100;

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header Banner */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link
            to="/admin/workload"
            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <img
            src={
              employee.avatar ||
              "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150"
            }
            alt={employee.name}
            className="w-14 h-14 rounded-2xl object-cover ring-2 ring-indigo-500/20"
          />
          <div>
            <div className="flex items-center space-x-3">
              <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-md border border-blue-200 uppercase">
                {employee.employeeId || "EMP-2025"}
              </span>
              <span
                className={`text-xs px-2.5 py-1 rounded-full font-semibold uppercase border ${
                  employee.accountStatus === "Inactive"
                    ? "bg-slate-100 text-slate-600 border-slate-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}
              >
                {employee.accountStatus || "Active"}
              </span>
            </div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] mt-1">
              {employee.name}
            </h2>
            {employee.designation && (
              <p className="text-xs text-[#475569]">{employee.designation}</p>
            )}
          </div>
        </div>

        <div className="text-right">
          <span className="text-xs font-medium text-[#475569] block uppercase">
            Workload Utilization
          </span>
          <span
            className={`text-xl font-extrabold ${isOverloaded ? "text-rose-600" : "text-[#2563EB]"}`}
          >
            {workloadPercentage == null
              ? "Not calculated"
              : `${workloadPercentage}%`}
          </span>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 cursor-pointer group">
          <p className="text-xs font-medium text-[#475569] uppercase group-hover:text-[#0F172A] transition-colors">
            Estimated Hours
          </p>
          <p className="mt-2 text-2xl font-extrabold text-[#0F172A]">
            {useSmoothCount(estimatedHours)}h
          </p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 cursor-pointer group">
          <p className="text-xs font-medium text-[#475569] uppercase group-hover:text-[#0F172A] transition-colors">
            Total Capacity
          </p>
          <p className="mt-2 text-2xl font-extrabold text-[#2563EB]">
            {useSmoothCount(totalCapacity)}h
          </p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 cursor-pointer group">
          <p className="text-xs font-medium text-[#475569] uppercase group-hover:text-[#0F172A] transition-colors">
            Available Hours
          </p>
          <p className="mt-2 text-2xl font-extrabold text-emerald-600">
            {useSmoothCount(availableHours)}h
          </p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 cursor-pointer group">
          <p className="text-xs font-medium text-[#475569] uppercase group-hover:text-[#0F172A] transition-colors">
            Workload %
          </p>
          <p
            className={`mt-2 text-2xl font-extrabold ${isOverloaded ? "text-rose-600" : "text-indigo-600"}`}
          >
            {useSmoothCount(workloadPercentage)}%
          </p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:border-blue-300 cursor-pointer group">
          <p className="text-xs font-medium text-[#475569] uppercase group-hover:text-[#0F172A] transition-colors">
            Completed Tasks
          </p>
          <p className="mt-2 text-2xl font-extrabold text-teal-600">
            {useSmoothCount(completedTasks.length)} / {assignedTasks.length}
          </p>
        </article>
      </div>

      {/* Assigned Tasks Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h3 className="font-bold text-[#0F172A] text-sm">
            Assigned Tasks ({assignedTasks.length})
          </h3>
        </div>

        {assignedTasks.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#475569]">
            No tasks currently assigned to this employee.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[750px] text-left">
              <thead className="bg-slate-50/80 text-xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3.5">Task ID</th>
                  <th className="px-6 py-3.5">Title</th>
                  <th className="px-6 py-3.5">Project</th>
                  <th className="px-6 py-3.5">Priority</th>
                  <th className="px-6 py-3.5">Story Points</th>
                  <th className="px-6 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignedTasks.map((t) => (
                  <tr
                    key={t._id}
                    className="group hover:bg-blue-50/60 transition-all duration-200"
                  >
                    <td className="px-6 py-4">
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-[#2563EB] border border-blue-200/60 group-hover:bg-blue-100/60 transition-colors">
                        {t.taskId || "TASK"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm font-bold text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                      {t.title}
                    </td>
                    <td className="px-6 py-4 text-xs font-medium text-slate-600">
                      {t.projectId?.name || "General Project"}
                    </td>
                    <td className="px-6 py-4 text-xs font-bold capitalize text-slate-700">
                      {t.priority}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        {t.storyPoints == null
                          ? "Not set"
                          : `${t.storyPoints} pts`}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold uppercase shadow-2xs ${statusStyle[t.status] || statusStyle.todo}`}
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
  );
}
