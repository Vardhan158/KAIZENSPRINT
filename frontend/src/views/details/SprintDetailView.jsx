import { useState, useEffect, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Play,
  CheckCircle2,
  Pencil,
  CalendarDays,
  UsersRound,
  ListTodo,
  AlertTriangle,
  X,
  Briefcase,
  Plus,
  FolderPlus,
} from "lucide-react";
import EditSprintModal from "../../modals/EditSprintModal";
import CompleteSprintModal from "../../modals/CompleteSprintModal";
import CreateProjectModal from "../../modals/CreateProjectModal";
import toast from "../../utils/toast";
import { formatDate } from "../../utils/dateFormatter";
import { API_BASE } from "../../config/api";

const statusStyle = {
  planning: "bg-amber-50 text-amber-700 border-amber-200",
  planned: "bg-amber-50 text-amber-700 border-amber-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-blue-50 text-blue-700 border-blue-200",
};

const sprintDurationDays = (startValue, endValue) => {
  const toDate = (value) => {
    const raw = String(value || "").trim();
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const parts = iso
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : dmy
        ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
        : null;
    if (!parts) return null;
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.getUTCFullYear() === parts[0] &&
      date.getUTCMonth() === parts[1] - 1 &&
      date.getUTCDate() === parts[2]
      ? date
      : null;
  };
  const start = toDate(startValue);
  const end = toDate(endValue);
  if (!start || !end || end < start) return null;
  return Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
};

const sprintWorkingDays = (startValue, endValue) => {
  const calendarDays = sprintDurationDays(startValue, endValue);
  if (calendarDays === null) return null;
  const startMatch = String(startValue || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dmyMatch = String(startValue || "").match(
    /^(\d{2})\/(\d{2})\/(\d{4})$/,
  );
  const parts = startMatch
    ? startMatch.slice(1).map(Number)
    : dmyMatch
      ? [Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1])]
      : null;
  if (!parts) return null;
  const start = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  let count = 0;
  for (let offset = 0; offset < calendarDays; offset += 1) {
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + offset);
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) count += 1;
  }
  return count;
};

const formatHours = (value) =>
  Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const recordId = (val) => String(val?._id || val || "");

