const mongoose = require("mongoose");

const bugHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    details: { type: String, default: "" },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);
const bugTimeLogSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  hours: { type: Number, required: true, min: 0.01 },
  note: { type: String, default: "" },
  loggedAt: { type: Date, default: Date.now },
});

const bugSchema = new mongoose.Schema({
  bugId: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    required: true,
  },
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
  storyId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", default: null },
  epicId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", default: null },
  sprintId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Sprint",
    default: null,
  },
  description: { type: String, required: true },
  stepsToReproduce: { type: String, required: true },
  expectedResult: { type: String, required: true },
  actualResult: { type: String, required: true },
  severity: {
    type: String,
    enum: ["Minor", "Major", "Critical", "Blocker"],
    default: "Major",
  },
  priority: {
    type: String,
    enum: ["Low", "Medium", "High", "Critical", "Urgent"],
    default: "Medium",
  },
  environment: {
    type: String,
    enum: ["Development", "Testing", "Production"],
    default: "Testing",
  },
  screenshots: [String],
  resolvedAt: Date,
  targetResolutionDate: { type: String, default: "" },
  resolutionNotes: { type: String, default: "" },
  evidence: [{ type: String }],
  workflowStatus: {
    type: String,
    enum: [
      "Open",
      "Reported",
      "Triaged",
      "Assigned",
      "In Progress",
      "Resolved",
      "Retesting",
      "Verified",
      "Closed",
      "Reopened",
      "Duplicate",
      "Rejected",
    ],
    default: "Open",
  },
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  qaReviewer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  retestResult: {
    type: String,
    enum: ["Not tested", "Passed", "Failed"],
    default: "Not tested",
  },
  retestNotes: { type: String, default: "" },
  duplicateOf: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Bug",
    default: null,
  },
  dispositionReason: { type: String, default: "" },
  attachments: [
    {
      name: String,
      url: String,
      publicId: String,
      fileSize: Number,
      uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      uploadedAt: { type: Date, default: Date.now },
    },
  ],
  timeLogs: { type: [bugTimeLogSchema], default: [] },
  history: { type: [bugHistorySchema], default: [] },
  emailNotificationVersion: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now },
});

bugSchema.index({ projectId: 1, workflowStatus: 1, createdAt: -1 });
bugSchema.index({ assignedTo: 1, workflowStatus: 1 });
bugSchema.index({ reportedBy: 1, createdAt: -1 });

bugSchema.plugin(require("../middleware/organizationScope").organizationScope);

module.exports = mongoose.models.Bug || mongoose.model("Bug", bugSchema);
