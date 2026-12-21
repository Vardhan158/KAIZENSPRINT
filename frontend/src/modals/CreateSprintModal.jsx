import { useState, useEffect, useRef, useMemo } from "react";
import { Calendar, ChevronDown, Search, UsersRound, X } from "lucide-react";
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
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API_BASE}/users`, { headers })
        .then((r) => r.json())
        .catch(() => []),
      fetch(`${API_BASE}/settings`, { headers })
        .then((r) => r.json())
        .catch(() => null),
    ]).then(([uData, sData]) => {
      if (cancelled) return;
      const userList = Array.isArray(uData) ? uData : uData?.users || [];
      if (userList.length > 0) setFetchedUsers(userList);
      if (sData) setSettings(sData);
    });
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
  const [selectedProjectId, setSelectedProjectId] = useState(
    fixedProjectId || "",
  );
  const [managerId, setManagerId] = useState("");
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [goal, setGoal] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSelectOpen, setMemberSelectOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submitLock = useRef(false);

  // Automatically calculate working days from selected dates and configured organization workdays (inclusive of start and end)
  const workDaysConfig = settings?.workingDays?.workDays || [];
  const workingDays = useMemo(
    () => calculateWorkingDays(startDate, endDate, workDaysConfig),
    [startDate, endDate, workDaysConfig],
  );

  // Fetch hours per day from organization settings without hardcoded fallbacks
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
    (task) =>
      String(task.projectId?._id || task.projectId || "") ===
        String(selectedProjectId) &&
      !task.sprintId &&
      String(task.type || "").toLowerCase() !== "epic",
  );
  const plannedTasks = availableBacklogTasks.filter((task) =>
    selectedTaskIds.includes(recordId(task)),
  );
  const plannedHours = plannedTasks.reduce(
    (sum, task) => sum + (Number(task.estimatedHours) || 0),
    0,
  );
  const plannedStoryPoints = plannedTasks.reduce(
    (sum, task) => sum + (Number(task.storyPoints) || 0),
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
          : validHoursPerDay) *
          (Number(user.availabilityPercentage ?? 100) / 100),
      0,
    );
  const memberCapacityBreakdown = selectedMemberRecords.map((user) => {
    const memberId = recordId(user);
    const overlappingIds = new Set(
      sprints
        .filter(
          (sprint) =>
            String(sprint._id) !== "" &&
            ["planned", "planning", "active"].includes(
              String(sprint.status || "").toLowerCase(),
            ) &&
            String(sprint.endDate || "") >= startDate &&
            String(sprint.startDate || "") <= endDate,
        )
        .map(recordId),
    );
    const existingHours = (Array.isArray(tasks) ? tasks : []).reduce(
      (sum, task) => {
        const sprintId = recordId(task.sprintId);
        const assigneeIds = (task.assigneeIds || []).map(recordId);
        return overlappingIds.has(sprintId) &&
          assigneeIds.includes(memberId) &&
          String(task.status || "").toLowerCase() !== "done"
          ? sum +
              (Number(task.estimatedHours) || 0) /
                Math.max(assigneeIds.length, 1)
          : sum;
      },
      0,
    );
    const allocated =
      existingHours +
      plannedTasks.reduce((sum, task) => {
        const assigneeIds = (task.assigneeIds || []).map(recordId);
        return assigneeIds.includes(memberId)
          ? sum +
              (Number(task.estimatedHours) || 0) /
                Math.max(assigneeIds.length, 1)
          : sum;
      }, 0);
    const memberCapacity =
      workingDays *
      (Number(user.workingHoursPerDay) > 0
        ? Number(user.workingHoursPerDay)
        : validHoursPerDay) *
      (Number(user.availabilityPercentage ?? 100) / 100);
    return {
      name: user.name,
      allocated,
      existingHours,
      capacity: memberCapacity,
      exceeded: allocated > memberCapacity,
    };
  });
  const overallocationWarnings = memberCapacityBreakdown.filter(
    (item) => validHoursPerDay > 0 && item.exceeded,
  );
  const existingAllocatedHours = memberCapacityBreakdown.reduce(
    (sum, member) => sum + member.existingHours,
    0,
  );

  const duplicateSprint = Boolean(
    normalizeSprintName(name) &&
    sprints.some(
      (sprint) =>
        normalizeSprintName(sprint.name) === normalizeSprintName(name),
    ),
  );

  const selectedMembers = availableUsers.filter((user) =>
    members.includes(recordId(user)),
  );

  const dateError =
    !startDate || !endDate
      ? "Select both sprint dates."
      : endDate <= startDate
        ? "End date must be after the start date."
        : "";

  const formIsValid = Boolean(
    name.trim() &&
    goal.trim() &&
    !dateError &&
    !duplicateSprint &&
    members.every((memberId) => eligibleMemberIds.has(memberId)) &&
    Boolean(managerId) &&
    members.includes(managerId) &&
    (!projects.length || Boolean(selectedProjectId)),
  );

  const handleMemberToggle = (userId) => {
    const normalizedId = String(userId);
    if (members.includes(normalizedId)) {
      setMembers(members.filter((id) => id !== normalizedId));
    } else {
      setMembers([...members, normalizedId]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLock.current || submitting) return;
    setError("");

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
          projectId: selectedProjectId || undefined,
          managerId: managerId || undefined,
          taskIds: selectedTaskIds,
          capacityHours: availableCapacity,
          plannedStoryPoints: Number(plannedStoryPoints) || 0,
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
            <h3 className="text-xl font-bold text-[#0F172A]">
              Plan New Sprint
            </h3>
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
            {!fixedProjectId && projects.length > 0 && (
              <div>
                <label className={labelClass}>Project *</label>
                <select
                  required
                  value={selectedProjectId}
                  onChange={(event) => {
                    setSelectedProjectId(event.target.value);
                    setSelectedTaskIds([]);
                  }}
                  className={inputClass}
                >
                  <option value="">Select project</option>
                  {projects.map((project) => (
                    <option key={recordId(project)} value={recordId(project)}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {fixedProjectId && (
              <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                <strong>Project:</strong>{" "}
                {fixedProjectName ||
                  projects.find(
                    (item) => recordId(item) === String(fixedProjectId),
                  )?.name ||
                  "Selected project"}
              </div>
            )}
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
                <span className={labelClass}>Planned Story Pts</span>
                <div className="text-sm font-extrabold text-[#2563EB] pt-1">
                  {plannedStoryPoints} pts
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
                <span
                  className={
                    selectedMembers.length ? "text-slate-800" : "text-slate-400"
                  }
                >
                  {selectedMembers.length
                    ? `${selectedMembers.length} team member${selectedMembers.length === 1 ? "" : "s"} selected`
                    : "Select sprint team members (optional)..."}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-500 transition-transform ${memberSelectOpen ? "rotate-180" : ""}`}
                />
              </button>
              {memberSelectOpen && (
                <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="relative border-b border-slate-100 p-2">
                    <Search className="absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className={`${inputClass} pl-9`}
                      placeholder="Search name or email..."
                      aria-label="Search team members"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto p-1.5">
                    {availableUsers
                      .filter((user) =>
                        `${user.name || ""} ${user.email || ""} ${user.designation || ""}`
                          .toLowerCase()
                          .includes(memberSearch.trim().toLowerCase()),
                      )
                      .map((user) => {
                        const userId = recordId(user);
                        return (
                          <label
                            key={userId}
                            className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-blue-50/70"
                          >
                            <input
                              type="checkbox"
                              checked={members.includes(userId)}
                              onChange={() => handleMemberToggle(userId)}
                              className="rounded border-slate-300 text-[#2563EB] focus:ring-blue-100"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-slate-800">
                                {user.name || user.email}
                              </span>
                              <span className="block truncate text-xs text-slate-500">
                                {[user.designation, user.email]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    {availableUsers.length === 0 && (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        No active employees found.
                      </p>
                    )}
                    {availableUsers.length > 0 &&
                      !availableUsers.some((user) =>
                        `${user.name || ""} ${user.email || ""} ${user.designation || ""}`
                          .toLowerCase()
                          .includes(memberSearch.trim().toLowerCase()),
                      ) && (
                        <p className="px-3 py-4 text-center text-xs text-slate-500">
                          No employees match your search.
                        </p>
                      )}
                  </div>
                  {selectedMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-100 p-2">
                      {selectedMembers.map((user) => (
                        <span
                          key={recordId(user)}
                          className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-2.5 pr-1.5 text-[11px] font-medium text-blue-700"
                        >
                          {user.name || user.email}
                          <button
                            type="button"
                            onClick={() => handleMemberToggle(recordId(user))}
                            aria-label={`Remove ${user.name || user.email}`}
                            className="rounded-full p-0.5 hover:bg-blue-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className={labelClass}>Sprint Manager *</label>
              <select
                required
                value={managerId}
                onChange={(event) => {
                  setManagerId(event.target.value);
                  if (
                    event.target.value &&
                    !members.includes(event.target.value)
                  )
                    setMembers((current) => [...current, event.target.value]);
                }}
                className={inputClass}
              >
                <option value="">Select a sprint manager</option>
                {selectedMemberRecords.map((user) => (
                  <option key={recordId(user)} value={recordId(user)}>
                    {user.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className={labelClass}>Planned Backlog Work</span>
                <span className="text-[11px] text-slate-500">
                  {selectedTaskIds.length} selected
                </span>
              </div>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {availableBacklogTasks.map((task) => (
                  <label
                    key={recordId(task)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTaskIds.includes(recordId(task))}
                      onChange={(event) =>
                        setSelectedTaskIds((current) =>
                          event.target.checked
                            ? [...current, recordId(task)]
                            : current.filter((id) => id !== recordId(task)),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {task.taskId} · {task.title}
                    </span>
                    <span className="shrink-0 text-slate-500">
                      {task.estimatedHours == null
                        ? "Not set"
                        : `${task.estimatedHours}h`}{" "}
                      ·{" "}
                      {task.storyPoints == null
                        ? "Not set"
                        : `${task.storyPoints} SP`}
                    </span>
                  </label>
                ))}
                {selectedProjectId && !availableBacklogTasks.length && (
                  <p className="px-2 py-3 text-slate-500">
                    No unscheduled backlog items in this project.
                  </p>
                )}
                {!selectedProjectId && (
                  <p className="px-2 py-3 text-slate-500">
                    Select a project to view its backlog.
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-xs sm:grid-cols-5">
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
              <div>
                <span className="text-slate-500">Planned points</span>
                <p className="mt-1 font-bold">{plannedStoryPoints} SP</p>
              </div>
              <div>
                <span className="text-slate-500">Remaining capacity</span>
                <p className="mt-1 font-bold">
                  {selectedMemberRecords.length && validHoursPerDay
                    ? `${availableCapacity - plannedHours - existingAllocatedHours}h`
                    : "Not configured"}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Utilization</span>
                <p className="mt-1 font-bold">
                  {selectedMemberRecords.length &&
                  validHoursPerDay &&
                  availableCapacity > 0
                    ? `${(((plannedHours + existingAllocatedHours) / availableCapacity) * 100).toFixed(1)}%`
                    : "Not configured"}
                </p>
              </div>
            </div>
            {overallocationWarnings.length > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                Overallocation warning:{" "}
                {overallocationWarnings
                  .map(
                    (item) =>
                      `${item.name} (${item.allocated}h / ${item.capacity}h)`,
                  )
                  .join(", ")}{" "}
                including overlapping sprint allocations.
              </div>
            )}

            <div>
              <label className={labelClass}>Sprint Goal *</label>
              <textarea
                rows={2}
                required
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className={inputClass}
                placeholder="What should this sprint deliver?"
              />
            </div>
          </form>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 flex items-center justify-end gap-3 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-sprint-form"
            disabled={!formIsValid || submitting}
            className="rounded-xl bg-[#2563EB] hover:bg-indigo-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Planning..." : "Plan Sprint"}
          </button>
        </div>
      </div>
    </div>
  );
}
