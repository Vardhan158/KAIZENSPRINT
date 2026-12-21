import { useState } from "react";
import { Calendar, Pencil } from "lucide-react";
import toast from "../utils/toast";

const API_BASE =
  import.meta.env.VITE_API_BASE || "https://kaizensprint.onrender.com/api";
const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";

const normalizeSprintName = (value) =>
  String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const duplicateSprintMessage =
  "A sprint with this name already exists in this project.";

export default function EditSprintModal({
  sprint,
  users = [],
  sprints = [],
  tasks = [],
  token,
  onClose,
  onUpdated,
}) {
  const [name, setName] = useState(sprint?.name || "");
  const [goal, setGoal] = useState(sprint?.goal || "");
  const [startDate, setStartDate] = useState(
    sprint?.startDate
      ? String(sprint.startDate).slice(0, 10)
      : new Date().toISOString().split("T")[0],
  );
  const [endDate, setEndDate] = useState(
    sprint?.endDate
      ? String(sprint.endDate).slice(0, 10)
      : new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0],
  );
  const [members, setMembers] = useState(
    (sprint?.members || []).map((m) => m._id || m),
  );
  const [managerId, setManagerId] = useState(
    String(sprint?.managerId?._id || sprint?.managerId || ""),
  );
  const [taskIds, setTaskIds] = useState(
    tasks
      .filter(
        (task) =>
          String(task.sprintId?._id || task.sprintId || "") ===
          String(sprint?._id),
      )
      .map((task) => String(task._id)),
  );
  const [description, setDescription] = useState(sprint?.description || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const duplicateSprint = Boolean(
    normalizeSprintName(name) &&
    sprints.some(
      (item) =>
        String(item._id) !== String(sprint?._id) &&
        String(item.projectId?._id || item.projectId) ===
          String(sprint?.projectId?._id || sprint?.projectId) &&
        normalizeSprintName(item.name) === normalizeSprintName(name),
    ),
  );

  const projectIds = new Set(
    [
      ...(sprint?.projectIds || []).map((id) => String(id?._id || id)),
      String(sprint?.projectId?._id || sprint?.projectId || ""),
    ].filter(Boolean),
  );
  const availableTasks = tasks.filter(
    (task) =>
      projectIds.has(String(task.projectId?._id || task.projectId || "")) &&
      (!task.sprintId ||
        String(task.sprintId?._id || task.sprintId) === String(sprint?._id)) &&
      String(task.type || "").toLowerCase() !== "epic",
  );

  const handleMemberToggle = (userId) => {
    if (members.includes(userId)) {
      setMembers(members.filter((id) => id !== userId));
    } else {
      setMembers([...members, userId]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!name.trim() || !goal.trim()) {
      const msg = "Complete all required fields (Sprint Name, Sprint Goal).";
      setError(msg);
      toast.warning(msg);
      return;
    }
    if (duplicateSprint) {
      setError(duplicateSprintMessage);
      toast.warning(duplicateSprintMessage);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/sprints/${sprint._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          goal: goal.trim(),
          startDate,
          endDate,
          members,
          managerId: managerId || null,
          taskIds,
          description: description.trim(),
        }),
      });
      const data = await res.json();

      if (res.ok) {
        toast.success(
          "Sprint updated successfully!",
          "Changes persisted securely.",
        );
        if (onUpdated) onUpdated();
        onClose();
      } else {
        const msg = data.error || "Failed to update sprint.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while updating sprint. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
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
              Edit Sprint ({sprint?.sprintId})
            </h3>
            <p className="text-xs text-[#475569]">
              Update sprint goals, dates and capacity parameters.
            </p>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <form
            id="edit-sprint-form"
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            <div>
              <label>
                <span className={labelClass}>Sprint Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputClass}
                  placeholder="e.g. Sprint 2: Patient Portal API"
                />
                {duplicateSprint && (
                  <span
                    className="mt-1.5 block text-xs font-medium text-rose-600"
                    role="alert"
                  >
                    {duplicateSprintMessage}
                  </span>
                )}
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>Sprint Goal *</span>
                <input
                  type="text"
                  required
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  className={inputClass}
                  placeholder="Deliver secure OAuth login & patient registration flow."
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label>
                  <span className={labelClass}>Start Date *</span>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>End Date *</span>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <span className={labelClass}>Planned Backlog Work</span>
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {availableTasks.map((task) => (
                  <label
                    key={task._id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={taskIds.includes(String(task._id))}
                      onChange={(event) =>
                        setTaskIds((current) =>
                          event.target.checked
                            ? [...current, String(task._id)]
                            : current.filter((id) => id !== String(task._id)),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {task.taskId} · {task.title}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {task.estimatedHours == null
                        ? "Not set"
                        : `${task.estimatedHours}h`}{" "}
                      · {Number(task.storyPoints) || 0} SP
                    </span>
                  </label>
                ))}
                {!availableTasks.length && (
                  <p className="py-2 text-xs text-slate-500">
                    No eligible project backlog work found.
                  </p>
                )}
              </div>
            </div>

            <div>
              <label>
                <span className={labelClass}>Sprint Manager *</span>
                <select
                  required
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select a sprint manager</option>
                  {users
                    .filter(
                      (user) =>
                        String(user.role).toLowerCase() === "employee" &&
                        members.map(String).includes(String(user._id)),
                    )
                    .map((user) => (
                      <option key={user._id} value={user._id}>
                        {user.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div>
              <span className={labelClass}>
                Sprint Members (Select Employees)
              </span>
              <div className="rounded-xl border border-slate-300 bg-slate-50/50 p-3 max-h-36 overflow-y-auto grid grid-cols-2 gap-2">
                {users
                  .filter((u) => u.role === "employee")
                  .map((u) => (
                    <label
                      key={u._id}
                      className="flex items-center space-x-2 text-xs font-medium text-[#0F172A] cursor-pointer hover:text-[#2563EB]"
                    >
                      <input
                        type="checkbox"
                        checked={members.includes(u._id)}
                        onChange={() => handleMemberToggle(u._id)}
                        className="rounded border-slate-300 text-[#2563EB] focus:ring-0"
                      />
                      <span className="truncate">{u.name}</span>
                    </label>
                  ))}
              </div>
            </div>
          </form>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 md:p-8 pt-4 border-t border-slate-200 shrink-0 bg-white flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="edit-sprint-form"
            disabled={submitting || duplicateSprint}
            className="flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition cursor-pointer shadow-sm"
          >
            <Pencil className="h-4 w-4" />
            <span>
              {submitting ? "Saving Changes…" : "Save Sprint Changes"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
