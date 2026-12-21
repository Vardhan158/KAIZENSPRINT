const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    userName: { type: String, required: true, immutable: true },
    performedByRole: { type: String, default: "", immutable: true },
    action: { type: String, required: true, immutable: true },
    module: { type: String, default: "Tasks", immutable: true },
    affectedType: { type: String, default: "", immutable: true },
    affectedId: { type: String, default: "", immutable: true },
    details: { type: String, required: true, immutable: true },
    previousValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      immutable: true,
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      immutable: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      immutable: true,
    },
    ipAddress: { type: String, default: "", immutable: true },
    createdAt: { type: Date, default: Date.now, immutable: true },
  },
  { strict: true },
);

auditLogSchema.plugin(
  require("../middleware/organizationScope").organizationScope,
);

module.exports =
  mongoose.models.AuditLog || mongoose.model("AuditLog", auditLogSchema);
