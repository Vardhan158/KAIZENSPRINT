const mongoose = require("mongoose");
const parseSprintDate = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() === Number(match[2]) - 1 &&
    date.getUTCDate() === Number(match[3])
    ? date
    : null;
};

const actionItemSchema = new mongoose.Schema({
  text: { type: String, required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  dueDate: String,
  status: {
    type: String,
    enum: ["Open", "In Progress", "Completed"],
    default: "Open",
  },
});

const feedbackSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  message: String,
  createdAt: { type: Date, default: Date.now },
});

const retrospectiveSchema = new mongoose.Schema({
  wentWell: [String],
  needsImprovement: [String],
  blockersAndChallenges: [String],
  actionItems: [actionItemSchema],
  teamFeedback: [feedbackSchema],
  updatedAt: { type: Date, default: Date.now },
});

const closureAssigneeCompletionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
  },
  { _id: false },
);

const closureTaskSchema = new mongoose.Schema(
  {
    taskMongoId: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
    taskId: String,
    title: String,
    description: String,
    status: String,
    priority: String,
    storyPoints: Number,
    estimatedHours: { type: Number, default: undefined },
    actualHours: { type: Number, default: 0 },
    assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    assigneeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    assigneeCompletions: {
      type: [closureAssigneeCompletionSchema],
      default: [],
    },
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
    originalPlannedTasks: { type: [closureTaskSchema], default: [] },
    completedTasks: { type: [closureTaskSchema], default: [] },
    carriedOverTasks: { type: [closureTaskSchema], default: [] },
    unresolvedBugs: [
      {
        bugMongoId: { type: mongoose.Schema.Types.ObjectId, ref: "Bug" },
        bugId: String,
        title: String,
        status: String,
        severity: String,
        priority: String,
      },
    ],
    reviewNotes: { type: String, default: "" },
    goalAchievement: {
      type: String,
      enum: ["not_recorded", "achieved", "partially_achieved", "not_achieved"],
      default: "not_recorded",
    },
    estimatedHours: { type: Number, default: 0 },
    actualHours: { type: Number, default: 0 },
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

const scopeChangeSchema = new mongoose.Schema(
  {
    taskMongoId: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
    taskId: String,
    title: String,
    changeType: { type: String, enum: ["added", "removed"] },
    fromSprintId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Sprint",
      default: null,
    },
    toSprintId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Sprint",
      default: null,
    },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    changedAt: { type: Date, default: Date.now },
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
    default: null,
  },
  projectIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Project" }],
  goal: { type: String, default: "" },
  startDate: { type: String, default: "" },
  endDate: { type: String, default: "" },
  durationWeeks: { type: Number, default: 2 },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  managerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  capacityHours: { type: Number, default: null },
  plannedStoryPoints: { type: Number, default: 0 },
  description: { type: String, default: "" },
  status: { type: String, default: "planned" },
  closureSnapshot: { type: closureSnapshotSchema, default: null },
  plannedScope: { type: [closureTaskSchema], default: [] },
  scopeChanges: { type: [scopeChangeSchema], default: [] },
  emailNotificationVersion: { type: Number, default: 1 },
  retrospective: retrospectiveSchema,
  createdAt: { type: Date, default: Date.now },
});

sprintSchema.pre("save", function validateSprintDates() {
  if (
    !this.isNew &&
    !this.isModified("startDate") &&
    !this.isModified("endDate")
  )
    return;
  const start = parseSprintDate(this.startDate);
  const end = parseSprintDate(this.endDate);
  if (!start || !end || end <= start)
    throw new Error(
      "Sprint dates must be valid and the end date must be after the start date.",
    );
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
    const modifiedPaths = this.modifiedPaths ? this.modifiedPaths() : [];
    const isRetrospectiveOnly = modifiedPaths.every(p => p.startsWith('retrospective') || p.startsWith('review') || p === 'updatedAt');
    if (!isRetrospectiveOnly) {
      const error = new Error(
        "Completed sprints are immutable and their historical records cannot be changed.",
      );
      error.code = "COMPLETED_SPRINT_IMMUTABLE";
      error.status = 409;
      throw error;
    }
  }
});

sprintSchema.index({ projectId: 1, status: 1, startDate: 1 });
sprintSchema.index({ projectIds: 1, status: 1, startDate: 1 });
sprintSchema.index({ status: 1, createdAt: -1 });
sprintSchema.index(
  { projectId: 1, sprintNameKey: 1 },
  {
    unique: true,
    name: "uniq_sprint_project_name_key",
    partialFilterExpression: { sprintNameKey: { $type: "string" } },
  },
);

sprintSchema.pre("findOneAndUpdate", function (next) {
  const update = this.getUpdate() || {};
  const name = update.name ?? update.$set?.name;
  if (name !== undefined) {
    const key = String(name || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
    this.set({ sprintNameKey: key });
  }
  next();
});

sprintSchema.pre("findOneAndUpdate", async function validateSprintDateUpdate() {
  const update = this.getUpdate() || {};
  const fields = update.$set || update;
  if (fields.startDate === undefined && fields.endDate === undefined) return;
  const current = await this.model
    .findOne(this.getFilter())
    .select("startDate endDate")
    .lean();
  if (!current) return;
  const start = parseSprintDate(fields.startDate ?? current.startDate);
  const end = parseSprintDate(fields.endDate ?? current.endDate);
  if (!start || !end || end <= start)
    throw new Error(
      "Sprint dates must be valid and the end date must be after the start date.",
    );
});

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
    const filter = this.getFilter() || {};
    const keys = Object.keys(filter);
    const isBulkOperation =
      keys.length === 0 || (keys.length === 1 && keys[0] === "organizationId");
    if (isBulkOperation) return;

    const update = this.getUpdate() || {};
    const fields = update.$set || update;
    if (fields.retrospective !== undefined || fields.review !== undefined || fields.reviewNotes !== undefined || fields.reviewOutcomes !== undefined) {
      return;
    }
    const newStatus = fields.status;
    if (String(newStatus || "").toLowerCase() === "completed") {
      return;
    }
    const existingSprints = await this.model
      .find(filter)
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
  require("../middleware/organizationScope").organizationScope,
  { sprints: true },
);

module.exports =
  mongoose.models.Sprint || mongoose.model("Sprint", sprintSchema, "sprints");
