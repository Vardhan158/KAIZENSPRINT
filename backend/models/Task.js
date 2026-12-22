const mongoose = require("mongoose");
const Sprint = require("./Sprint");
const Project = require("./Project");
const User = require("./User");
const { getTaskAssigneeIds } = require("../utils/taskAssigneeQuery");
const { getStatusFromTaskCompletions } = require("../utils/taskCompletion");

const assertTasksBelongToOpenSprints = async (tasks) => {
  const sprintIds = [
    ...new Set(
      (tasks || [])
        .map((task) => String(task.sprintId?._id || task.sprintId || ""))
        .filter(Boolean),
    ),
  ];
  if (!sprintIds.length) return;
  const completedSprint = await Sprint.findOne({
    _id: { $in: sprintIds },
    status: /^completed$/i,
  })
    .select("_id")
    .lean();
  if (completedSprint) {
    const error = new Error("Task locked because its sprint is completed.");
    error.code = "TASK_SPRINT_COMPLETED";
    throw error;
  }
};

const commentSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  text: String,
  createdAt: { type: Date, default: Date.now },
});

const workLogSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  hours: Number,
  workDate: { type: Date, default: Date.now },
  startedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  note: { type: String, default: "" },
  description: { type: String, default: "" },
  auditHistory: [
    {
      action: String,
      performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      details: String,
      timestamp: { type: Date, default: Date.now },
    },
  ],
  createdAt: { type: Date, default: Date.now },
  loggedAt: { type: Date, default: Date.now },
});

const auditSchema = new mongoose.Schema({
  action: { type: String, required: true },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  details: String,
  timestamp: { type: Date, default: Date.now },
});

const attachmentSchema = new mongoose.Schema({
  name: { type: String, default: "Attachment" },
  url: { type: String, required: true },
  publicId: { type: String, default: "" },
  fileSize: { type: Number, default: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  uploadedAt: { type: Date, default: Date.now },
});

const assigneeCompletionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
  },
  { _id: false },
);

const taskSchema = new mongoose.Schema({
  taskId: { type: String, required: true, unique: true },
  epicCode: { type: String, unique: true, sparse: true },
  title: { type: String, required: true },
  description: { type: String, default: "" },
  acceptanceCriteria: { type: String, default: "" },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Project",
    required: true,
  },
  sprintId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Sprint",
    default: null,
  },
  assigneeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  assigneeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  assigneeCompletions: { type: [assigneeCompletionSchema], default: [] },
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  parentTaskId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Task",
    default: null,
  },
  epicName: { type: String, default: "General Epic" },
  status: {
    type: String,
    enum: [
      "backlog",
      "todo",
      "in_progress",
      "review",
      "testing",
      "done",
      "archived",
    ],
    default: "todo",
  },
  completedAt: { type: Date, default: null },
  isBlocked: { type: Boolean, default: false },
  blockReason: { type: String, default: "" },
  priority: {
    type: String,
    enum: ["low", "medium", "high", "urgent", "critical"],
    default: "medium",
  },
  storyPoints: {
    type: Number,
    default: undefined,
  },
  estimatedHours: { type: Number, default: undefined, min: 0 },
  startDate: String,
  dueDate: {
    type: String,
    required: function () {
      return Boolean(this.sprintId);
    },
    default: "",
  },
  dependencies: { type: String, default: "" },
  labels: [String],
  attachments: [attachmentSchema],
  comments: [commentSchema],
  workLogs: [workLogSchema],
  auditHistory: [auditSchema],
  type: {
    type: String,
    enum: ["task", "subtask"],
    default: "task",
  },
  orderIndex: { type: Number, default: 0 },
  emailNotificationVersion: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now },
});

taskSchema.set("toJSON", { virtuals: true });
taskSchema.set("toObject", { virtuals: true });

taskSchema.pre("save", function syncSingleAssigneeCompatibility() {
  const assignedIds = this.assigneeIds || [];
  if (this.isNew) {
    if (!assignedIds.length && this.assigneeId)
      this.assigneeIds = [this.assigneeId];
    else this.assigneeId = assignedIds[0] || null;
  } else if (this.isModified("assigneeIds")) {
    this.assigneeId = assignedIds[0] || null;
  } else if (this.isModified("assigneeId")) {
    this.assigneeIds = this.assigneeId ? [this.assigneeId] : [];
  }
});

// Pre-validate / pre-save hooks for Sprint-Project association and sprint protection
taskSchema.pre("save", async function protectCompletedSprintTask() {
  await assertTasksBelongToOpenSprints([this]);
});

