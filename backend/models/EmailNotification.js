const mongoose = require("mongoose");

const emailNotificationSchema = new mongoose.Schema(
  {
    dedupeKey: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true },
    sourceType: {
      type: String,
      required: true,
      enum: ["project", "sprint", "task", "bug"],
    },
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ["pending", "processing", "sent", "failed"],
      default: "pending",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    lockedUntil: { type: Date, default: null },
    lastError: { type: String, default: "" },
    providerMessageId: { type: String, default: "" },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true },
);

emailNotificationSchema.index({ status: 1, nextAttemptAt: 1, lockedUntil: 1 });

module.exports =
  mongoose.models.EmailNotification ||
  mongoose.model("EmailNotification", emailNotificationSchema);
