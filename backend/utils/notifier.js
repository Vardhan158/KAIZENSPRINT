const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const User = require("../models/User");
const SocketService = require("../infrastructure/sockets/SocketService");

async function sendNotification(
  userId,
  title,
  message,
  type,
  io,
  extraData = {},
) {
  try {
    if (!userId) return;
    const dedupeKey = extraData.dedupeKey
      ? `${userId}:${type}:${extraData.dedupeKey}`
      : undefined;
    const payload = {
      userId,
      title,
      message,
      type,
      read: false,
      relatedType: extraData.relatedType || "",
      relatedId: extraData.relatedId || null,
      href: extraData.href || "",
      ...(dedupeKey ? { dedupeKey } : {}),
    };
    let notif;
    if (dedupeKey) {
      notif = await Notification.findOne({ dedupeKey });
      if (notif) return notif;
      notif = await Notification.create(payload);
    } else notif = await Notification.create(payload);

    // Real-Time Socket.IO event emission post-DB persistence
    SocketService.emitToUser(userId, "notification:new", notif);

    // Assignment emails are queued by their persistence flow after the business record is saved.
    return notif;
  } catch (err) {
    if (err.code === 11000 && extraData.dedupeKey)
      return Notification.findOne({
        dedupeKey: `${userId}:${type}:${extraData.dedupeKey}`,
      });
    console.error("Failed to send notification:", err.message);
  }
}

async function logAudit(
  performedByUserId,
  userName,
  action,
  module,
  details,
  ipAddress = "",
  context = {},
) {
  try {
    if (ipAddress && typeof ipAddress === "object") {
      context = ipAddress;
      ipAddress = "";
    }
    let actorRole = context.actorRole || "";
    if (performedByUserId && !actorRole)
      actorRole =
        (await User.findById(performedByUserId).select("role").lean())?.role ||
        "";
    await AuditLog.create({
      performedBy: performedByUserId || null,
      userName: userName || "System",
      performedByRole: actorRole,
      action,
      module,
      details: details || action,
      ipAddress: ipAddress || context.ipAddress || "",
      affectedType: context.affectedType || "",
      affectedId: context.affectedId ? String(context.affectedId) : "",
      previousValue: context.previousValue ?? null,
      newValue: context.newValue ?? null,
      metadata: context.metadata || {},
    });
  } catch (err) {
    console.error("Failed to record audit log:", err.message);
  }
}

module.exports = { sendNotification, logAudit };