taskSchema.pre("save", async function validateSprintProjectAssociation() {
  if (this.isModified("projectId") || this.isModified("sprintId")) {
    if (String(this.type || "").toLowerCase() === "epic" && !this.sprintId) {
      return;
    }
    const project = await Project.findById(this.projectId)
      .select("sprintIds")
      .lean();
    if (!project) {
      throw new Error("Task must be associated with a valid project.");
    }
    if (this.sprintId) {
      const sprintIdStr = String(this.sprintId);
      const validSprintIds = (project.sprintIds || []).map((id) => String(id));
      if (!validSprintIds.includes(sprintIdStr)) {
        const Sprint = mongoose.model("Sprint");
        const sprint = await Sprint.findById(this.sprintId).select("projectId projectIds").lean();
        const targetProjId = String(this.projectId);
        const isAssociated =
          sprint &&
          (String(sprint.projectId) === targetProjId ||
            (Array.isArray(sprint.projectIds) &&
              sprint.projectIds.map(String).includes(targetProjId)));
        if (!isAssociated) {
          throw new Error(
            "Task sprintId must be included in the associated project's sprintIds.",
          );
        }
      }
    }
  }
});

taskSchema.pre("save", async function enforceCoreWorkItemRules() {
  const project = await Project.findById(this.projectId)
    .select("_id lead members")
    .lean();
  if (!project)
    throw new Error("Every work item must be associated with a valid project.");
  if (this.isBlocked && !String(this.blockReason || "").trim())
    throw new Error("Blocked work items require a blocker reason.");

  const itemType = String(this.type || "task").toLowerCase();

  if (itemType === "subtask") {
    if (!this.parentTaskId) {
      throw new Error("Subtasks must belong to an existing parent Task.");
    }
    const parent = await this.constructor
      .findById(this.parentTaskId)
      .select("_id projectId type status")
      .lean();
    if (!parent) throw new Error("Parent work item was not found.");
    if (String(parent.type || "").toLowerCase() === "subtask") {
      throw new Error("Nested Subtasks are not permitted. A Subtask cannot be parented to another Subtask.");
    }
    if (String(parent.projectId) !== String(this.projectId)) {
      throw new Error("Parent Task and Subtask must belong to the same project.");
    }
    if (String(parent._id) === String(this._id)) {
      throw new Error("A work item cannot be its own parent.");
    }
  } else {
    // Standard Task cannot have a parentTaskId
    this.parentTaskId = null;
  }

  // Prevent completing parent task if any subtask is incomplete
  if (itemType === "task" && String(this.status || "").toLowerCase() === "done") {
    const incompleteSubtasksCount = await this.constructor.countDocuments({
      parentTaskId: this._id,
      status: { $ne: "done" }
    });
    if (incompleteSubtasksCount > 0) {
      throw new Error("Cannot complete task while subtasks remain incomplete.");
    }
  }

  // Reopening subtask reopens parent task if parent was done
  if (itemType === "subtask" && this.isModified("status") && String(this.status || "").toLowerCase() !== "done") {
    if (this.parentTaskId) {
      const parent = await this.constructor.findById(this.parentTaskId).select("_id status").lean();
      if (parent && String(parent.status || "").toLowerCase() === "done") {
        await this.constructor.updateOne(
          { _id: this.parentTaskId },
          { $set: { status: "in_progress", completedAt: null } }
        );
      }
    }
  }

  if (
    this.isNew ||
    this.isModified("assigneeIds") ||
    this.isModified("assigneeId")
  ) {
    const assigneeIds = getTaskAssigneeIds(this);
    const projectMembers = new Set([
      ...(project.members || []).map(String),
      ...(project.lead ? [String(project.lead)] : []),
    ]);
    if (assigneeIds.some((id) => !projectMembers.has(String(id))))
      throw new Error(
        "Assignees must be authorized members of the work item project.",
      );
    const employees = await User.find({ _id: { $in: assigneeIds } })
      .select("_id role accountStatus status deletedAt")
      .lean();
    const activeIds = new Set(
      employees
        .filter(
          (employee) =>
            ["employee", "admin"].includes(
              String(employee.role || "").toLowerCase(),
            ) &&
            !employee.deletedAt &&
            !["inactive", "archived"].includes(
              String(employee.accountStatus || "").toLowerCase(),
            ) &&
            !["inactive", "archived"].includes(
              String(employee.status || "").toLowerCase(),
            ),
        )
        .map((employee) => String(employee._id)),
    );
    if (assigneeIds.some((id) => !activeIds.has(String(id))))
      throw new Error("Inactive employees cannot receive work assignments.");
  }
});

taskSchema.pre("save", function syncAssigneeCompletions() {
  if (this.isModified("assigneeIds")) {
    const currentCompletions = this.assigneeCompletions || [];
    const newAssigneeIds = (this.assigneeIds || []).map((id) => String(id));

    // Keep completions for assignees still present, initialize new ones
    const updatedCompletions = [...currentCompletions];
    newAssigneeIds.forEach((userId) => {
      if (!updatedCompletions.some((c) => String(c.user) === userId)) {
        updatedCompletions.push({
          user: userId,
          completed: false,
          completedAt: null,
        });
      }
    });
    this.assigneeCompletions = updatedCompletions;
  }
});

taskSchema.pre("save", function syncSharedTaskStatus() {
  if (
    !this.isModified("assigneeIds") &&
    !this.isModified("assigneeCompletions") &&
    !this.isModified("status")
  )
    return;
  const assignedIds = getTaskAssigneeIds(this);
  if (!assignedIds.length) return;
  this.status = getStatusFromTaskCompletions(this, assignedIds);
});

