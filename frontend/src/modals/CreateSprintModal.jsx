import { useState, useEffect, useRef, useMemo } from "react";
import { Calendar, ChevronDown, Search, UsersRound, X, Folder } from "lucide-react";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";

const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";
const recordId = (value) => String(value?._id || value || "");
const todayInputValue = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
};
const addDays = (dateValue, days) => {
  if (!dateValue) return "";
  const date = new Date(`${dateValue}T00:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const isActiveEmployee = (user) =>
  user &&
  String(user.role || "").toLowerCase() === "employee" &&
  !user.deletedAt &&
  (!user.accountStatus ||
    String(user.accountStatus).toLowerCase() === "active") &&
  (!user.status || String(user.status).toLowerCase() === "active");

const toDateOnly = (value) => {
  if (!value) return null;
  const raw = String(value).trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [y, m, d] = match.slice(1).map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime())
    ? null
    : new Date(
        Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate(),
        ),
      );
};

// Inclusive of both start and end dates (start <= date <= end)
const calculateWorkingDays = (startDate, endDate, workDaysConfig) => {
  const start = toDateOnly(startDate);
  const end = toDateOnly(endDate);
  if (!start || !end || end < start) return 0;
  if (!Array.isArray(workDaysConfig) || workDaysConfig.length === 0) return 0;
  const activeDays = new Set(
    workDaysConfig.map((day) => String(day).trim().toLowerCase()),
  );
  const weekdayNames = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  let count = 0;
  for (
    let date = new Date(start);
    date <= end;
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    if (activeDays.has(weekdayNames[date.getUTCDay()])) count += 1;
  }
  return count;
};

const normalizeSprintName = (value) =>
  String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const duplicateSprintMessage = "A sprint with this name already exists.";

export default function CreateSprintModal({
  users = [],
  projects = [],
  sprints = [],
  tasks = [],
  token,
  onClose,
  onCreated,
  fixedProjectId = "",
  fixedProjectName = "",
  initialMembers = [],
}) {
  const [fetchedUsers, setFetchedUsers] = useState(
    Array.isArray(users) ? users : [],
  );
  const [fetchedProjects, setFetchedProjects] = useState(
    Array.isArray(projects) ? projects : [],
  );
  const [fetchedSprints, setFetchedSprints] = useState(
    Array.isArray(sprints) ? sprints : [],
  );
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadResources() {
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const [uRes, pRes, sRes, setRes] = await Promise.all([
          !users.length ? fetch(`${API_BASE}/users`, { headers }).then(r => r.ok ? r.json() : []) : Promise.resolve(users),
          !projects.length ? fetch(`${API_BASE}/projects`, { headers }).then(r => r.ok ? r.json() : []) : Promise.resolve(projects),
          !sprints.length ? fetch(`${API_BASE}/sprints`, { headers }).then(r => r.ok ? r.json() : []) : Promise.resolve(sprints),
          fetch(`${API_BASE}/settings`, { headers }).then(r => r.ok ? r.json() : null),
        ]);
        if (!cancelled) {
          setFetchedUsers(Array.isArray(uRes) ? uRes : []);
          setFetchedProjects(Array.isArray(pRes) ? pRes : []);
          setFetchedSprints(Array.isArray(sRes) ? sRes : []);
          setSettings(setRes);
        }
      } catch (err) {
        console.warn("Could not fetch resources for sprint modal:", err);
      }
    }
    loadResources();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const defaultStart = todayInputValue();
  const defaultEnd = addDays(defaultStart, 14);

  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [durationWeeks, setDurationWeeks] = useState(2);
  const [members, setMembers] = useState([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState(
    fixedProjectId ? [fixedProjectId] : []
  );
  const [managerId, setManagerId] = useState("");
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [goal, setGoal] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSelectOpen, setMemberSelectOpen] = useState(false);
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submitLock = useRef(false);
  const projectDropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(event.target)) {
        setProjectDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Automatically calculate working days from selected dates and configured organization workdays
  const workDaysConfig = settings?.workingDays?.workDays || [];
  const workingDays = useMemo(
    () => calculateWorkingDays(startDate, endDate, workDaysConfig),
    [startDate, endDate, workDaysConfig],
  );

  const hoursPerDay = Number(settings?.workingDays?.standardHoursPerDay);
  const validHoursPerDay =
    Number.isFinite(hoursPerDay) && hoursPerDay > 0 ? hoursPerDay : 0;
  const availableUsers = fetchedUsers.filter(isActiveEmployee);
  const eligibleMemberIds = new Set(availableUsers.map(recordId));

  useEffect(() => {
    if (Array.isArray(initialMembers) && initialMembers.length)
      setMembers(initialMembers.map(recordId));
  }, [initialMembers]);

  const availableBacklogTasks = (Array.isArray(tasks) ? tasks : []).filter(
    (task) => {
      const matchProject =
        selectedProjectIds.length === 0 ||
        selectedProjectIds.includes(recordId(task.projectId));
      return (
        matchProject &&
        !task.sprintId &&
        String(task.status || "").toLowerCase() !== "archived"
      );
    }
  );

  const plannedTasks = availableBacklogTasks.filter((task) =>
    selectedTaskIds.includes(recordId(task)),
  );
  const plannedHours = plannedTasks.reduce(
    (sum, task) => sum + (Number(task.estimatedHours) || 0),
    0,
  );

  const selectedMemberRecords = availableUsers.filter((user) =>
    members.includes(recordId(user)),
  );
  const availableCapacity =
    workingDays *
    selectedMemberRecords.reduce(
      (sum, user) =>
        sum +
        (Number(user.workingHoursPerDay) > 0
          ? Number(user.workingHoursPerDay)
          : validHoursPerDay),
      0,
    );

  const normalizedInputName = normalizeSprintName(name);
  const duplicateSprint = fetchedSprints.some(
    (sprint) => normalizeSprintName(sprint.name) === normalizedInputName,
  );

  const dateError = (() => {
    if (!startDate || !endDate) return "";
    if (endDate <= startDate)
      return "Sprint end date must be after the start date.";
    return "";
  })();

  const toggleProject = (projId) => {
    if (selectedProjectIds.includes(projId)) {
      setSelectedProjectIds(selectedProjectIds.filter((id) => id !== projId));
    } else {
      setSelectedProjectIds([...selectedProjectIds, projId]);
    }
    setSelectedTaskIds([]);
  };

  const projectLabelText = useMemo(() => {
    if (selectedProjectIds.length === 0) return "All Projects (Multi-Select)";
    if (selectedProjectIds.length === 1) {
      const match = fetchedProjects.find((p) => recordId(p) === selectedProjectIds[0]);
      return match ? `${match.name} (${match.key})` : "1 Project Selected";
    }
    return `${selectedProjectIds.length} Projects Selected`;
  }, [selectedProjectIds, fetchedProjects]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLock.current || submitting) return;

    if (duplicateSprint) {
      setError(duplicateSprintMessage);
      toast.warning(duplicateSprintMessage);
      return;
    }

    if (!name.trim() || !goal.trim()) {
      const msg = "Sprint name and sprint goal are required.";
      setError(msg);
      toast.warning(msg);
      return;
    }

    if (dateError) {
      const msg = dateError;
      toast.warning(msg);
      return;
    }

    if (validHoursPerDay <= 0) {
      const msg =
        "Organization working hours per day must be configured in Administration Settings before planning a sprint.";
      setError(msg);
      toast.warning(msg);
      return;
    }

    const selectedEmployeeIds = [
      ...new Set(members.filter((memberId) => eligibleMemberIds.has(memberId))),
    ];

    submitLock.current = true;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/sprints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          goal: goal.trim(),
          startDate,
          endDate,
          durationWeeks: Number(durationWeeks),
          members: selectedEmployeeIds,
          projectId: selectedProjectIds[0] || undefined,
          projectIds: selectedProjectIds.length ? selectedProjectIds : undefined,
          managerId: managerId || undefined,
          taskIds: selectedTaskIds,
          capacityHours: availableCapacity,
          description: goal.trim(),
          status: "planned",
        }),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success("Sprint planned successfully!");
        if (onCreated) await onCreated();
        onClose();
      } else {
        const msg = data.error || "Failed to plan sprint.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while planning sprint. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="relative flex flex-col max-h-[90vh] w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
        {/* Fixed Header */}
        <div className="p-6 md:p-8 pb-4 border-b border-slate-200 shrink-0 flex items-center gap-3 bg-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white">
            <Calendar className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">Plan New Sprint</h3>
            <p className="text-xs text-[#475569]">
              Choose backlog work and check team capacity for this sprint.
            </p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            id="create-sprint-form"
            className="space-y-4"
          >
            <div>
              <label className={labelClass}>Sprint Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error === duplicateSprintMessage) setError("");
                }}
                className={inputClass}
                placeholder="e.g. Sprint 2025-01 - Core Backend"
              />
              {duplicateSprint && (
                <p
                  className="mt-1.5 text-xs font-medium text-rose-600"
                  role="alert"
                >
                  {duplicateSprintMessage}
                </p>
              )}
            </div>

            {!fixedProjectId && fetchedProjects.length > 0 && (
              <div className="relative" ref={projectDropdownRef}>
                <label className={labelClass}>Associated Projects (Multi-Select) *</label>
                <button
                  type="button"
                  onClick={() => setProjectDropdownOpen(!projectDropdownOpen)}
                  className={`${inputClass} flex items-center justify-between text-left cursor-pointer`}
                >
                  <span className="truncate">{projectLabelText}</span>
                  <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${projectDropdownOpen ? "rotate-180" : ""}`} />
                </button>

                {projectDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-xl animate-fadeIn space-y-1.5 max-h-52 overflow-y-auto">
                    <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedProjectIds.length === fetchedProjects.length) {
                            setSelectedProjectIds([]);
                          } else {
                            setSelectedProjectIds(fetchedProjects.map(recordId));
                          }
                          setSelectedTaskIds([]);
                        }}
                        className="text-blue-600 hover:underline cursor-pointer"
                      >
                        {selectedProjectIds.length === fetchedProjects.length ? "Clear All" : "Select All Projects"}
                      </button>
                      <span>{selectedProjectIds.length === 0 ? "All Selected" : `${selectedProjectIds.length}/${fetchedProjects.length}`}</span>
                    </div>

                    {fetchedProjects.map((project) => {
                      const pId = recordId(project);
                      const isChecked = selectedProjectIds.length === 0 || selectedProjectIds.includes(pId);
                      return (
                        <label
                          key={pId}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer ${
                            isChecked ? "bg-blue-50/70 text-blue-950 font-bold" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={selectedProjectIds.includes(pId)}
                              onChange={() => toggleProject(pId)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span className="truncate">{project.name}</span>
                          </div>
                          <span className="font-mono text-[10px] font-bold text-blue-600 bg-blue-100/80 px-1.5 py-0.5 rounded">
                            {project.key}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {fixedProjectId && (
              <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                <strong>Project:</strong>{" "}
                {fixedProjectName ||
                  fetchedProjects.find(
                    (item) => recordId(item) === String(fixedProjectId),
                  )?.name ||
                  "Selected project"}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Start Date *</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>End Date *</label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  min={startDate ? addDays(startDate, 1) : undefined}
                  className={inputClass}
                />
              </div>
            </div>
            {dateError && (
              <p
                className="-mt-2 text-xs font-medium text-rose-600"
                role="alert"
              >
                {dateError}
              </p>
            )}

            <div className="grid grid-cols-3 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div>
                <span className={labelClass}>Working Days (Inclusive)</span>
                <div className="text-sm font-extrabold text-slate-800 pt-1">
                  {workingDays} days
                </div>
              </div>
              <div>
                <span className={labelClass}>Hours / Day (Settings)</span>
                <div className="text-sm font-extrabold text-slate-800 pt-1">
                  {validHoursPerDay > 0
                    ? `${validHoursPerDay} hrs`
                    : "Not configured"}
                </div>
              </div>
              <div>
                <span className={labelClass}>Planned Est. Hours</span>
                <div className="text-sm font-extrabold text-[#2563EB] pt-1">
                  {plannedHours} hrs
                </div>
              </div>
            </div>

            <div>
              <label className={labelClass}>
                Sprint Team Members ({members.length} selected - Optional)
              </label>
              <button
                type="button"
                onClick={() => setMemberSelectOpen((open) => !open)}
                className={`${inputClass} flex items-center justify-between text-left`}
                aria-expanded={memberSelectOpen}
              >
                <span>
                  {members.length
                    ? `${members.length} member(s) assigned`
                    : "Select team members for capacity..."}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform ${
                    memberSelectOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {memberSelectOpen && (
                <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Filter active employees..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs font-medium"
                    />
                  </div>

                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {availableUsers
                      .filter((u) =>
                        String(u.name || "")
                          .toLowerCase()
                          .includes(memberSearch.toLowerCase()),
                      )
                      .map((u) => {
                        const uId = recordId(u);
                        const isChecked = members.includes(uId);
                        return (
                          <label
                            key={uId}
                            className="flex items-center space-x-2 rounded-lg p-1.5 hover:bg-slate-50 text-xs font-medium cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked)
                                  setMembers([...members, uId]);
                                else
                                  setMembers(members.filter((id) => id !== uId));
                              }}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span>{u.name}</span>
                            <span className="text-[10px] text-slate-400">
                              ({u.designation || "Employee"})
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className={labelClass}>Sprint Manager *</label>
              <select
                required
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className={inputClass}
              >
                <option value="">Select sprint manager</option>
                {selectedMemberRecords.map((m) => (
                  <option key={recordId(m)} value={recordId(m)}>
                    {m.name} ({m.designation || "Member"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Sprint Goal *</label>
              <textarea
                rows="2"
                required
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className={inputClass}
                placeholder="What is the objective of this sprint?"
              />
            </div>

            <div>
              <label className={labelClass}>
                Select Product Backlog Tasks ({selectedTaskIds.length} selected)
              </label>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-xl border border-slate-200 p-2">
                {availableBacklogTasks.map((task) => (
                  <label
                    key={task._id}
                    className="flex items-center space-x-2 rounded-lg p-1.5 hover:bg-slate-50 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTaskIds.includes(recordId(task))}
                      onChange={(e) => {
                        const tId = recordId(task);
                        if (e.target.checked)
                          setSelectedTaskIds([...selectedTaskIds, tId]);
                        else
                          setSelectedTaskIds(
                            selectedTaskIds.filter((id) => id !== tId),
                          );
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-mono font-bold text-blue-600">
                      {task.taskId}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {task.title}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {task.estimatedHours == null
                        ? "Est: Not set"
                        : `${task.estimatedHours} hrs`}
                    </span>
                  </label>
                ))}
                {availableBacklogTasks.length === 0 && (
                  <p className="px-2 py-3 text-slate-500 text-center">
                    No unscheduled backlog items in selected project(s).
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-slate-500">Team capacity</span>
                <p className="mt-1 font-bold">
                  {selectedMemberRecords.length && validHoursPerDay
                    ? `${availableCapacity}h`
                    : "Not configured"}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Planned hours</span>
                <p className="mt-1 font-bold">
                  {plannedTasks.some((task) => task.estimatedHours == null)
                    ? `${plannedHours}h + unset`
                    : `${plannedHours}h`}
                </p>
              </div>
            </div>
          </form>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 flex items-center justify-end gap-3 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-sprint-form"
            disabled={submitting}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {submitting ? "Planning Sprint…" : "Plan Sprint"}
          </button>
        </div>
      </div>
    </div>
  );
}
