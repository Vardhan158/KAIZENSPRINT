import { useState } from "react";
import { CheckCircle2, AlertTriangle, CheckSquare, Clock } from "lucide-react";

export default function CompleteSprintModal({
  sprint,
  tasks = [],
  destinationSprints = [],
  unresolvedBugs = [],
  loading = false,
  onConfirm,
  onClose,
}) {
  const [destination, setDestination] = useState("");
  const [review, setReview] = useState({
    notes: "",
    goalAchievement: "not_recorded",
    wentWell: "",
    needsImprovement: "",
    actionItems: "",
  });
  const completedTasks = tasks.filter((t) => t.status === "done");
  const pendingTasks = tasks.filter((t) => t.status !== "done");
  const completedPoints = completedTasks.reduce(
    (sum, t) => sum + (Number(t.storyPoints) || 0),
    0,
  );
  const totalPoints = tasks.reduce(
    (sum, t) => sum + (Number(t.storyPoints) || 0),
    0,
  );
  const estimatedHours = tasks.reduce(
    (sum, task) => sum + (Number(task.estimatedHours) || 0),
    0,
  );
  const actualHours = tasks.reduce(
    (sum, task) =>
      sum +
      (task.workLogs || []).reduce(
        (total, log) => total + (Number(log.hours) || 0),
        0,
      ),
    0,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm animate-fadeIn font-sans">
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 md:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex items-start space-x-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
            <CheckCircle2 className="h-7 w-7" />
          </span>
          <div className="space-y-1">
            <h3 className="text-xl font-extrabold text-[#0F172A] tracking-tight">
              Complete Sprint: {sprint?.name}
            </h3>
            <p className="text-xs text-[#475569]">
              Review sprint achievements before final closure.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border p-3">
            <span className="text-slate-500">Estimated / actual hours</span>
            <strong className="mt-1 block">
              {estimatedHours.toFixed(1)}h / {actualHours.toFixed(1)}h
            </strong>
          </div>
          <div className="rounded-xl border p-3">
            <span className="text-slate-500">Unresolved bugs</span>
            <strong className="mt-1 block">{unresolvedBugs.length}</strong>
          </div>
        </div>
        {(sprint?.plannedScope || []).length > 0 && (
          <details className="rounded-xl border p-3">
            <summary className="cursor-pointer text-xs font-bold">
              Review original scope ({sprint.plannedScope.length} items)
            </summary>
            <div className="mt-2 max-h-24 space-y-1 overflow-auto text-xs text-slate-600">
              {sprint.plannedScope.map((item) => (
                <p key={String(item.taskMongoId || item.taskId)}>
                  <b>{item.taskId}</b> · {item.title} ·{" "}
                  {item.estimatedHours == null
                    ? "Not set"
                    : `${item.estimatedHours}h`}
                </p>
              ))}
            </div>
            {(sprint.scopeChanges || []).length > 0 && (
              <p className="mt-2 border-t pt-2 text-xs text-amber-700">
                {sprint.scopeChanges.length} scope change(s) recorded
              </p>
            )}
          </details>
        )}

        {/* Summary Metrics Grid */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[10px] font-bold text-[#475569] uppercase block">
              Completed Tasks
            </span>
            <span className="mt-1 text-2xl font-extrabold text-emerald-600">
              {completedTasks.length} / {tasks.length}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[10px] font-bold text-[#475569] uppercase block">
              Completed Pts
            </span>
            <span className="mt-1 text-2xl font-extrabold text-[#2563EB]">
              {completedPoints} / {totalPoints}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[10px] font-bold text-[#475569] uppercase block">
              Pending Tasks
            </span>
            <span className="mt-1 text-2xl font-extrabold text-amber-600">
              {pendingTasks.length}
            </span>
          </div>
        </div>

        {/* Immutability Warning */}
        <div className="flex items-center space-x-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-semibold text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Once completed, this sprint becomes immutable and tasks can no
            longer be modified or reactivated.
          </span>
        </div>

        {pendingTasks.length > 0 && (
          <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <label
              htmlFor="pending-task-destination"
              className="block text-xs font-bold text-slate-800"
            >
              Move {pendingTasks.length} pending task
              {pendingTasks.length === 1 ? "" : "s"} before completion
            </label>
            <p className="text-[11px] leading-5 text-slate-600">
              Task IDs, assignees, status, story points and history will be
              preserved. Choose this projectâ€™s backlog or a planned sprint.
            </p>
            <select
              id="pending-task-destination"
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="">Choose a destinationâ€¦</option>
              <option value="backlog">Project Backlog</option>
              {destinationSprints.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <h4 className="text-xs font-bold text-slate-800">
            Sprint review &amp; retrospective
          </h4>
          <label className="block text-xs font-medium text-slate-600">
            Sprint goal outcome
            <select
              value={review.goalAchievement}
              onChange={(event) =>
                setReview({ ...review, goalAchievement: event.target.value })
              }
              className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
            >
              <option value="not_recorded">Not recorded</option>
              <option value="achieved">Achieved</option>
              <option value="partially_achieved">Partially achieved</option>
              <option value="not_achieved">Not achieved</option>
            </select>
          </label>
          {[
            ["notes", "Review notes"],
            ["wentWell", "What went well (one item per line)"],
            ["needsImprovement", "What to improve (one item per line)"],
            ["actionItems", "Improvement actions (one per line)"],
          ].map(([key, label]) => (
            <label
              key={key}
              className="block text-xs font-medium text-slate-600"
            >
              {label}
              <textarea
                rows={key === "notes" ? 2 : 1}
                value={review[key]}
                onChange={(event) =>
                  setReview({ ...review, [key]: event.target.value })
                }
                className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm"
              />
            </label>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm(
                pendingTasks.length
                  ? destination === "backlog"
                    ? null
                    : destination
                  : undefined,
                review,
              )
            }
            disabled={loading || (pendingTasks.length > 0 && !destination)}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-60 flex items-center space-x-1.5"
          >
            <span>
              {loading
                ? "Finalizing Sprintâ€¦"
                : pendingTasks.length
                  ? "Move Tasks & Complete Sprint"
                  : "Confirm & Complete Sprint"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