taskSchema.pre("save", function maintainCompletionTimestamp() {
  if (String(this.status || "").toLowerCase() === "done") {
    if (!this.completedAt) this.completedAt = new Date();
  } else if (this.isModified("status")) {
    this.completedAt = null;
  }
});

taskSchema.pre("findOneAndUpdate", async function maintainUpdatedTaskRules() {
  const update = this.getUpdate() || {};
  const fields = update.$set || update;
  const current = await this.model
    .findOne(this.getFilter())
    .select("projectId parentTaskId status completedAt isBlocked blockReason type")
    .lean();
  if (!current) return;
  const projectId = fields.projectId ?? current.projectId;
  if (!projectId || !(await Project.exists({ _id: projectId })))
    throw new Error("Every work item must be associated with a valid project.");
  const blocked = fields.isBlocked ?? current.isBlocked;
  const reason = fields.blockReason ?? current.blockReason;
  if (blocked && !String(reason || "").trim())
    throw new Error("Blocked work items require a blocker reason.");

  const effectiveType = String(fields.type ?? current.type ?? "task").toLowerCase();
  const parentTaskId = fields.parentTaskId ?? current.parentTaskId;

  if (effectiveType === "subtask") {
    if (!parentTaskId) {
      throw new Error("Subtasks must belong to an existing parent Task.");
    }
    const parent = await this.model.findById(parentTaskId).select("projectId type").lean();
    if (!parent) throw new Error("Parent work item was not found.");
    if (String(parent.type || "").toLowerCase() === "subtask") {
      throw new Error("Nested Subtasks are not permitted. A Subtask cannot be parented to another Subtask.");
    }
    if (String(parent.projectId) !== String(projectId)) {
      throw new Error("Parent Task and Subtask must belong to the same project.");
    }
  }

  const status = fields.status;
  if (effectiveType === "task" && String(status || "").toLowerCase() === "done") {
    const incompleteSubtasksCount = await this.model.countDocuments({
      parentTaskId: current._id,
      status: { $ne: "done" }
    });
    if (incompleteSubtasksCount > 0) {
      throw new Error("Cannot complete task while subtasks remain incomplete.");
    }
  }

  if (effectiveType === "subtask" && status !== undefined && String(status).toLowerCase() !== "done") {
    if (parentTaskId) {
      const parent = await this.model.findById(parentTaskId).select("_id status").lean();
      if (parent && String(parent.status || "").toLowerCase() === "done") {
        await this.model.updateOne(
          { _id: parentTaskId },
          { $set: { status: "in_progress", completedAt: null } }
        );
      }
    }
  }

  if (fields.assigneeIds !== undefined || fields.assigneeId !== undefined) {
    const assigneeIds =
      fields.assigneeIds || (fields.assigneeId ? [fields.assigneeId] : []);
    const project = await Project.findById(projectId)
      .select("lead members")
      .lean();
    const members = new Set([
      ...(project?.members || []).map(String),
      ...(project?.lead ? [String(project.lead)] : []),
    ]);
    if (assigneeIds.some((id) => !members.has(String(id))))
      throw new Error(
        "Assignees must be authorized members of the work item project.",
      );
    const employees = await User.find({ _id: { $in: assigneeIds } })
      .select("_id role accountStatus status deletedAt")
      .lean();
    const activeIds = new Set(
      employees
        .filter(
          (employee) =>
            ["employee", "admin"].includes(
              String(employee.role || "").toLowerCase(),
            ) &&
            !employee.deletedAt &&
            !["inactive", "archived"].includes(
              String(employee.accountStatus || "").toLowerCase(),
            ) &&
            !["inactive", "archived"].includes(
              String(employee.status || "").toLowerCase(),
            ),
        )
        .map((employee) => String(employee._id)),
    );
    if (assigneeIds.some((id) => !activeIds.has(String(id))))
      throw new Error("Inactive employees cannot receive work assignments.");
  }
  if (String(status || "").toLowerCase() === "done" && !current.completedAt)
    fields.completedAt = new Date();
  else if (status !== undefined && String(status).toLowerCase() !== "done")
    fields.completedAt = null;
  this.setUpdate(update);
});

taskSchema.pre(
  [
    "findOneAndUpdate",
    "updateOne",
    "updateMany",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ],
  async function protectCompletedSprintTasks() {
    const affectedTasks = await this.model
      .find(this.getFilter())
      .select("sprintId")
      .lean();
    await assertTasksBelongToOpenSprints(affectedTasks);
  },
);

taskSchema.index({ assigneeIds: 1, status: 1, createdAt: -1 });
taskSchema.index({ projectId: 1, orderIndex: 1, createdAt: -1 });
taskSchema.index({ sprintId: 1, orderIndex: 1, createdAt: -1 });
taskSchema.index({ status: 1, dueDate: 1 });

taskSchema.plugin(
  require("../middleware/organizationScope").organizationScope,
  { tasks: true },
);

module.exports = mongoose.models.Task || mongoose.model("Task", taskSchema);
