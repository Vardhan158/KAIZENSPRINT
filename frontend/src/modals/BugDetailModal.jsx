import { useMemo, useState } from "react";
import { X, Paperclip, Clock3, History, ShieldCheck } from "lucide-react";
import toast from "../utils/toast";
import { API_BASE } from "../config/api";

const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const roleId = (value) => String(value?._id || value || "");

export default function BugDetailModal({
  bug,
  bugs = [],
  projects = [],
  tasks = [],
  sprints = [],
  users = [],
  currentUser,
  token,
  onClose,
  onUpdated,
}) {
  const isAdmin = String(currentUser?.role || "").toLowerCase() === "admin";
  const userId = String(currentUser?.id || currentUser?._id || "");
  const isDeveloper = roleId(bug.assignedTo) === userId;
  const isQa = roleId(bug.qaReviewer) === userId;
  const canWork = isAdmin || isDeveloper || isQa;
  const [draft, setDraft] = useState({
    title: bug.title || "",
    description: bug.description || "",
    stepsToReproduce: bug.stepsToReproduce || "",
    expectedResult: bug.expectedResult || "",
    actualResult: bug.actualResult || "",
    severity: bug.severity || "Major",
    priority: bug.priority || "Medium",
    environment: bug.environment || "Testing",
    taskId: roleId(bug.taskId),
    storyId: roleId(bug.storyId),
    epicId: roleId(bug.epicId),
    sprintId: roleId(bug.sprintId),
    assignedTo: roleId(bug.assignedTo),
    qaReviewer: roleId(bug.qaReviewer),
  });
  const [workflowStatus, setWorkflowStatus] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState(
    bug.resolutionNotes || "",
  );
  const [dispositionReason, setDispositionReason] = useState(
    bug.dispositionReason || "",
  );
  const [duplicateOf, setDuplicateOf] = useState(roleId(bug.duplicateOf));
  const [retestResult, setRetestResult] = useState(
    bug.retestResult || "Not tested",
  );
  const [retestNotes, setRetestNotes] = useState(bug.retestNotes || "");
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [evidence, setEvidence] = useState(null);
  const [saving, setSaving] = useState(false);
  const bugProjectId = roleId(bug.projectId);
  const projectTasks = tasks.filter(
    (task) => roleId(task.projectId) === bugProjectId,
  );
  const projectSprints = sprints.filter((sprint) =>
    [sprint.projectId, ...(sprint.projectIds || [])]
      .map(roleId)
      .includes(bugProjectId),
  );
  const currentStatus = bug.workflowStatus || "Open";
  const allowedStatuses = useMemo(() => {
    if (isAdmin)
      return (
        {
          Open: ["Assigned", "Rejected", "Duplicate"],
          Reported: ["Triaged", "Assigned", "Rejected", "Duplicate"],
          Triaged: ["Assigned", "Rejected", "Duplicate"],
          Assigned: ["In Progress", "Reopened"],
          "In Progress": ["Resolved"],
          Resolved: ["Retesting"],
          Retesting: ["Verified", "Reopened"],
          Verified: ["Closed", "Reopened"],
          Closed: ["Reopened"],
          Reopened: ["In Progress"],
          Rejected: ["Reopened"],
          Duplicate: ["Reopened"],
        }[currentStatus] || []
      );
    if (isDeveloper)
      return (
        {
          Assigned: ["In Progress"],
          "In Progress": ["Resolved"],
          Closed: ["Reopened"],
          Reopened: ["In Progress"],
        }[currentStatus] || []
      );
    if (isQa)
      return (
        {
          Resolved: ["Retesting"],
          Retesting: ["Verified", "Reopened"],
          Verified: ["Closed"],
          Closed: ["Reopened"],
        }[currentStatus] || []
      );
    return [];
  }, [currentStatus, isAdmin, isDeveloper, isQa]);

  const submit = async (event, extras = {}) => {
    event?.preventDefault?.();
    if (saving) return;
    setSaving(true);
    try {
      const body = new FormData();
      if (isAdmin)
        Object.entries(draft).forEach(([key, value]) =>
          body.append(key, value),
        );
      if (resolutionNotes) body.append("resolutionNotes", resolutionNotes);
      if (dispositionReason)
        body.append("dispositionReason", dispositionReason);
      if (duplicateOf) body.append("duplicateOf", duplicateOf);
      if (retestResult !== "Not tested" || extras.workflowStatus) {
        body.append("retestResult", retestResult);
        body.append("retestNotes", retestNotes);
      }
      if (hours) body.append("hours", hours);
      if (note) body.append("note", note);
      if (evidence) body.append("evidence", evidence);
      if (extras.workflowStatus)
        body.append("workflowStatus", extras.workflowStatus);
      const response = await fetch(`${API_BASE}/bugs/${bug._id}/work`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(payload.error || "Unable to update bug.");
      toast.success("Bug updated.");
      setEvidence(null);
      setHours("");
      setNote("");
      setWorkflowStatus("");
      await onUpdated?.();
      onClose();
    } catch (error) {
      toast.error(error.message || "Unable to update bug.");
    } finally {
      setSaving(false);
    }
  };

  const removeAttachment = async (attachment) => {
    const response = await fetch(
      `${API_BASE}/bugs/${bug._id}/attachments/${attachment._id}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) return toast.error("Unable to remove evidence.");
    await onUpdated?.();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="bug-detail-title"
        className="my-4 flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between border-b border-slate-200 p-5">
          <div>
            <p className="font-mono text-xs font-bold text-rose-700">
              {bug.bugId} · {currentStatus}
            </p>
            <h2
              id="bug-detail-title"
              className="mt-1 text-xl font-bold text-slate-900"
            >
              {bug.title}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Reported by {bug.reportedBy?.name || "Unknown"} ·{" "}
              {bug.projectId?.name || "Project"} ·{" "}
              {bug.createdAt
                ? new Date(bug.createdAt).toLocaleDateString()
                : "Date unavailable"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            aria-label="Close bug details"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="grid gap-5 overflow-y-auto p-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-4">
            <section className="grid gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
              <div>
                <strong>Severity</strong>
                <p className="mt-1">{bug.severity}</p>
              </div>
              <div>
                <strong>Priority</strong>
                <p className="mt-1">{bug.priority || "Not set"}</p>
              </div>
              <div>
                <strong>Environment</strong>
                <p className="mt-1">{bug.environment}</p>
              </div>
              <div>
                <strong>Sprint</strong>
                <p className="mt-1">{bug.sprintId?.name || "Not assigned"}</p>
              </div>
              <div>
                <strong>User story</strong>
                <p className="mt-1">
                  {bug.storyId
                    ? `${bug.storyId.taskId}: ${bug.storyId.title}`
                    : "Not linked"}
                </p>
              </div>
              <div>
                <strong>Task</strong>
                <p className="mt-1">
                  {bug.taskId
                    ? `${bug.taskId.taskId}: ${bug.taskId.title}`
                    : "Not linked"}
                </p>
              </div>
              <div>
                <strong>Parent epic</strong>
                <p className="mt-1">
                  {bug.epicId
                    ? `${bug.epicId.epicCode || bug.epicId.taskId}: ${bug.epicId.title}`
                    : "Not linked"}
                </p>
              </div>
              <div>
                <strong>Developer / QA</strong>
                <p className="mt-1">
                  {bug.assignedTo?.name || "Unassigned"} /{" "}
                  {bug.qaReviewer?.name || "Unassigned"}
                </p>
              </div>
            </section>
            <section className="space-y-3 rounded-xl border border-slate-200 p-4 text-xs">
              <h3 className="font-bold text-slate-900">
                Reproduction and results
              </h3>
              <div>
                <strong>Description</strong>
                <p className="mt-1 whitespace-pre-wrap text-slate-600">
                  {bug.description || "Not provided"}
                </p>
              </div>
              <div>
                <strong>Steps</strong>
                <p className="mt-1 whitespace-pre-wrap text-slate-600">
                  {bug.stepsToReproduce || "Not provided"}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <strong>Expected</strong>
                  <p className="mt-1 whitespace-pre-wrap text-slate-600">
                    {bug.expectedResult || "Not provided"}
                  </p>
                </div>
                <div>
                  <strong>Actual</strong>
                  <p className="mt-1 whitespace-pre-wrap text-slate-600">
                    {bug.actualResult || "Not provided"}
                  </p>
                </div>
              </div>
              <div>
                <strong>Resolution</strong>
                <p className="mt-1 whitespace-pre-wrap text-slate-600">
                  {bug.resolutionNotes || "Not resolved"}
                </p>
              </div>
              <div>
                <strong>Retest</strong>
                <p className="mt-1 text-slate-600">
                  {bug.retestResult || "Not tested"}{" "}
                  {bug.retestNotes ? `· ${bug.retestNotes}` : ""}
                </p>
              </div>
              {bug.dispositionReason && (
                <p>
                  <strong>Disposition:</strong> {bug.dispositionReason}
                </p>
              )}
            </section>
            <section className="rounded-xl border border-slate-200 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-bold">
                <Paperclip className="h-3.5 w-3.5" />
                Evidence
              </h3>
              {bug.attachments?.map((file) => (
                <div
                  key={file._id}
                  className="flex items-center justify-between gap-2 border-t py-2 text-xs"
                >
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-blue-700 hover:underline"
                  >
                    {file.name || "Evidence"}
                  </a>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => removeAttachment(file)}
                      className="text-rose-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {!bug.attachments?.length && (
                <p className="text-xs text-slate-500">No evidence attached.</p>
              )}
            </section>
            <section className="rounded-xl border border-slate-200 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-bold">
                <Clock3 className="h-3.5 w-3.5" />
                Bug time logs ·{" "}
                {(bug.timeLogs || []).reduce(
                  (sum, item) => sum + (Number(item.hours) || 0),
                  0,
                )}
                h
              </h3>
              {bug.timeLogs?.map((item, index) => (
                <p key={item._id || index} className="border-t py-2 text-xs">
                  {item.author?.name || "Employee"} · {item.hours}h ·{" "}
                  {item.note || "No note"}
                </p>
              ))}
            </section>
            <section className="rounded-xl border border-slate-200 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-bold">
                <History className="h-3.5 w-3.5" />
                Bug history
              </h3>
              {(bug.history || [])
                .slice()
                .reverse()
                .map((item, index) => (
                  <p
                    key={index}
                    className="border-t py-2 text-xs text-slate-600"
                  >
                    {item.action}: {item.details} ·{" "}
                    {item.createdAt
                      ? new Date(item.createdAt).toLocaleString()
                      : ""}
                  </p>
                ))}
              {!bug.history?.length && (
                <p className="text-xs text-slate-500">No history entries.</p>
              )}
            </section>
          </div>
          <div className="space-y-4">
            {isAdmin && (
              <form
                onSubmit={(event) => submit(event, { close: true })}
                className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/30 p-4"
              >
                <h3 className="text-xs font-bold text-slate-900">Edit bug</h3>
                <input
                  className={inputClass}
                  value={draft.title}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                  placeholder="Bug title"
                />
                <textarea
                  className={inputClass}
                  rows="2"
                  value={draft.description}
                  onChange={(event) =>
                    setDraft({ ...draft, description: event.target.value })
                  }
                  placeholder="Description"
                />
                <textarea
                  className={inputClass}
                  rows="2"
                  value={draft.stepsToReproduce}
                  onChange={(event) =>
                    setDraft({ ...draft, stepsToReproduce: event.target.value })
                  }
                  placeholder="Steps to reproduce"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className={inputClass}
                    value={draft.severity}
                    onChange={(event) =>
                      setDraft({ ...draft, severity: event.target.value })
                    }
                  >
                    {["Minor", "Major", "Critical", "Blocker"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <select
                    className={inputClass}
                    value={draft.priority}
                    onChange={(event) =>
                      setDraft({ ...draft, priority: event.target.value })
                    }
                  >
                    {["Low", "Medium", "High", "Critical", "Urgent"].map(
                      (value) => (
                        <option key={value}>{value}</option>
                      ),
                    )}
                  </select>
                </div>
                <select
                  className={inputClass}
                  value={draft.environment}
                  onChange={(event) =>
                    setDraft({ ...draft, environment: event.target.value })
                  }
                >
                  {["Development", "Testing", "Production"].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className={inputClass}
                    value={draft.assignedTo}
                    onChange={(event) =>
                      setDraft({ ...draft, assignedTo: event.target.value })
                    }
                  >
                    <option value="">Developer: unassigned</option>
                    {users
                      .filter(
                        (user) =>
                          String(user.role).toLowerCase() === "employee",
                      )
                      .map((user) => (
                        <option key={user._id} value={user._id}>
                          {user.name}
                        </option>
                      ))}
                  </select>
                  <select
                    className={inputClass}
                    value={draft.qaReviewer}
                    onChange={(event) =>
                      setDraft({ ...draft, qaReviewer: event.target.value })
                    }
                  >
                    <option value="">QA: unassigned</option>
                    {users
                      .filter(
                        (user) =>
                          String(user.role).toLowerCase() === "employee",
                      )
                      .map((user) => (
                        <option key={user._id} value={user._id}>
                          {user.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className={inputClass}
                    value={draft.storyId}
                    onChange={(event) =>
                      setDraft({ ...draft, storyId: event.target.value })
                    }
                  >
                    <option value="">No user story</option>
                    {projectTasks
                      .filter((task) => task.type === "story")
                      .map((task) => (
                        <option key={task._id} value={task._id}>
                          {task.taskId}: {task.title}
                        </option>
                      ))}
                  </select>
                  <select
                    className={inputClass}
                    value={draft.taskId}
                    onChange={(event) =>
                      setDraft({ ...draft, taskId: event.target.value })
                    }
                  >
                    <option value="">No task</option>
                    {projectTasks.map((task) => (
                      <option key={task._id} value={task._id}>
                        {task.taskId}: {task.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className={inputClass}
                    value={draft.epicId}
                    onChange={(event) =>
                      setDraft({ ...draft, epicId: event.target.value })
                    }
                  >
                    <option value="">No epic</option>
                    {projectTasks
                      .filter((task) => task.type === "epic")
                      .map((task) => (
                        <option key={task._id} value={task._id}>
                          {task.epicCode || task.taskId}: {task.title}
                        </option>
                      ))}
                  </select>
                  <select
                    className={inputClass}
                    value={draft.sprintId}
                    onChange={(event) =>
                      setDraft({ ...draft, sprintId: event.target.value })
                    }
                  >
                    <option value="">No sprint</option>
                    {projectSprints.map((sprint) => (
                      <option key={sprint._id} value={sprint._id}>
                        {sprint.name}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  className={inputClass}
                  rows="2"
                  value={draft.expectedResult}
                  onChange={(event) =>
                    setDraft({ ...draft, expectedResult: event.target.value })
                  }
                  placeholder="Expected result"
                />
                <textarea
                  className={inputClass}
                  rows="2"
                  value={draft.actualResult}
                  onChange={(event) =>
                    setDraft({ ...draft, actualResult: event.target.value })
                  }
                  placeholder="Actual result"
                />
                <button
                  disabled={saving}
                  className="w-full rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Save bug details and assignments
                </button>
              </form>
            )}
            {canWork && (
              <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="flex items-center gap-2 text-xs font-bold">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Workflow and QA
                </h3>
                {allowedStatuses.length > 0 && (
                  <>
                    <select
                      className={inputClass}
                      value={workflowStatus}
                      onChange={(event) =>
                        setWorkflowStatus(event.target.value)
                      }
                    >
                      <option value="">Select next status</option>
                      {allowedStatuses.map((status) => (
                        <option key={status}>{status}</option>
                      ))}
                    </select>
                    {(workflowStatus === "Resolved" ||
                      currentStatus === "In Progress") && (
                      <textarea
                        className={inputClass}
                        rows="2"
                        value={resolutionNotes}
                        onChange={(event) =>
                          setResolutionNotes(event.target.value)
                        }
                        placeholder="Resolution details (required)"
                      />
                    )}
                    {(workflowStatus === "Verified" ||
                      (workflowStatus === "Reopened" &&
                        currentStatus === "Retesting") ||
                      currentStatus === "Retesting") && (
                      <>
                        <select
                          className={inputClass}
                          value={retestResult}
                          onChange={(event) =>
                            setRetestResult(event.target.value)
                          }
                        >
                          <option>Not tested</option>
                          <option>Passed</option>
                          <option>Failed</option>
                        </select>
                        <textarea
                          className={inputClass}
                          rows="2"
                          value={retestNotes}
                          onChange={(event) =>
                            setRetestNotes(event.target.value)
                          }
                          placeholder="Retest result and notes"
                        />
                      </>
                    )}
                    {(workflowStatus === "Rejected" ||
                      workflowStatus === "Duplicate") && (
                      <>
                        <textarea
                          className={inputClass}
                          rows="2"
                          value={dispositionReason}
                          onChange={(event) =>
                            setDispositionReason(event.target.value)
                          }
                          placeholder="Reason (required)"
                        />
                        {workflowStatus === "Duplicate" && (
                          <select
                            className={inputClass}
                            value={duplicateOf}
                            onChange={(event) =>
                              setDuplicateOf(event.target.value)
                            }
                          >
                            <option value="">Select original bug</option>
                            {bugs
                              .filter((item) => item._id !== bug._id)
                              .map((item) => (
                                <option key={item._id} value={item._id}>
                                  {item.bugId}: {item.title}
                                </option>
                              ))}
                          </select>
                        )}
                      </>
                    )}
                  </>
                )}
                <label className="block text-[10px] font-semibold text-slate-600">
                  Attach evidence
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/webm,.pdf,.txt,.zip,.doc,.docx"
                    className={`${inputClass} mt-1`}
                    onChange={(event) =>
                      setEvidence(event.target.files?.[0] || null)
                    }
                  />
                </label>
                <div className="grid grid-cols-[90px_1fr] gap-2">
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.25"
                    value={hours}
                    onChange={(event) => setHours(event.target.value)}
                    placeholder="Hours"
                  />
                  <input
                    className={inputClass}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Work note"
                  />
                </div>
                <button
                  type="button"
                  disabled={
                    saving ||
                    (!workflowStatus &&
                      !evidence &&
                      !hours &&
                      retestResult === (bug.retestResult || "Not tested"))
                  }
                  onClick={(event) =>
                    submit(event, {
                      workflowStatus: workflowStatus || undefined,
                    })
                  }
                  className="w-full rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {saving
                    ? "Saving…"
                    : workflowStatus
                      ? `Save and move to ${workflowStatus}`
                      : "Save QA result / evidence / time"}
                </button>
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