export default function SprintDetailView({
  token,
  currentUser,
  fetchAllData,
  onSprintUpdated,
  users = [],
  tasks: taskRecords = [],
  bugs = [],
  taskDataLoaded = false,
}) {
  const { sprintId, projectId: routeProjectId } = useParams();

  const [sprint, setSprint] = useState(null);
  const [availableSprints, setAvailableSprints] = useState([]);
  const [boardTasks, setBoardTasks] = useState([]);
  const [allProjects, setAllProjects] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [showStartConfirmation, setShowStartConfirmation] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [showAddProjectModal, setShowAddProjectModal] = useState(false);
  const [selectedProjectIdToAdd, setSelectedProjectIdToAdd] = useState("");
  const navigate = useNavigate();

  const loadSprintDetails = useCallback(
    async (signal) => {
      setLoading(true);
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [sRes, pRes] = await Promise.all([
          fetch(`${API_BASE}/sprints`, { headers, signal }),
          fetch(`${API_BASE}/projects`, { headers, signal }),
        ]);
        const [allSprints, projectsData] = await Promise.all([
          sRes.json(),
          pRes.json(),
        ]);
        if (!sRes.ok) throw new Error("Failed to load sprints");

        setAvailableSprints(Array.isArray(allSprints) ? allSprints : []);
        setAllProjects(Array.isArray(projectsData) ? projectsData : []);

        const found = allSprints.find(
          (s) =>
            recordId(s._id) === sprintId || String(s.sprintId) === sprintId,
        );
        setSprint(found || null);
        setMetrics(null);

        if (found) {
          const [tRes, mRes] = await Promise.all([
            fetch(`${API_BASE}/sprints/${found._id}/board`, {
              headers,
              signal,
            }),
            fetch(`${API_BASE}/sprints/${found._id}/metrics`, {
              headers,
              signal,
            }),
          ]);
          const [sTasks, sprintMetrics] = await Promise.all([
            tRes.json(),
            mRes.json(),
          ]);
          if (!tRes.ok)
            throw new Error(sTasks.error || "Failed to load sprint tasks.");
          if (!mRes.ok)
            throw new Error(
              sprintMetrics.error || "Failed to load sprint metrics.",
            );
          setBoardTasks(Array.isArray(sTasks) ? sTasks : []);
          setMetrics(sprintMetrics);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          toast.error("Unable to load sprint details.");
        }
      } finally {
        setLoading(false);
      }
    },
    [sprintId, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadSprintDetails(controller.signal);
    return () => controller.abort();
  }, [loadSprintDetails]);

  useEffect(() => {
    if (!taskDataLoaded || !sprint?._id) return undefined;
    const controller = new AbortController();
    fetch(`${API_BASE}/sprints/${sprint._id}/metrics`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (response.ok) setMetrics(data);
      })
      .catch((error) => {
        if (error.name !== "AbortError")
          toast.error("Unable to refresh sprint capacity metrics.");
      });
    return () => controller.abort();
  }, [taskRecords, taskDataLoaded, sprint?._id, token]);

  const handleUpdateStatus = async (newStatus, carryoverSprintId, review) => {
    if (!sprint) return;
    if (currentUser?.role !== "admin") {
      toast.warning("Only Admin can start or complete a sprint.");
      return;
    }

    setActionLoading(true);
    try {
      const res = await fetch(`${API_BASE}/sprints/${sprint._id}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: newStatus,
          ...(newStatus === "completed" && carryoverSprintId !== undefined
            ? { carryoverSprintId }
            : {}),
          ...(newStatus === "completed" ? { review: review || {} } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to update sprint status.");

      if (newStatus === "active") {
        setSprint(data);
        setShowStartConfirmation(false);
        onSprintUpdated?.(data);
        toast.success(`Sprint "${data.name}" started successfully.`);
      } else {
        toast.success(`Sprint status updated to ${newStatus}!`);
        setShowCompleteModal(false);
        await loadSprintDetails();
        if (fetchAllData) fetchAllData();
      }
    } catch (err) {
      toast.error(err.message || "Failed to update sprint status.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddExistingProject = async (e) => {
    e.preventDefault();
    if (!selectedProjectIdToAdd || !sprint) return;
    setActionLoading(true);
    try {
      const targetProj = allProjects.find(
        (p) => recordId(p._id) === selectedProjectIdToAdd,
      );
      if (!targetProj) throw new Error("Project not found");

      const existingSprintIds = (targetProj.sprintIds || []).map(recordId);
      if (existingSprintIds.includes(recordId(sprint._id))) {
        toast.warning("Project is already associated with this sprint.");
        setShowAddProjectModal(false);
        return;
      }

      const nextSprintIds = [...existingSprintIds, recordId(sprint._id)];
      const res = await fetch(`${API_BASE}/projects/${targetProj._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sprintIds: nextSprintIds }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to associate project.");

      toast.success("Project added to sprint successfully!");
      setShowAddProjectModal(false);
      setSelectedProjectIdToAdd("");
      await loadSprintDetails();
      if (fetchAllData) fetchAllData();
    } catch (err) {
      toast.error(err.message || "Failed to add project to sprint.");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-sm text-[#475569]">
        Loading sprint details…
      </div>
    );
  }

  if (!sprint) {
    return (
      <div className="p-12 text-center text-[#475569] space-y-4">
        <p className="text-base font-semibold">Sprint not found.</p>
        <Link
          to="/admin/sprints"
          className="text-[#2563EB] underline text-sm font-semibold"
        >
          Back to Sprint Management
        </Link>
      </div>
    );
  }

  const completedSprint =
    String(sprint.status || "").toLowerCase() === "completed";
  const closureSnapshot = sprint.closureSnapshot || null;
  const historicalTaskDataRecovered =
    completedSprint && !closureSnapshot && boardTasks.length > 0;
  const historicalSnapshotUnavailable =
    completedSprint && !closureSnapshot && boardTasks.length === 0;
  const liveSprintTasks = taskRecords.filter(
    (task) =>
      String(task.sprintId?._id || task.sprintId || "") === String(sprint._id),
  );
  const assignedTasks = completedSprint
    ? closureSnapshot
      ? (closureSnapshot.committedTasks || []).map((task) => ({
          ...task,
          _id: task.taskMongoId || task._id,
        }))
      : boardTasks
    : taskDataLoaded
      ? liveSprintTasks
      : boardTasks;
  const carriedOverTaskIds = new Set(
    (closureSnapshot?.carriedOverTasks || []).map((task) =>
      String(task.taskMongoId || task._id || ""),
    ),
  );

  const associatedProjects = allProjects.filter((p) =>
    (p.sprintIds || []).map(recordId).includes(recordId(sprint._id)),
  );
  const unassociatedProjects = allProjects.filter(
    (p) => !(p.sprintIds || []).map(recordId).includes(recordId(sprint._id)),
  );

  const canStartSprint =
    associatedProjects.length > 0 && assignedTasks.length > 0;

  const plannedDestinationSprints = availableSprints.filter(
    (item) =>
      String(item._id) !== String(sprint._id) &&
      ["planned", "planning"].includes(String(item.status || "").toLowerCase()),
  );
  const unresolvedBugs = bugs.filter((bug) => {
    const linkedTaskIds = [bug.taskId, bug.storyId, bug.epicId].map(recordId);
    const belongsToSprint =
      recordId(bug.sprintId) === recordId(sprint._id) ||
      assignedTasks.some((task) => linkedTaskIds.includes(recordId(task._id)));
    return (
      belongsToSprint &&
      !["verified", "closed", "rejected", "duplicate"].includes(
        String(bug.workflowStatus || "open").toLowerCase(),
      )
    );
  });
  const completedTasks =
    completedSprint && closureSnapshot
      ? closureSnapshot.completedTasks || []
      : assignedTasks.filter((t) =>
          ["done", "completed"].includes(String(t.status || "").toLowerCase()),
        );
  const capacityAvailable =
    metrics?.capacityHours !== null && metrics?.capacityHours !== undefined;
  const allocatedHours = Number(metrics?.allocatedHours) || 0;
  const remainingCapacity = capacityAvailable
    ? Number(metrics.capacityHours) - allocatedHours
    : null;

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header Banner */}
      <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link
            to="/admin/sprints"
            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center space-x-3">
              <span className="font-mono text-xs font-bold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-md border border-blue-200 uppercase">
                {sprint.sprintId || "SPRINT-1"}
              </span>
              <span
                className={`text-xs px-2.5 py-1 rounded-full font-semibold uppercase border ${statusStyle[sprint.status] || statusStyle.planning}`}
              >
                {sprint.status || "planning"}
              </span>
            </div>
            <h2 className="text-2xl font-extrabold text-[#0F172A] mt-1">
              {sprint.name}
            </h2>
          </div>
        </div>

        {/* Action Buttons (Hidden when COMPLETED) */}
        {currentUser?.role === "admin" && !completedSprint && (
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCreateProjectModal(true)}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-3.5 py-2 rounded-xl text-xs font-semibold border border-indigo-200 shadow-xs flex items-center space-x-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Project</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddProjectModal(true)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 shadow-xs flex items-center space-x-1.5 transition cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-blue-600" />
              <span>Add Existing Project</span>
            </button>
            {(sprint.status === "planning" || sprint.status === "planned") && (
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 shadow-xs flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-indigo-600" />
                <span>Edit Sprint</span>
              </button>
            )}
            {sprint.status !== "active" && (
              <div className="relative group">
                <button
                  type="button"
                  disabled={actionLoading || !canStartSprint}
                  onClick={() => setShowStartConfirmation(true)}
                  className="bg-[#2563EB] hover:bg-indigo-700 text-white px-3.5 py-2 rounded-xl text-xs font-semibold shadow-xs flex items-center space-x-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Start Sprint</span>
                </button>
                {!canStartSprint && (
                  <div className="absolute right-0 top-full mt-2 hidden group-hover:block z-20 w-72 p-2.5 rounded-xl bg-slate-900 text-white text-[11px] shadow-xl">
                    Sprint cannot be started until at least one project is
                    associated and at least one task is assigned.
                  </div>
                )}
              </div>
            )}
            {sprint.status === "active" && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setShowCompleteModal(true)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl text-xs font-semibold shadow-xs flex items-center space-x-1.5 transition cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Complete Sprint</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left Column: Goal, Associated Projects & Assigned Tasks */}
        <div className="md:col-span-2 space-y-6">
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <h3 className="font-bold text-[#0F172A] text-sm uppercase tracking-wider">
              Sprint Goal
            </h3>
            <p className="text-xs text-[#475569] leading-relaxed">
              {sprint.goal ||
                sprint.description ||
                "No specific sprint goal defined."}
            </p>
          </div>

          {/* Associated Projects Section */}
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#0F172A] text-sm">
                Associated Projects ({associatedProjects.length})
              </h3>
              {currentUser?.role === "admin" && !completedSprint && (
                <button
                  type="button"
                  onClick={() => setShowAddProjectModal(true)}
                  className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  + Add Project
                </button>
              )}
            </div>
            {associatedProjects.length === 0 ? (
              <p className="text-xs text-slate-500">
                No projects currently associated with this sprint. Click
                &quot;Create Project&quot; or &quot;Add Existing Project&quot;
                above.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {associatedProjects.map((p) => (
                  <Link
                    key={p._id}
                    to={`/admin/projects/${p._id}`}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:shadow-md transition block space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold text-blue-600">
                        {p.key}
                      </span>
                      <span className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-semibold">
                        {p.status || "Active"}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-slate-900">
                      {p.name}
                    </h4>
                    <p className="text-[11px] text-slate-500 line-clamp-1">
                      {p.description}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Assigned Sprint Tasks */}
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#0F172A] text-sm">
                {completedSprint
                  ? "Committed Sprint Tasks"
                  : "Assigned Sprint Tasks"}{" "}
                ({historicalSnapshotUnavailable ? "—" : assignedTasks.length})
              </h3>
              <span className="text-xs font-semibold text-[#2563EB]">
                {historicalSnapshotUnavailable
                  ? "Historical task records unavailable"
                  : `${completedTasks.length} / ${assignedTasks.length} Completed`}
              </span>
            </div>

            {historicalSnapshotUnavailable ? (
              <p
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800"
              >
                No saved closure snapshot or task records remain linked to this
                sprint. Historical totals are not reconstructed.
              </p>
            ) : assignedTasks.length === 0 ? (
              <p className="text-xs text-[#475569]">
                No tasks currently assigned to this sprint.
              </p>
            ) : (
              <div className="space-y-3">
                {historicalTaskDataRecovered && (
                  <p
                    role="status"
                    className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-800"
                  >
                    Historical tasks were recovered from existing MongoDB
                    records and are shown read-only. Carryover history is
                    unavailable.
                  </p>
                )}
                {assignedTasks.map((t) => (
                  <div
                    key={t._id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="font-mono text-xs font-bold text-[#2563EB]">
                          {t.taskId || "TASK"}
                        </span>
                        <span className="text-xs font-semibold text-[#0F172A]">
                          {t.title}
                        </span>
                        {carriedOverTaskIds.has(String(t._id)) && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-700">
                            Carried over
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#475569] mt-1">
                        {t.description || "No description"}
                      </p>
                    </div>
                    <div className="flex items-center space-x-3 shrink-0">
                      <span className="text-xs font-semibold text-[#2563EB]">
                        {Number(t.storyPoints) || 0} pts
                      </span>
                      <span className="whitespace-nowrap text-xs font-medium text-slate-600">
                        {t.estimatedHours == null
                          ? "Not set"
                          : `${formatHours(t.estimatedHours)} h`}
                      </span>
                      <span className="text-xs bg-slate-100 text-slate-700 px-3 py-1 rounded-full border border-slate-200 capitalize font-medium">
                        {String(t.status || "todo").replace("_", " ")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Sprint Properties & Team Members */}
        <div className="space-y-6">
          <div className="rounded-2xl p-6 border border-slate-200 bg-white shadow-sm space-y-4">
            <h3 className="font-bold text-[#0F172A] text-sm">
              Sprint Properties
            </h3>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Associated Projects:</span>
                <span className="font-bold text-[#0F172A]">
                  {associatedProjects.length} Project
                  {associatedProjects.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Sprint Manager:</span>
                <span className="font-bold text-[#0F172A]">
                  {sprint.managerId?.name || "Not assigned"}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Start Date:</span>
                <span className="font-bold text-[#0F172A]">
                  {formatDate(sprint.startDate)}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">End Date:</span>
                <span className="font-bold text-amber-700">
                  {formatDate(sprint.endDate)}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Sprint Capacity:</span>
                <span className="font-bold text-[#2563EB]">
                  {completedSprint && !closureSnapshot
                    ? "Unavailable"
                    : metrics?.capacityHours === null
                      ? "Not configured"
                      : metrics
                        ? `${(Number(metrics.capacityHours) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} Hours`
                        : "—"}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Allocated Hours:</span>
                <span className="font-bold text-[#0F172A]">
                  {historicalSnapshotUnavailable
                    ? "Unavailable"
                    : metrics
                      ? `${formatHours(allocatedHours)} Hours`
                      : "—"}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Remaining Capacity:</span>
                <span
                  className={`font-bold ${remainingCapacity !== null && remainingCapacity < 0 ? "text-rose-600" : "text-[#0F172A]"}`}
                >
                  {completedSprint && !closureSnapshot
                    ? "Unavailable"
                    : remainingCapacity === null
                      ? metrics
                        ? "Not configured"
                        : "—"
                      : `${formatHours(remainingCapacity)} Hours`}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Capacity Utilization:</span>
                <span
                  className={`font-bold ${metrics?.isExceeded ? "text-rose-600" : "text-[#0F172A]"}`}
                >
                  {metrics?.capacityUtilization === null ||
                  metrics?.capacityUtilization === undefined
                    ? completedSprint && !closureSnapshot
                      ? "Unavailable"
                      : metrics
                        ? metrics.isExceeded
                          ? "Over capacity"
                          : "Not configured"
                        : "—"
                    : `${Number(metrics.capacityUtilization).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`}
                </span>
              </div>
              <div className="flex justify-between pb-2 border-b border-slate-100">
                <span className="text-[#475569]">Planned Story Points:</span>
                <span className="font-bold text-[#0F172A]">
                  {historicalSnapshotUnavailable
                    ? "Unavailable"
                    : `${Number(metrics?.plannedStoryPoints) || 0} pts`}
                </span>
              </div>
              {completedSprint && !historicalSnapshotUnavailable && (
                <>
                  <div className="flex justify-between pb-2 border-b border-slate-100">
                    <span className="text-[#475569]">
                      Completed Story Points:
                    </span>
                    <span className="font-bold text-emerald-700">
                      {Number(
                        closureSnapshot?.completedStoryPoints ??
                          metrics?.completedPoints,
                      ) || 0}{" "}
                      pts
                    </span>
                  </div>
                  {closureSnapshot && (
                    <div className="flex justify-between pb-2 border-b border-slate-100">
                      <span className="text-[#475569]">
                        Carried Over Tasks:
                      </span>
                      <span className="font-bold text-[#0F172A]">
                        {Number(closureSnapshot.carriedOverTaskCount) || 0}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pb-2 border-b border-slate-100">
                    <span className="text-[#475569]">Completion:</span>
                    <span className="font-bold text-[#0F172A]">
                      {Number(
                        closureSnapshot?.completionPercentage ??
                          metrics?.completionPercentage,
                      ) || 0}
                      %
                    </span>
                  </div>
                  {closureSnapshot && (
                    <>
                      <div className="flex justify-between pb-2 border-b border-slate-100">
                        <span className="text-[#475569]">Closed:</span>
                        <span className="font-bold text-[#0F172A]">
                          {closureSnapshot.closedAt
                            ? formatDate(closureSnapshot.closedAt)
                            : "—"}
                        </span>
                      </div>
                      <div className="flex justify-between pb-2 border-b border-slate-100">
                        <span className="text-[#475569]">
                          Carryover Destination:
                        </span>
                        <span className="max-w-[58%] truncate text-right font-bold text-[#0F172A]">
                          {closureSnapshot.carryoverDestination?.type ===
                          "sprint"
                            ? closureSnapshot.carryoverDestination.sprintName
                            : closureSnapshot.carryoverDestination?.type ===
                                "backlog"
                              ? "Project Backlog"
                              : "None"}
                        </span>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {metrics?.capacityConfigurationWarning && (
              <div
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-800"
              >
                {metrics.capacityConfigurationWarning}
              </div>
            )}
            {metrics?.isExceeded && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] leading-5 text-rose-700"
              >
                Overload warning: allocated task hours exceed this sprint’s
                configured capacity.
              </div>
            )}
            {(metrics?.overallocationWarnings || []).map((member) => (
              <div
                key={member.memberId}
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] leading-5 text-rose-700"
              >
                {member.name} is overallocated:{" "}
                {formatHours(member.totalAllocatedHours)}h allocated against{" "}
                {formatHours(member.capacityHours)}h available, including
                overlapping sprint work.
              </div>
            ))}

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <span className="text-[11px] font-semibold text-[#475569] uppercase block mb-1">
                Assigned Team Members ({sprint.members?.length || 0})
              </span>
              <div className="space-y-2">
                {sprint.members && sprint.members.length > 0 ? (
                  sprint.members.map((m) => (
                    <div
                      key={m._id || m}
                      className="flex items-center space-x-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <img
                        src={
                          m.avatar ||
                          "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150"
                        }
                        alt={m.name || "Member"}
                        className="w-7 h-7 rounded-full object-cover ring-1 ring-slate-200"
                      />
                      <div>
                        <p className="text-xs font-bold text-[#0F172A]">
                          {m.name || "Team Member"}
                        </p>
                        <p className="text-[10px] text-[#475569]">
                          {m.designation || "Engineer"}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-[#475569]">
                    No team members assigned.
                  </p>
                )}
              </div>
            </div>
          </div>

          {Array.isArray(sprint.plannedScope) &&
            sprint.plannedScope.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Original planned scope ({sprint.plannedScope.length})
                  </h3>
                  {sprint.status === "active" && (
                    <span className="text-[11px] text-slate-500">
                      Captured when the sprint started
                    </span>
                  )}
                </div>
                <div className="mt-3 space-y-2">
                  {sprint.plannedScope.map((item) => (
                    <div
                      key={String(item.taskMongoId || item.taskId)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-2 text-xs"
                    >
                      <span className="truncate">
                        <strong className="font-mono text-blue-700">
                          {item.taskId}
                        </strong>{" "}
                        · {item.title}
                      </span>
                      <span className="shrink-0 text-slate-500">
                        {item.estimatedHours == null
                          ? "Not set"
                          : `${item.estimatedHours}h`}{" "}
                        · {Number(item.storyPoints) || 0} SP
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          {Array.isArray(sprint.scopeChanges) &&
            sprint.scopeChanges.length > 0 && (
              <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
                <h3 className="text-sm font-bold text-slate-900">
                  Scope changes ({sprint.scopeChanges.length})
                </h3>
                <div className="mt-3 space-y-2">
                  {sprint.scopeChanges
                    .slice()
                    .reverse()
                    .map((change, index) => (
                      <div
                        key={`${change.taskMongoId}-${change.changedAt}-${index}`}
                        className="flex items-start justify-between gap-3 rounded-xl border border-amber-100 bg-white px-3 py-2 text-xs"
                      >
                        <span>
                          <strong
                            className={
                              change.changeType === "added"
                                ? "text-emerald-700"
                                : "text-rose-700"
                            }
                          >
                            {change.changeType === "added"
                              ? "Added"
                              : "Removed"}
                          </strong>{" "}
                          · <span className="font-mono">{change.taskId}</span>{" "}
                          {change.title}
                        </span>
                        <time className="shrink-0 text-[10px] text-slate-500">
                          {change.changedAt
                            ? new Date(change.changedAt).toLocaleString()
                            : ""}
                        </time>
                      </div>
                    ))}
                </div>
              </section>
            )}
          {completedSprint && closureSnapshot && (
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Sprint closure report
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const lines = [
                      `${sprint.name} — Sprint closure report`,
                      `Goal outcome: ${closureSnapshot.goalAchievement || "Not recorded"}`,
                      `Tasks: ${closureSnapshot.completedTaskCount}/${closureSnapshot.committedTaskCount} completed (${closureSnapshot.completionPercentage}%)`,
                      `Estimated hours: ${formatHours(closureSnapshot.estimatedHours)} · Actual hours: ${formatHours(closureSnapshot.actualHours)}`,
                      `Unresolved bugs: ${(closureSnapshot.unresolvedBugs || []).length}`,
                      `Review notes: ${closureSnapshot.reviewNotes || "None"}`,
                      "",
                      "Committed work:",
                      ...(closureSnapshot.committedTasks || []).map(
                        (task) =>
                          `- ${task.taskId} ${task.title}: ${task.status}, estimate ${task.estimatedHours == null ? "Not set" : `${task.estimatedHours}h`}, actual ${formatHours(task.actualHours)}h`,
                      ),
                      "",
                      "Unresolved bugs:",
                      ...(closureSnapshot.unresolvedBugs || []).map(
                        (bug) =>
                          `- ${bug.bugId} ${bug.title}: ${bug.status} (${bug.severity})`,
                      ),
                      "",
                      "What went well:",
                      ...(sprint.retrospective?.wentWell || []).map(
                        (item) => `- ${item}`,
                      ),
                      "",
                      "Needs improvement:",
                      ...(sprint.retrospective?.needsImprovement || []).map(
                        (item) => `- ${item}`,
                      ),
                      "",
                      "Improvement actions:",
                      ...(sprint.retrospective?.actionItems || []).map(
                        (item) => `- ${item.text} (${item.status})`,
                      ),
                    ];
                    const blob = new Blob([lines.join("\n")], {
                      type: "text/plain;charset=utf-8",
                    });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `${sprint.sprintId || "sprint"}-closure-report.txt`;
                    link.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white"
                >
                  Download report
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg bg-slate-50 p-3">
                  Goal:{" "}
                  <b>
                    {String(
                      closureSnapshot.goalAchievement || "not_recorded",
                    ).replaceAll("_", " ")}
                  </b>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  Estimated:{" "}
                  <b>{formatHours(closureSnapshot.estimatedHours)}h</b>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  Actual: <b>{formatHours(closureSnapshot.actualHours)}h</b>
                </div>
              </div>
              <div>
                <h4 className="text-xs font-bold">
                  Unresolved bugs ({closureSnapshot.unresolvedBugs?.length || 0}
                  )
                </h4>
                {closureSnapshot.unresolvedBugs?.length ? (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600">
                    {closureSnapshot.unresolvedBugs.map((bug) => (
                      <li key={bug.bugMongoId}>
                        {bug.bugId} · {bug.title} — {bug.status}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    No unresolved bugs were linked to this sprint.
                  </p>
                )}
              </div>
              {closureSnapshot.reviewNotes && (
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  <b>Review notes:</b> {closureSnapshot.reviewNotes}
                </p>
              )}
              <div className="grid gap-3 md:grid-cols-3 text-xs">
                <div>
                  <b>Went well</b>
                  {(sprint.retrospective?.wentWell || []).map((item, index) => (
                    <p key={index} className="mt-1 text-slate-600">
                      {item}
                    </p>
                  ))}
                </div>
                <div>
                  <b>Needs improvement</b>
                  {(sprint.retrospective?.needsImprovement || []).map(
                    (item, index) => (
                      <p key={index} className="mt-1 text-slate-600">
                        {item}
                      </p>
                    ),
                  )}
                </div>
                <div>
                  <b>Improvement actions</b>
                  {(sprint.retrospective?.actionItems || []).map((item) => (
                    <p key={item._id} className="mt-1 text-slate-600">
                      {item.text} · {item.status}
                    </p>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {showEditModal && (
        <EditSprintModal
          sprint={sprint}
          users={users}
          tasks={taskRecords}
          sprints={availableSprints}
          token={token}
          onClose={() => setShowEditModal(false)}
          onUpdated={loadSprintDetails}
        />
      )}

      {showCreateProjectModal && (
        <CreateProjectModal
          users={users}
          token={token}
          fixedSprintId={sprint._id}
          onClose={() => setShowCreateProjectModal(false)}
          onCreated={loadSprintDetails}
        />
      )}

      {showAddProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddExistingProject}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                Add Existing Project to Sprint
              </h3>
              <button
                type="button"
                onClick={() => setShowAddProjectModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1.5">
                Select Project
              </label>
              <select
                required
                value={selectedProjectIdToAdd}
                onChange={(e) => setSelectedProjectIdToAdd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-800 outline-none focus:border-blue-600"
              >
                <option value="">Select project...</option>
                {unassociatedProjects.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.key})
                  </option>
                ))}
              </select>
              {unassociatedProjects.length === 0 && (
                <p className="mt-2 text-xs text-amber-600">
                  All existing projects are already associated with this sprint.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowAddProjectModal(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!selectedProjectIdToAdd || actionLoading}
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
              >
                Add Project
              </button>
            </div>
          </form>
        </div>
      )}

      {showStartConfirmation && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="start-sprint-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Play className="h-5 w-5 fill-current" />
                </span>
                <div>
                  <h3
                    id="start-sprint-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    Start this sprint?
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Review the sprint details before activation.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStartConfirmation(false)}
                disabled={actionLoading}
                aria-label="Close confirmation"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 sm:p-6">
              <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                  Sprint
                </p>
                <p className="mt-1 text-base font-bold text-slate-900">
                  {sprint.name}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                    Calendar Duration
                  </span>
                  <p className="mt-2 text-sm font-bold text-slate-800">
                    {sprintDurationDays(sprint.startDate, sprint.endDate) ??
                      "—"}
                    {sprintDurationDays(sprint.startDate, sprint.endDate)
                      ? " days"
                      : ""}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {formatDate(sprint.startDate)} –{" "}
                    {formatDate(sprint.endDate)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <CalendarDays className="h-3.5 w-3.5 text-emerald-600" />
                    Working Days
                  </span>
                  <p className="mt-2 text-sm font-bold text-slate-800">
                    {sprintWorkingDays(sprint.startDate, sprint.endDate) ?? "—"}
                    {sprintWorkingDays(sprint.startDate, sprint.endDate) !==
                    null
                      ? " days"
                      : ""}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Weekdays within sprint dates
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <UsersRound className="h-3.5 w-3.5 text-violet-600" />
                    Team
                  </span>
                  <p className="mt-2 text-sm font-bold text-slate-800">
                    {sprint.members?.length || 0} member
                    {sprint.members?.length === 1 ? "" : "s"}
                  </p>
                  <p
                    className="mt-0.5 truncate text-[10px] text-slate-500"
                    title={(sprint.members || [])
                      .map((member) => member.name)
                      .filter(Boolean)
                      .join(", ")}
                  >
                    {(sprint.members || [])
                      .map((member) => member.name)
                      .filter(Boolean)
                      .join(", ") || "No members assigned"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <ListTodo className="h-3.5 w-3.5 text-indigo-600" />
                    Tasks
                  </span>
                  <p className="mt-2 text-sm font-bold text-slate-800">
                    {assignedTasks.length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    assigned sprint tasks
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
                <span className="text-xs font-semibold text-slate-600">
                  Sprint capacity
                </span>
                <span className="text-sm font-bold text-blue-700">
                  {metrics?.capacityHours === null
                    ? "Not configured"
                    : metrics
                      ? `${(Number(metrics.capacityHours) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} Hours`
                      : "—"}
                </span>
              </div>
              {!canStartSprint && (
                <div
                  role="alert"
                  className="flex gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-700"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Cannot start sprint: A sprint requires at least one
                    associated project and at least one assigned task.
                  </p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50/60 p-5 sm:p-6">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setShowStartConfirmation(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading || !canStartSprint}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => handleUpdateStatus("active")}
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {actionLoading ? "Starting…" : "Start Sprint"}
              </button>
            </div>
          </section>
        </div>
      )}

      {showCompleteModal && (
        <CompleteSprintModal
          sprint={sprint}
          tasks={assignedTasks}
          destinationSprints={plannedDestinationSprints}
          loading={actionLoading}
          unresolvedBugs={unresolvedBugs}
          onConfirm={(carryoverSprintId, review) =>
            handleUpdateStatus("completed", carryoverSprintId, review)
          }
          onClose={() => setShowCompleteModal(false)}
        />
      )}
    </div>
  );
}
