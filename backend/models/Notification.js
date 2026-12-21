const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  type: {
    type: String,
    enum: [
      "account_created",
      "project_assigned",
      "task_assigned",
      "sprint_started",
      "review_submitted",
      "task_approved",
      "changes_requested",
      "task_overdue",
      "bug_reported",
      "blocker_reported",
      "mention",
      "sprint_completed",
      "task_reassigned",
      "task_reopened",
      "task_changes_requested",
      "deadline_approaching",
      "ready_for_review",
      "bug_assigned",
      "bug_resolved",
      "bug_reopened",
      "sprint_deadline",
      "employee_overallocated",
    ],
    default: "task_assigned",
  },
  read: { type: Boolean, default: false },
  relatedType: { type: String, default: "" },
  relatedId: { type: mongoose.Schema.Types.ObjectId, default: null },
  href: { type: String, default: "" },
  dedupeKey: { type: String, default: undefined, select: false },
  createdAt: { type: Date, default: Date.now },
});

notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

module.exports =
  mongoose.models.Notification ||
  mongoose.model("Notification", notificationSchema);
