const mongoose = require("mongoose");

const closureTaskSchema = new mongoose.Schema(
  {
    taskMongoId: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
    taskId: String,
    title: String,
    description: String,
    status: String,
    priority: String,
    storyPoints: Number,
    estimatedHours: Number,
    assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    assigneeName: String,
    dueDate: String,
  },
  { _id: false },
);

const closureSnapshotSchema = new mongoose.Schema(
  {
    committedTaskCount: { type: Number, required: true },
    completedTaskCount: { type: Number, required: true },
    carriedOverTaskCount: { type: Number, required: true },
    committedTasks: { type: [closureTaskSchema], default: [] },
    completedTasks: { type: [closureTaskSchema], default: [] },
    carriedOverTasks: { type: [closureTaskSchema], default: [] },
    plannedStoryPoints: { type: Number, required: true },
    completedStoryPoints: { type: Number, required: true },
    originalAllocatedHours: { type: Number, required: true },
    sprintCapacityHours: { type: Number, default: null },
    capacityConfigurationWarning: { type: String, default: "" },
    completionPercentage: { type: Number, required: true },
    closedAt: { type: Date, required: true },
    carryoverDestination: {
      type: {
        type: String,
        enum: ["none", "backlog", "sprint"],
        required: true,
      },
      sprintId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Sprint",
        default: null,
      },
      sprintName: { type: String, default: "" },
    },
  },
  { _id: false },
);

const sprintSchema = new mongoose.Schema({
  sprintId: {
    type: String,
    default: () =>
      `SPRINT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
  },
  sprintCode: {
    type: String,
    default: () =>
      `SPRINT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
  },
  name: { type: String, required: true },
  sprintNameKey: { type: String, select: false },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    required: true,
  },
  goal: { type: String, default: "" },
  startDate: { type: String, default: "" },
  endDate: { type: String, default: "" },
  durationWeeks: { type: Number, default: 2 },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  capacityHours: { type: Number, default: 480 },
  plannedStoryPoints: { type: Number, default: 34 },
  description: { type: String, default: "" },
  status: { type: String, default: "planned" },
  closureSnapshot: { type: closureSnapshotSchema, default: null },
  createdAt: { type: Date, default: Date.now },
});

sprintSchema.pre("save", function (next) {
  if (this.isModified("name") || this.isNew) {
    this.sprintNameKey = String(this.name || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  }
  if (this.sprintId && !this.sprintCode) {
    this.sprintCode = this.sprintId;
  }
  if (this.sprintCode && !this.sprintId) {
    this.sprintId = this.sprintCode;
  }
  next();
});

sprintSchema.pre("save", async function protectCompletedSprintSave() {
  if (this.isNew) return;
  const stored = await this.constructor
    .findById(this._id)
    .select("status")
    .lean();
  if (String(stored?.status || "").toLowerCase() === "completed") {
    const error = new Error(
      "Completed sprints are immutable and their historical records cannot be changed.",
    );
    error.code = "COMPLETED_SPRINT_IMMUTABLE";
    error.status = 409;
    throw error;
  }
});

sprintSchema.index(
  { projectId: 1, sprintNameKey: 1 },
  {
    unique: true,
    name: "uniq_sprint_project_name_key",
    partialFilterExpression: { sprintNameKey: { $type: "string" } },
  },
);

sprintSchema.pre(
  [
    "findOneAndUpdate",
    "updateOne",
    "updateMany",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ],
  async function protectCompletedSprintHistory() {
    const existingSprints = await this.model
      .find(this.getFilter())
      .select("status")
      .lean();
    if (
      existingSprints.some(
        (sprint) => String(sprint.status || "").toLowerCase() === "completed",
      )
    ) {
      const error = new Error(
        "Completed sprints are immutable and their historical records cannot be changed.",
      );
      error.code = "COMPLETED_SPRINT_IMMUTABLE";
      error.status = 409;
      throw error;
    }
  },
);

sprintSchema.plugin(
  require("../../../middleware/organizationScope").organizationScope,
  { sprints: true },
);

module.exports =
  mongoose.models.Sprint || mongoose.model("Sprint", sprintSchema, "sprints");
