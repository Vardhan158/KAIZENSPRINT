const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema({
  name: { type: String, required: true },
  key: { type: String, required: true, unique: true },
  description: { type: String, default: '' },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  sprintIds: {
    type: [{
    type: mongoose.Schema.Types.ObjectId,
      ref: 'Sprint'
    }],
    required: [true, 'Projects require at least one associated sprint.'],
    validate: {
      validator: value => Array.isArray(value) && value.length > 0,
      message: 'Projects require at least one associated sprint.'
    },
    default: undefined
  },
  startDate: { type: String, default: '' },
  endDate: { type: String, default: '' },
  priority: { type: String, enum: ['Low', 'Medium', 'High', 'Critical'], default: 'High' },
  methodology: { type: String, enum: ['Scrum', 'Kanban'], default: 'Scrum' },
  status: { type: String, enum: ['Planned', 'Active', 'On Hold', 'Completed'], default: 'Active' },
  projectColor: { type: String, default: 'from-indigo-500 to-purple-500' },
  emailNotificationVersion: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now }
});

projectSchema.index({ status: 1, createdAt: -1 });
projectSchema.index({ lead: 1 });
projectSchema.index({ members: 1 });
projectSchema.index({ sprintIds: 1 });

projectSchema.plugin(require('../middleware/organizationScope').organizationScope);

module.exports = mongoose.models.Project || mongoose.model('Project', projectSchema);
