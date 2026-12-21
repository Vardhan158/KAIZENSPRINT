import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Calendar,
  Plus,
  CheckCircle2,
  Clock,
  Briefcase,
  Layers,
  ArrowRight,
  Search,
  Filter,
} from "lucide-react";
import CreateSprintModal from "../modals/CreateSprintModal";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";

const statusStyle = {
  planned: "bg-amber-50 text-amber-700 border-amber-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-blue-50 text-blue-700 border-blue-200",
};

const recordId = (val) => String(val?._id || val || "");

export default function SprintManagementView({
  token,
  currentUser,
  fetchAllData,
  users = [],
  projects = [],
  tasks = [],
  sprints = [],
}) {
  const [sprintList, setSprintList] = useState(
    Array.isArray(sprints) ? sprints : [],
  );
  const [projectList, setProjectList] = useState(
    Array.isArray(projects) ? projects : [],
  );
  const [taskList, setTaskList] = useState(Array.isArray(tasks) ? tasks : []);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const navigate = useNavigate();

  const loadData = async () => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [sRes, pRes, tRes] = await Promise.all([
        fetch(`${API_BASE}/sprints`, { headers }),
        fetch(`${API_BASE}/projects`, { headers }),
        fetch(`${API_BASE}/tasks`, { headers }),
      ]);
      const [sData, pData, tData] = await Promise.all([
        sRes.json(),
        pRes.json(),
        tRes.json(),
      ]);
      if (sRes.ok) setSprintList(Array.isArray(sData) ? sData : []);
      if (pRes.ok) setProjectList(Array.isArray(pData) ? pData : []);
      if (tRes.ok) setTaskList(Array.isArray(tData) ? tData : []);
    } catch {
      toast.error("Failed to load sprint management data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadData();
  }, [token]);

  const filteredSprints = sprintList.filter((sprint) => {
    const matchesStatus =
      statusFilter === "all" ||
      String(sprint.status || "").toLowerCase() === statusFilter;
    const matchesSearch =
      !searchQuery.trim() ||
      String(sprint.name || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()) ||
      String(sprint.sprintId || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()) ||
      String(sprint.goal || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6 font-sans">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0f172a] via-[#172554] to-[#1d4ed8] p-6 text-white shadow-xl shadow-blue-950/10 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-200">
            <Calendar className="h-4 w-4" /> Primary Parent Module
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight">
            Sprint Management
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-blue-100">
            Manage top-level enterprise sprints, monitor associated projects,
            track task deliverables, and oversee team capacity.
          </p>
        </div>
        {String(currentUser?.role || "").toLowerCase() === "admin" && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-sm font-bold text-[#172554] shadow-lg hover:bg-blue-50 transition cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4 text-[#2563EB]" />
            <span>Plan New Sprint</span>
          </button>
        )}
      </div>

      {/* Filters & Search Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by sprint name, ID or goal..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-50"
          />
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {["all", "planned", "active", "completed"].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-xl px-4 py-2 text-xs font-bold capitalize transition cursor-pointer ${
                statusFilter === status
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Sprints List */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">
          Loading sprints…
        </div>
      ) : filteredSprints.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <p className="text-sm font-semibold text-slate-700">
            No sprints found matching your filter.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Plan a new sprint or adjust search parameters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSprints.map((sprint) => {
            const sprintIdStr = recordId(sprint._id);
            const isCompleted =
              String(sprint.status || "").toLowerCase() === "completed";
            const closure = sprint.closureSnapshot;

            // Find projects associated with this sprint via sprintIds
            const associatedProjects = projectList.filter((p) =>
              (p.sprintIds || []).map(recordId).includes(sprintIdStr),
            );

            let totalTasksCount = 0;
            let completedTasksCount = 0;
            let progressPercent = 0;

            if (isCompleted && closure) {
              totalTasksCount =
                Number(closure.committedTaskCount) ||
                (closure.committedTasks || []).length;
              completedTasksCount =
                Number(closure.completedTaskCount) ||
                (closure.completedTasks || []).length;
              progressPercent =
                Number(closure.completionPercentage) ||
                (totalTasksCount
                  ? Math.round((completedTasksCount / totalTasksCount) * 100)
                  : 0);
            } else {
              const sprintTasks = taskList.filter(
                (t) => recordId(t.sprintId) === sprintIdStr,
              );
              totalTasksCount = sprintTasks.length;
              const completedTasks = sprintTasks.filter((t) =>
                ["done", "completed"].includes(
                  String(t.status || "").toLowerCase(),
                ),
              );
              completedTasksCount = completedTasks.length;
              progressPercent = totalTasksCount
                ? Math.round((completedTasksCount / totalTasksCount) * 100)
                : 0;
            }

            return (
              <div
                key={sprintIdStr}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-md transition flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="font-mono text-xs font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-md">
                        {sprint.sprintId || "SPRINT"}
                      </span>
                      <h3 className="mt-2 text-lg font-bold text-slate-900">
                        {sprint.name}
                      </h3>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-1 text-[11px] font-bold capitalize ${statusStyle[String(sprint.status || "").toLowerCase()] || "bg-slate-100 text-slate-700 border-slate-200"}`}
                    >
                      {sprint.status || "planned"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2 font-normal">
                    {sprint.goal || "No sprint goal specified."}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Projects
                    </span>
                    <span className="mt-0.5 font-extrabold text-slate-800">
                      {associatedProjects.length}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Tasks
                    </span>
                    <span className="mt-0.5 font-extrabold text-slate-800">
                      {completedTasksCount}/{totalTasksCount}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Progress
                    </span>
                    <span className="mt-0.5 font-extrabold text-blue-600">
                      {progressPercent}%
                    </span>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                    <span>
                      {isCompleted
                        ? "Final Snapshot Completion"
                        : "Current Completion"}
                    </span>
                    <span>{progressPercent}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full bg-blue-600 transition-all duration-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" />
                    {sprint.startDate || "TBD"} → {sprint.endDate || "TBD"}
                  </span>
                  <Link
                    to={`/admin/sprints/${sprintIdStr}`}
                    className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-800"
                  >
                    <span>View Details</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreateModal && (
        <CreateSprintModal
          token={token}
          users={users}
          projects={projectList}
          sprints={sprintList}
          tasks={taskList}
          onClose={() => setShowCreateModal(false)}
          onCreated={loadData}
        />
      )}
    </div>
  );
}
