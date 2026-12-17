const mongoose = require('mongoose');
const Sprint = require('./Sprint');
const Project = require('./Project');
const { getTaskAssigneeIds } = require('../utils/taskAssigneeQuery');
const { getStatusFromTaskCompletions } = require('../utils/taskCompletion');

const assertTasksBelongToOpenSprints = async tasks => {
  const sprintIds = [...new Set((tasks || []).map(task => String(task.sprintId?._id || task.sprintId || '')).filter(Boolean))];
  if (!sprintIds.length) return;
  const completedSprint = await Sprint.findOne({ _id: { $in: sprintIds }, status: /^completed$/i }).select('_id').lean();
  if (completedSprint) {
    const error = new Error('Task locked because its sprint is completed.');
    error.code = 'TASK_SPRINT_COMPLETED';
    throw error;
  }
};

const commentSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  text: String,
  createdAt: { type: Date, default: Date.now }
});

const workLogSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  hours: Number,
  note: { type: String, default: '' },
  description: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  loggedAt: { type: Date, default: Date.now }
});

const auditSchema = new mongoose.Schema({
  action: { type: String, required: true },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  details: String,
  timestamp: { type: Date, default: Date.now }
});

const attachmentSchema = new mongoose.Schema({
  name: { type: String, default: 'Attachment' },
  url: { type: String, required: true },
  publicId: { type: String, default: '' },
  fileSize: { type: Number, default: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadedAt: { type: Date, default: Date.now }
});

const assigneeCompletionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  completed: { type: Boolean, default: false },
  completedAt: { type: Date, default: null }
}, { _id: false });

const taskSchema = new mongoose.Schema({
  taskId: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  acceptanceCriteria: { type: String, default: '' },
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  sprintId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sprint',
    required: function() { return String(this.type || '').toLowerCase() !== 'epic'; },
    default: null
  },
  assigneeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assigneeCompletions: { type: [assigneeCompletionSchema], default: [] },
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  parentTaskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null },
  epicName: { type: String, default: 'General Epic' },
  status: { type: String, enum: ['backlog', 'todo', 'in_progress', 'review', 'testing', 'done'], default: 'todo' },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent', 'critical'], default: 'medium' },
  storyPoints: {
    type: Number,
    enum: [0, 1, 2, 3, 5, 8, 13, 21],
    default: function() { return String(this.type || '').toLowerCase() === 'epic' ? 0 : 3; }
  },
  estimatedHours: { type: Number, default: 0 },
  startDate: String,
  dueDate: {
    type: String,
    required: function() { return String(this.type || '').toLowerCase() !== 'epic'; },
    default: ''
  },
  dependencies: { type: String, default: '' },
  labels: [String],
  attachments: [attachmentSchema],
  comments: [commentSchema],
  workLogs: [workLogSchema],
  auditHistory: [auditSchema],
  type: {
    type: String,
    enum: ['epic', 'story', 'task', 'bug', 'subtask', 'improvement'],
    default: 'task'
  },
  orderIndex: { type: Number, default: 0 },
  emailNotificationVersion: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now }
});

taskSchema.set('toJSON', { virtuals: true });
taskSchema.set('toObject', { virtuals: true });

taskSchema.pre('save', function syncSingleAssigneeCompatibility() {
  const assignedIds = this.assigneeIds || [];
  if (this.isNew) {
    if (!assignedIds.length && this.assigneeId) this.assigneeIds = [this.assigneeId];
    else this.assigneeId = assignedIds[0] || null;
  } else if (this.isModified('assigneeIds')) {
    this.assigneeId = assignedIds[0] || null;
  } else if (this.isModified('assigneeId')) {
    this.assigneeIds = this.assigneeId ? [this.assigneeId] : [];
  }
});

// Pre-validate / pre-save hooks for Sprint-Project association and sprint protection
taskSchema.pre('save', async function protectCompletedSprintTask() {
  await assertTasksBelongToOpenSprints([this]);
});

taskSchema.pre('save', async function validateSprintProjectAssociation() {
  if (this.isModified('projectId') || this.isModified('sprintId')) {
    if (String(this.type || '').toLowerCase() === 'epic' && !this.sprintId) {
      return;
    }
    const project = await Project.findById(this.projectId).select('sprintIds').lean();
    if (!project) {
      throw new Error('Task must be associated with a valid project.');
    }
    if (this.sprintId) {
      const sprintIdStr = String(this.sprintId);
      const validSprintIds = (project.sprintIds || []).map(id => String(id));
      if (!validSprintIds.includes(sprintIdStr)) {
        throw new Error('Task sprintId must be included in the associated project\'s sprintIds.');
      }
    }
  }
});

taskSchema.pre('save', function syncAssigneeCompletions() {
  if (this.isModified('assigneeIds')) {
    const currentCompletions = this.assigneeCompletions || [];
    const newAssigneeIds = (this.assigneeIds || []).map(id => String(id));

    // Keep completions for assignees still present, initialize new ones
    const updatedCompletions = [...currentCompletions];
    newAssigneeIds.forEach(userId => {
      if (!updatedCompletions.some(c => String(c.user) === userId)) {
        updatedCompletions.push({ user: userId, completed: false, completedAt: null });
      }
    });
    this.assigneeCompletions = updatedCompletions;
  }
});

taskSchema.pre('save', function syncSharedTaskStatus() {
  if (!this.isModified('assigneeIds') && !this.isModified('assigneeCompletions') && !this.isModified('status')) return;
  const assignedIds = getTaskAssigneeIds(this);
  if (!assignedIds.length) return;
  this.status = getStatusFromTaskCompletions(this, assignedIds);
});

taskSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany', 'findOneAndDelete', 'deleteOne', 'deleteMany'], async function protectCompletedSprintTasks() {
  const affectedTasks = await this.model.find(this.getFilter()).select('sprintId').lean();
  await assertTasksBelongToOpenSprints(affectedTasks);
});

taskSchema.index({ assigneeIds: 1, status: 1, createdAt: -1 });
taskSchema.index({ projectId: 1, orderIndex: 1, createdAt: -1 });
taskSchema.index({ sprintId: 1, orderIndex: 1, createdAt: -1 });
taskSchema.index({ status: 1, dueDate: 1 });

taskSchema.plugin(require('../middleware/organizationScope').organizationScope, { tasks: true });

module.exports = mongoose.models.Task || mongoose.model('Task', taskSchema);
