const mongoose = require('mongoose');

const actionItemSchema = new mongoose.Schema({
  text: { type: String, required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  dueDate: String,
  status: { type: String, enum: ['Open', 'In Progress', 'Completed'], default: 'Open' }
});

const feedbackSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  message: String,
  createdAt: { type: Date, default: Date.now }
});

const retrospectiveSchema = new mongoose.Schema({
  wentWell: [String],
  needsImprovement: [String],
  blockersAndChallenges: [String],
  actionItems: [actionItemSchema],
  teamFeedback: [feedbackSchema],
  updatedAt: { type: Date, default: Date.now }
});

const sprintSchema = new mongoose.Schema({
  sprintId: { type: String, default: () => `SPRINT-2025-${Math.floor(100 + Math.random() * 900)}` },
  sprintCode: { type: String, default: () => `SPRINT-2025-${Math.floor(100 + Math.random() * 900)}` },
  name: { type: String, required: true },
  sprintNameKey: { type: String, select: false },
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  goal: { type: String, default: '' },
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
  durationWeeks: { type: Number, default: 2 },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  capacityHours: { type: Number, default: 480 },
  plannedStoryPoints: { type: Number, default: 34 },
  description: { type: String, default: '' },
  status: { type: String, default: 'planned' },
  emailNotificationVersion: { type: Number, default: 1 },
  retrospective: retrospectiveSchema,
  createdAt: { type: Date, default: Date.now }
});

sprintSchema.pre('save', function (next) {
  if (this.isModified('name') || this.isNew) {
    this.sprintNameKey = String(this.name || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  }
  if (this.sprintId && !this.sprintCode) {
    this.sprintCode = this.sprintId;
  }
  if (this.sprintCode && !this.sprintId) {
    this.sprintId = this.sprintCode;
  }
  next();
});

sprintSchema.index({ projectId: 1, status: 1, startDate: 1 });
sprintSchema.index({ status: 1, createdAt: -1 });
sprintSchema.index({ projectId: 1, sprintNameKey: 1 }, {
  unique: true,
  name: 'uniq_sprint_project_name_key',
  partialFilterExpression: { sprintNameKey: { $type: 'string' } }
});

sprintSchema.pre('findOneAndUpdate', function (next) {
  const update = this.getUpdate() || {};
  const name = update.name ?? update.$set?.name;
  if (name !== undefined) {
    const key = String(name || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    this.set({ sprintNameKey: key });
  }
  next();
});

module.exports = mongoose.models.Sprint || mongoose.model('Sprint', sprintSchema, 'sprints');


