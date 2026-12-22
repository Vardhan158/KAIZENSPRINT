import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Calendar,
  Layers,
  Plus,
  Search,
  Filter,
  ArrowRight,
  ArrowLeft,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Play,
  UserRound,
  ChevronDown,
  Check,
  Folder,
} from "lucide-react";
import CreateSprintModal from "../modals/CreateSprintModal";
import CompleteSprintModal from "../modals/CompleteSprintModal";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";

const priorityColors = {
  low: "bg-slate-100 text-slate-700 border-slate-200",
  medium: "bg-blue-50 text-blue-700 border-blue-200",
  high: "bg-amber-50 text-amber-700 border-amber-200",
  urgent: "bg-orange-50 text-orange-700 border-orange-200",
  critical: "bg-rose-50 text-rose-700 border-rose-200",
};

const statusColors = {
  backlog: "bg-slate-100 text-slate-700 border-slate-200",
  todo: "bg-slate-100 text-slate-700 border-slate-200",
  in_progress: "bg-blue-50 text-blue-700 border-blue-200",
  review: "bg-purple-50 text-purple-700 border-purple-200",
  testing: "bg-amber-50 text-amber-700 border-amber-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

const recordId = (val) => String(val?._id || val?.id || val || "");

/** Custom Multi-Select Dropdown for Multiple Projects Selection */
function MultiSelectProjectDropdown({ projects = [], selectedIds = [], onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredProjects = useMemo(() => {
    if (!searchQuery.trim()) return projects;
    const q = searchQuery.toLowerCase();
    return projects.filter(
      (p) => p.name?.toLowerCase().includes(q) || p.key?.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const toggleSelectAll = () => {
    if (selectedIds.length === projects.length) {
      onChange([]);
    } else {
      onChange(projects.map((p) => recordId(p)));
    }
  };

  const toggleProject = (id) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((i) => i !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const labelText = useMemo(() => {
    if (selectedIds.length === 0 || selectedIds.length === projects.length) {
      return `All Projects (${projects.length})`;
    }
    if (selectedIds.length === 1) {
      const match = projects.find((p) => recordId(p) === selectedIds[0]);
      return match ? `${match.name} (${match.key})` : "1 Project Selected";
    }
    return `${selectedIds.length} Projects Selected`;
  }, [selectedIds, projects]);

  return (
    <div className="relative min-w-[240px] flex-1" ref={dropdownRef}>
      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
        Projects Filter (Multi-Select)
      </label>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-bold text-slate-800 outline-none hover:bg-white focus:border-indigo-400 focus:bg-white flex items-center justify-between transition cursor-pointer"
      >
        <div className="flex items-center gap-2 truncate">
          <Folder className="h-4 w-4 text-indigo-600 shrink-0" />
          <span className="truncate">{labelText}</span>
        </div>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-xl animate-fadeIn space-y-2 max-h-72 flex flex-col">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs font-medium outline-none focus:border-indigo-400 focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 px-1 text-[11px] font-semibold text-slate-500">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-indigo-600 hover:underline cursor-pointer"
            >
              {selectedIds.length === projects.length ? "Clear All" : "Select All"}
            </button>
            <span>{selectedIds.length === 0 ? "Showing All" : `${selectedIds.length}/${projects.length}`}</span>
          </div>

          <div className="overflow-y-auto flex-1 space-y-1 pr-1">
            {filteredProjects.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-400">No projects found</p>
            ) : (
              filteredProjects.map((p) => {
                const id = recordId(p);
                const isChecked = selectedIds.length === 0 || selectedIds.includes(id);
                return (
                  <label
                    key={id}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer ${
                      isChecked ? "bg-indigo-50/70 text-indigo-950 font-bold" : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(id)}
                        onChange={() => toggleProject(id)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span className="font-mono text-[10px] font-bold text-indigo-600 bg-indigo-100/80 px-1.5 py-0.5 rounded">
                      {p.key}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SprintPlannerView({
  token,
  currentUser,
  fetchAllData,
  projects = [],
  sprints = [],
  tasks = [],
  users = [],
}) {
  const navigate = useNavigate();
  const { sprintId: routeSprintId } = useParams();

  const [selectedProjectIds, setSelectedProjectIds] = useState([]);
  const [selectedSprintId, setSelectedSprintId] = useState(routeSprintId || "");
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [selectedBacklogIds, setSelectedBacklogIds] = useState([]);
  const [showCreateSprintModal, setShowCreateSprintModal] = useState(false);
  const [showCompleteSprintModal, setShowCompleteSprintModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const [fetchedProjects, setFetchedProjects] = useState(Array.isArray(projects) ? projects : []);
  const [fetchedSprints, setFetchedSprints] = useState(Array.isArray(sprints) ? sprints : []);
  const [fetchedTasks, setFetchedTasks] = useState(Array.isArray(tasks) ? tasks : []);
  const [fetchedUsers, setFetchedUsers] = useState(Array.isArray(users) ? users : []);

  const loadData = async () => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [pRes, sRes, tRes, uRes] = await Promise.all([
        fetch(`${API_BASE}/projects`, { headers }),
        fetch(`${API_BASE}/sprints`, { headers }),
        fetch(`${API_BASE}/tasks`, { headers }),
        fetch(`${API_BASE}/users`, { headers }),
      ]);
      const [pData, sData, tData, uData] = await Promise.all([
        pRes.json(),
        sRes.json(),
        tRes.json(),
        uRes.json(),
      ]);
      if (pRes.ok) setFetchedProjects(Array.isArray(pData) ? pData : []);
      if (sRes.ok) setFetchedSprints(Array.isArray(sData) ? sData : []);
      if (tRes.ok) setFetchedTasks(Array.isArray(tData) ? tData : []);
      if (uRes.ok) setFetchedUsers(Array.isArray(uData) ? uData : []);
    } catch {
      toast.error("Failed to refresh sprint planner data.");
    }
  };

  useEffect(() => {
    if (token) loadData();
  }, [token]);

  // Sprints matching selected projects
  const availableProjectSprints = useMemo(() => {
    return fetchedSprints.filter((s) => {
      const sProjId = recordId(s.projectId);
      if (selectedProjectIds.length === 0) return true;
      return selectedProjectIds.includes(sProjId);
    });
  }, [fetchedSprints, selectedProjectIds]);

  // Sync target sprint selection
  useEffect(() => {
    if (routeSprintId && fetchedSprints.some((s) => recordId(s) === routeSprintId)) {
      setSelectedSprintId(routeSprintId);
    } else if (
      availableProjectSprints.length > 0 &&
      !availableProjectSprints.some((s) => recordId(s) === selectedSprintId)
    ) {
      setSelectedSprintId(recordId(availableProjectSprints[0]));
    }
  }, [availableProjectSprints, fetchedSprints, routeSprintId, selectedSprintId]);

  const targetSprint = useMemo(
    () => availableProjectSprints.find((s) => recordId(s) === selectedSprintId),
    [availableProjectSprints, selectedSprintId]
  );

  // Map of project IDs to Project objects for quick key lookup
  const projectMap = useMemo(() => {
    const map = new Map();
    fetchedProjects.forEach((p) => map.set(recordId(p), p));
    return map;
  }, [fetchedProjects]);

  // Unscheduled backlog tasks for selected projects
  const backlogTasks = useMemo(() => {
    return fetchedTasks.filter((task) => {
      const tProjId = recordId(task.projectId);
      const matchProject =
        selectedProjectIds.length === 0 || selectedProjectIds.includes(tProjId);
      const isUnscheduled = !task.sprintId;
      const notArchived = String(task.status || "").toLowerCase() !== "archived";
      const matchesSearch =
        !searchQuery.trim() ||
        String(task.title || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(task.taskId || "").toLowerCase().includes(searchQuery.toLowerCase());
      const matchesPriority =
        priorityFilter === "all" || String(task.priority || "").toLowerCase() === priorityFilter;
      return matchProject && isUnscheduled && notArchived && matchesSearch && matchesPriority;
    });
  }, [fetchedTasks, selectedProjectIds, searchQuery, priorityFilter]);

  // Tasks in the target sprint
  const sprintTasks = useMemo(() => {
    if (!targetSprint) return [];
    return fetchedTasks.filter(
      (task) =>
        recordId(task.sprintId) === recordId(targetSprint) &&
        String(task.status || "").toLowerCase() !== "archived"
    );
  }, [fetchedTasks, targetSprint]);

  // Metrics for target sprint
  const plannedHours = useMemo(
    () => sprintTasks.reduce((sum, t) => sum + (Number(t.estimatedHours) || 0), 0),
    [sprintTasks]
  );

  const unestimatedCount = useMemo(
    () => sprintTasks.filter((t) => t.estimatedHours == null || t.estimatedHours === "").length,
    [sprintTasks]
  );

  const sprintTeamMembers = useMemo(() => {
    if (!targetSprint || !Array.isArray(targetSprint.members)) return [];
    const memberIds = new Set(targetSprint.members.map(recordId));
    return fetchedUsers.filter((u) => memberIds.has(recordId(u)));
  }, [targetSprint, fetchedUsers]);

  // Move a task into target sprint
  const handleAssignToSprint = async (taskId, targetSprintObj = targetSprint) => {
    if (!targetSprintObj) {
      toast.warning("Please select a target sprint first.");
      return;
    }
    setActionLoading(true);
    try {
      const taskObj = fetchedTasks.find((t) => recordId(t) === taskId);
      const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sprintId: recordId(targetSprintObj),
          dueDate: taskObj?.dueDate || targetSprintObj.endDate || null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Assigned ${taskObj?.taskId || 'task'} to ${targetSprintObj.name}`);
        await loadData();
        if (fetchAllData) await fetchAllData();
      } else {
        toast.error(data.error || "Failed to assign task to sprint.");
      }
    } catch {
      toast.error("Network error assigning task to sprint.");
    } finally {
      setActionLoading(false);
    }
  };

  // Move task out of sprint back to backlog
  const handleRemoveFromSprint = async (taskId) => {
    setActionLoading(true);
    try {
      const taskObj = fetchedTasks.find((t) => recordId(t) === taskId);
      const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sprintId: null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Moved ${taskObj?.taskId || 'task'} back to Product Backlog`);
        await loadData();
        if (fetchAllData) await fetchAllData();
      } else {
        toast.error(data.error || "Failed to remove task from sprint.");
      }
    } catch {
      toast.error("Network error removing task from sprint.");
    } finally {
      setActionLoading(false);
    }
  };

  // Bulk move selected backlog tasks into target sprint
  const handleBulkAssignToSprint = async () => {
    if (!selectedBacklogIds.length) return;
    if (!targetSprint) {
      toast.warning("Select a target sprint first.");
      return;
    }
    setActionLoading(true);
    try {
      let successCount = 0;
      for (const taskId of selectedBacklogIds) {
        const taskObj = fetchedTasks.find((t) => recordId(t) === taskId);
        const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            sprintId: recordId(targetSprint),
            dueDate: taskObj?.dueDate || targetSprint.endDate || null,
          }),
        });
        if (res.ok) successCount++;
      }
      toast.success(`Assigned ${successCount} tasks to ${targetSprint.name}`);
      setSelectedBacklogIds([]);
      await loadData();
      if (fetchAllData) await fetchAllData();
    } catch {
      toast.error("Error performing bulk sprint assignment.");
    } finally {
      setActionLoading(false);
    }
  };

  // Start planned sprint
  const handleStartSprint = async () => {
    if (!targetSprint) return;
    setActionLoading(true);
    try {
      const res = await fetch(`${API_BASE}/sprints/${recordId(targetSprint)}/start`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Sprint ${targetSprint.name} is now ACTIVE!`);
        await loadData();
        if (fetchAllData) await fetchAllData();
      } else {
        toast.error(data.error || "Failed to start sprint.");
      }
    } catch {
      toast.error("Network error starting sprint.");
    } finally {
      setActionLoading(false);
    }
  };

  const isUserAdmin = String(currentUser?.role || "").toLowerCase() === "admin";

  return (
    <div className="space-y-6 font-sans">
      {/* Primary Header Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#312e81] p-6 text-white shadow-xl shadow-indigo-950/10 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-indigo-300">
            <Layers className="h-4 w-4" /> Agile Backlog & Capacity Workspace
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight">
            Sprint Planner
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-indigo-100">
            Interactive sprint planning interface. Select multiple projects, allocate backlog tasks into target sprints, monitor team capacity, and balance deliverables.
          </p>
        </div>
        {isUserAdmin && (
          <button
            type="button"
            onClick={() => setShowCreateSprintModal(true)}
            className="flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-sm font-bold text-[#1e1b4b] shadow-lg hover:bg-indigo-50 transition cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4 text-[#2563EB]" />
            <span>Plan New Sprint</span>
          </button>
        )}
      </div>

      {/* Selector Toolbar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-4 flex-1">
          {/* Multi-Select Projects Dropdown */}
          <MultiSelectProjectDropdown
            projects={fetchedProjects}
            selectedIds={selectedProjectIds}
            onChange={setSelectedProjectIds}
          />

          {/* Target Sprint Selector */}
          <div className="min-w-[240px] flex-1">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Target Sprint Workspace
            </label>
            <select
              value={selectedSprintId}
              onChange={(e) => setSelectedSprintId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
            >
              {availableProjectSprints.length === 0 ? (
                <option value="">No sprints available for selected projects</option>
              ) : (
                availableProjectSprints.map((s) => {
                  const proj = projectMap.get(recordId(s.projectId));
                  const projBadge = proj?.key ? `[${proj.key}] ` : "";
                  return (
                    <option key={s._id} value={recordId(s)}>
                      {projBadge}{s.name} ({s.status || "planned"})
                    </option>
                  );
                })
              )}
            </select>
          </div>
        </div>

        {/* Target Sprint Actions */}
        {targetSprint && (
          <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
            {String(targetSprint.status || "").toLowerCase() === "planned" && isUserAdmin && (
              <button
                type="button"
                onClick={handleStartSprint}
                disabled={actionLoading}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Start Sprint</span>
              </button>
            )}
            {String(targetSprint.status || "").toLowerCase() === "active" && isUserAdmin && (
              <button
                type="button"
                onClick={() => setShowCompleteSprintModal(true)}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Complete Sprint</span>
              </button>
            )}
            <Link
              to={`/admin/sprints/${recordId(targetSprint)}`}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-4 py-2.5 text-xs font-bold transition"
            >
              <span>Sprint Details</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </div>
        )}
      </div>

      {/* Target Sprint Capacity Overview Banner */}
      {targetSprint && (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-md">
                  {targetSprint.sprintId || "SPRINT"}
                </span>
                <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                  {targetSprint.status || "planned"}
                </span>
                {projectMap.get(recordId(targetSprint.projectId)) && (
                  <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded">
                    {projectMap.get(recordId(targetSprint.projectId))?.key}
                  </span>
                )}
              </div>
              <h3 className="text-lg font-bold text-slate-900 mt-1">
                {targetSprint.name}
              </h3>
              <p className="text-xs text-slate-600 font-normal mt-0.5">
                {targetSprint.goal || "No sprint goal specified."}
              </p>
            </div>
            <div className="text-xs text-slate-500 font-medium flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shrink-0">
              <Calendar className="h-4 w-4 text-indigo-500" />
              <span>{targetSprint.startDate || "TBD"} → {targetSprint.endDate || "TBD"}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-indigo-100/60 text-xs">
            <div className="bg-white p-3 rounded-xl border border-indigo-100/80">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Committed Tasks</span>
              <span className="text-base font-extrabold text-slate-800">{sprintTasks.length} tasks</span>
            </div>
            <div className="bg-white p-3 rounded-xl border border-indigo-100/80">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Planned Effort</span>
              <span className="text-base font-extrabold text-indigo-600">{plannedHours} hrs</span>
            </div>
            <div className="bg-white p-3 rounded-xl border border-indigo-100/80">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Sprint Team</span>
              <span className="text-base font-extrabold text-slate-800">{sprintTeamMembers.length} members</span>
            </div>
            <div className="bg-white p-3 rounded-xl border border-indigo-100/80">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Unestimated Tasks</span>
              <span className={`text-base font-extrabold ${unestimatedCount > 0 ? 'text-amber-600' : 'text-slate-800'}`}>
                {unestimatedCount}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column Split Planning Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left Column: Product Backlog */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-blue-600" />
                Product Backlog
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Unscheduled tasks available for sprint assignment ({backlogTasks.length})
              </p>
            </div>
            {selectedBacklogIds.length > 0 && targetSprint && (
              <button
                type="button"
                onClick={handleBulkAssignToSprint}
                disabled={actionLoading}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <span>Add Selected ({selectedBacklogIds.length})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Search & Filter controls for Backlog */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter backlog tasks..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs font-semibold text-slate-700 outline-none"
            >
              <option value="all">All Priorities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          {/* Backlog List */}
          {backlogTasks.length === 0 ? (
            <div className="p-8 text-center border border-dashed border-slate-200 rounded-xl">
              <p className="text-xs font-semibold text-slate-500">
                No unscheduled backlog tasks found for selected project(s).
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
              {backlogTasks.map((task) => {
                const isSelected = selectedBacklogIds.includes(recordId(task));
                const taskProj = projectMap.get(recordId(task.projectId));

                return (
                  <div
                    key={task._id}
                    className={`p-3.5 rounded-xl border transition flex items-center justify-between gap-3 ${
                      isSelected
                        ? "border-blue-400 bg-blue-50/40"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          const id = recordId(task);
                          if (e.target.checked) {
                            setSelectedBacklogIds([...selectedBacklogIds, id]);
                          } else {
                            setSelectedBacklogIds(selectedBacklogIds.filter((i) => i !== id));
                          }
                        }}
                        className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {taskProj?.key && (
                            <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                              {taskProj.key}
                            </span>
                          )}
                          <span className="font-mono text-[10px] font-bold text-blue-600">
                            {task.taskId || "TASK"}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                              priorityColors[task.priority] || priorityColors.medium
                            }`}
                          >
                            {task.priority || "medium"}
                          </span>
                          {task.type === "subtask" && (
                            <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[9px] font-bold uppercase text-purple-700">
                              Subtask
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {task.title}
                        </h4>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">
                            {task.estimatedHours == null
                              ? "Est: Not set"
                              : `${task.estimatedHours} hrs`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAssignToSprint(recordId(task))}
                      disabled={actionLoading || !targetSprint}
                      title={targetSprint ? `Move to ${targetSprint.name}` : "Select target sprint first"}
                      className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-blue-600 hover:bg-blue-50 hover:border-blue-300 transition cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Target Sprint Workspace */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-600" />
                {targetSprint ? targetSprint.name : "Target Sprint Scope"}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tasks committed to this sprint ({sprintTasks.length})
              </p>
            </div>
          </div>

          {!targetSprint ? (
            <div className="p-12 text-center border border-dashed border-slate-200 rounded-xl">
              <p className="text-xs font-semibold text-slate-600">
                No target sprint selected.
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Select a sprint from the toolbar above to view and plan its scope.
              </p>
            </div>
          ) : sprintTasks.length === 0 ? (
            <div className="p-12 text-center border border-dashed border-indigo-200 bg-indigo-50/20 rounded-xl space-y-2">
              <p className="text-xs font-bold text-indigo-900">
                Sprint scope is currently empty.
              </p>
              <p className="text-[11px] text-indigo-700">
                Click the "Move to Sprint →" arrow on backlog tasks to allocate them into {targetSprint.name}.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
              {sprintTasks.map((task) => {
                const taskProj = projectMap.get(recordId(task.projectId));

                return (
                  <div
                    key={task._id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition flex items-center justify-between gap-3 shadow-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleRemoveFromSprint(recordId(task))}
                      disabled={actionLoading}
                      title="Move back to Product Backlog"
                      className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {taskProj?.key && (
                          <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                            {taskProj.key}
                          </span>
                        )}
                        <span className="font-mono text-[10px] font-bold text-blue-600">
                          {task.taskId || "TASK"}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                            statusColors[task.status] || statusColors.todo
                          }`}
                        >
                          {String(task.status || "todo").replace("_", " ")}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                            priorityColors[task.priority] || priorityColors.medium
                          }`}
                        >
                          {task.priority || "medium"}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-slate-900 truncate">
                        {task.title}
                      </h4>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-700">
                          {task.estimatedHours == null
                            ? "Est: Not set"
                            : `${task.estimatedHours} hrs`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {showCreateSprintModal && (
        <CreateSprintModal
          token={token}
          users={fetchedUsers}
          projects={fetchedProjects}
          sprints={fetchedSprints}
          tasks={fetchedTasks}
          onClose={() => setShowCreateSprintModal(false)}
          onCreated={loadData}
        />
      )}

      {showCompleteSprintModal && targetSprint && (
        <CompleteSprintModal
          token={token}
          sprint={targetSprint}
          tasks={sprintTasks}
          onClose={() => setShowCompleteSprintModal(false)}
          onCompleted={loadData}
        />
      )}
    </div>
  );
}
