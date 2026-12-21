import { useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import toast from "../utils/toast";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000/api";
const labelClass =
  "block text-xs font-semibold text-[#475569] uppercase tracking-wide mb-1.5";
const inputClass =
  "w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white p-3 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-slate-900/10 transition-all";

export default function CreateBugModal({
  projects = [],
  tasks = [],
  sprints = [],
  users = [],
  currentUser,
  token,
  onClose,
  onCreated,
}) {
  const isAdmin = String(currentUser?.role || "").toLowerCase() === "admin";
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?._id || "");
  const [taskId, setTaskId] = useState("");
  const [storyId, setStoryId] = useState("");
  const [epicId, setEpicId] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [description, setDescription] = useState("");
  const [stepsToReproduce, setStepsToReproduce] = useState("");
  const [expectedResult, setExpectedResult] = useState("");
  const [actualResult, setActualResult] = useState("");
  const [severity, setSeverity] = useState("Major");
  const [priority, setPriority] = useState("High");
  const [targetResolutionDate, setTargetResolutionDate] = useState("");
  const [environment, setEnvironment] = useState("Testing");
  const [assignedTo, setAssignedTo] = useState("");
  const [qaReviewer, setQaReviewer] = useState("");
  const [evidence, setEvidence] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const projectTasks = tasks.filter(
    (task) =>
      String(task.projectId?._id || task.projectId || "") === String(projectId),
  );
  const project = projects.find(
    (item) => String(item._id) === String(projectId),
  );
  const projectTeamIds = new Set([
    ...(project?.members || []).map((member) => String(member?._id || member)),
    ...(project?.lead ? [String(project.lead?._id || project.lead)] : []),
  ]);
  const projectUsers = users.filter(
    (user) =>
      String(user.role).toLowerCase() === "employee" &&
      (!projectTeamIds.size || projectTeamIds.has(String(user._id))),
  );
  const projectSprints = sprints.filter((sprint) =>
    [sprint.projectId, ...(sprint.projectIds || [])]
      .map((value) => String(value?._id || value || ""))
      .includes(String(projectId)),
  );
  const stories = projectTasks.filter(
    (task) => String(task.type || "").toLowerCase() === "story",
  );
  const epics = projectTasks.filter(
    (task) => String(task.type || "").toLowerCase() === "epic",
  );
  const sprintOptions = projectSprints;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!title.trim() || !description.trim() || !stepsToReproduce.trim()) {
      const msg =
        "Complete all required fields (Bug Title, Description, Steps).";
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      const body = new FormData();
      Object.entries({
        title: title.trim(),
        projectId,
        taskId: taskId || "",
        storyId: storyId || "",
        epicId: epicId || "",
        sprintId: sprintId || "",
        description: description.trim(),
        stepsToReproduce: stepsToReproduce.trim(),
        expectedResult: expectedResult.trim(),
        actualResult: actualResult.trim(),
        severity,
        priority,
        environment,
        assignedTo,
        qaReviewer,
        targetResolutionDate,
      }).forEach(([key, value]) => body.append(key, value));
      if (evidence) body.append("evidence", evidence);
      const res = await fetch(`${API_BASE}/bugs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = await res.json();

      if (res.ok) {
        toast.success("Bug reported successfully!");
        await onCreated();
        onClose();
      } else {
        const msg = data.error || "Failed to report bug.";
        setError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Network error while reporting bug. Please try again.";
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
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-xl font-bold text-[#0F172A]">
              Report Defect / Bug
            </h3>
            <p className="text-xs text-[#475569]">
              Bug ID generated automatically. Admin triages and assigns
              developers.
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
            id="create-bug-form"
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label>
                  <span className={labelClass}>Bug Title *</span>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className={inputClass}
                    placeholder="e.g. 500 error on patient registration submission"
                  />
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Project *</span>
                  <select
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      setTaskId("");
                      setStoryId("");
                      setEpicId("");
                      setSprintId("");
                    }}
                    className={inputClass}
                  >
                    {projects.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name} ({p.key})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label>
                  <span className={labelClass}>Target resolution date</span>
                  <input
                    type="date"
                    value={targetResolutionDate}
                    onChange={(event) =>
                      setTargetResolutionDate(event.target.value)
                    }
                    className={inputClass}
                  />
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Related Task (Optional)</span>
                  <select
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">None</option>
                    {projectTasks.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.taskId || "Task"}: {t.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Related User Story</span>
                  <select
                    value={storyId}
                    onChange={(e) => setStoryId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">None</option>
                    {stories.map((story) => (
                      <option key={story._id} value={story._id}>
                        {story.taskId}: {story.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Parent Epic</span>
                  <select
                    value={epicId}
                    onChange={(e) => setEpicId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Infer from related work</option>
                    {epics.map((epic) => (
                      <option key={epic._id} value={epic._id}>
                        {epic.epicCode || epic.taskId}: {epic.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Sprint</span>
                  <select
                    value={sprintId}
                    onChange={(e) => setSprintId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">No sprint</option>
                    {sprintOptions.map((sprint) => (
                      <option
                        key={sprint._id || sprint}
                        value={sprint._id || sprint}
                      >
                        {sprint.name || sprint.sprintId || "Sprint"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {isAdmin && (
                <div>
                  <label>
                    <span className={labelClass}>Assigned Developer</span>
                    <select
                      value={assignedTo}
                      onChange={(e) => setAssignedTo(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Unassigned</option>
                      {projectUsers.map((u) => (
                        <option key={u._id} value={u._id}>
                          {u.name} {u.designation ? `(${u.designation})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {isAdmin && (
                <div>
                  <label>
                    <span className={labelClass}>QA Reviewer</span>
                    <select
                      value={qaReviewer}
                      onChange={(e) => setQaReviewer(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Unassigned</option>
                      {projectUsers.map((user) => (
                        <option key={user._id} value={user._id}>
                          {user.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            <div>
              <label>
                <span className={labelClass}>Description *</span>
                <textarea
                  rows="2"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={inputClass}
                  placeholder="Overview of defect behavior..."
                />
              </label>
            </div>

            <div>
              <label>
                <span className={labelClass}>Steps to Reproduce *</span>
                <textarea
                  rows="2"
                  required
                  value={stepsToReproduce}
                  onChange={(e) => setStepsToReproduce(e.target.value)}
                  className={inputClass}
                  placeholder="1. Go to page... 2. Click button..."
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label>
                  <span className={labelClass}>Priority</span>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className={inputClass}
                  >
                    <option>Low</option>
                    <option>Medium</option>
                    <option>High</option>
                    <option>Critical</option>
                    <option>Urgent</option>
                  </select>
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Expected Result *</span>
                  <textarea
                    rows="2"
                    required
                    value={expectedResult}
                    onChange={(e) => setExpectedResult(e.target.value)}
                    className={inputClass}
                    placeholder="Form successfully submits..."
                  />
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Actual Result *</span>
                  <textarea
                    rows="2"
                    required
                    value={actualResult}
                    onChange={(e) => setActualResult(e.target.value)}
                    className={inputClass}
                    placeholder="Throws 500 internal server error..."
                  />
                </label>
              </div>
            </div>

            <div>
              <label>
                <span className={labelClass}>Evidence attachment</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm,.pdf,.txt,.zip,.doc,.docx"
                  onChange={(event) =>
                    setEvidence(event.target.files?.[0] || null)
                  }
                  className={inputClass}
                />
                <span className="mt-1 block text-[10px] text-slate-500">
                  {evidence?.name ||
                    "Screenshot, video or supporting document (optional)"}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label>
                  <span className={labelClass}>Severity</span>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className={inputClass}
                  >
                    <option value="Minor">Minor</option>
                    <option value="Major">Major</option>
                    <option value="Critical">Critical</option>
                    <option value="Blocker">Blocker</option>
                  </select>
                </label>
              </div>
              <div>
                <label>
                  <span className={labelClass}>Environment</span>
                  <select
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    className={inputClass}
                  >
                    <option value="Development">Development</option>
                    <option value="Testing">Testing</option>
                    <option value="Production">Production</option>
                  </select>
                </label>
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
            form="create-bug-form"
            disabled={submitting}
            className="flex items-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition cursor-pointer shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>{submitting ? "Reporting Defect…" : "Report Defect"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
