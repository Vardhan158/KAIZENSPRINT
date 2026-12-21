const mongoose = require("mongoose");

const projectSchema = new mongoose.Schema({
  name: { type: String, required: true },
  key: { type: String, required: true, unique: true },
  description: { type: String, default: "" },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  sprintIds: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Sprint",
    },
  ],
  milestones: [
    {
      name: { type: String, required: true, trim: true },
      dueDate: { type: String, default: "" },
      status: {
        type: String,
        enum: ["Planned", "In Progress", "Completed"],
        default: "Planned",
      },
    },
  ],
  startDate: { type: String, default: "" },
  endDate: { type: String, default: "" },
  priority: {
    type: String,
    enum: ["Low", "Medium", "High", "Critical"],
    default: "High",
  },
  methodology: { type: String, enum: ["Scrum", "Kanban"], default: "Scrum" },
  department: { type: String, default: "" },
  status: {
    type: String,
    enum: [
      "Planning",
      "Planned",
      "Active",
      "On Hold",
      "In Review",
      "Completed",
      "Archived",
      "Cancelled",
    ],
    default: "Planning",
  },
  completionReview: {
    acceptanceCriteriaVerified: { type: Boolean, default: false },
    deliveryNotes: { type: String, default: "" },
    approvedExceptions: [
      { recordType: String, recordId: String, reason: String },
    ],
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    completedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  projectColor: { type: String, default: "from-indigo-500 to-purple-500" },
  emailNotificationVersion: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now },
});

projectSchema.index({ status: 1, createdAt: -1 });
projectSchema.index({ lead: 1 });
projectSchema.index({ members: 1 });
projectSchema.index({ sprintIds: 1 });

projectSchema.plugin(
  require("../middleware/organizationScope").organizationScope,
);

module.exports =
  mongoose.models.Project || mongoose.model("Project", projectSchema);
