const mongoose = require("mongoose");
const EmailNotification = require("../models/EmailNotification");
const User = require("../models/User");
const Project = require("../models/Project");
const Sprint = require("../models/Sprint");
const Task = require("../models/Task");
const Bug = require("../models/Bug");
const EmailService = require("../infrastructure/email/EmailService");
const {
  buildAssignmentEmail,
} = require("../infrastructure/email/assignmentEmailTemplates");

const sources = { project: Project, sprint: Sprint, task: Task, bug: Bug };
const MAX_ATTEMPTS = 6;
const LOCK_MS = 180_000;
let workerTimer;
let workerRunning = false;

const idOf = (value) => String(value?._id || value || "");
const isActiveEmployee = (user) =>
  user &&
  String(user.role || "").toLowerCase() === "employee" &&
  !user.deletedAt &&
  (!user.accountStatus ||
    String(user.accountStatus).toLowerCase() === "active") &&
  (!user.status || String(user.status).toLowerCase() === "active");

async function queueAssignmentEmail({
  eventType,
  sourceType,
  sourceId,
  recipientIds,
  actorId,
  details = {},
  eventVersion,
}) {
  try {
    if (!sources[sourceType] || !mongoose.isValidObjectId(sourceId)) return;
    const source = await sources[sourceType].findById(sourceId).lean();
    if (!source) return;
    const version = Number(
      eventVersion ?? source.emailNotificationVersion ?? source.__v ?? 0,
    );
    const recipients = [
      ...new Set(
        (recipientIds || [])
          .map(idOf)
          .filter((id) => mongoose.isValidObjectId(id)),
      ),
    ];
    for (const recipientId of recipients) {
      if (
        !(await recipientStillAssigned(
          { sourceType, eventType, recipientId },
          source,
        ))
      )
        continue;
      const recipient = await User.findById(recipientId).lean();
      if (!isActiveEmployee(recipient)) continue;
      try {
        await EmailNotification.updateOne(
          {
            dedupeKey: `${eventType}:${sourceType}:${sourceId}:${version}:${recipientId}`,
          },
          {
            $setOnInsert: {
              eventType,
              sourceType,
              sourceId,
              recipientId,
              actorId: mongoose.isValidObjectId(actorId) ? actorId : undefined,
              details,
              nextAttemptAt: new Date(),
              status: "pending",
            },
          },
          { upsert: true },
        );
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
    }
  } catch (error) {
    // The business write has already succeeded; queue outages must not turn it into an API failure.
    console.error("[Email queue] Could not persist assignment notification.");
  }
}

async function recipientStillAssigned(job, source) {
  const recipientId = String(job.recipientId);
  switch (job.sourceType) {
    case "project":
      if (job.eventType === "project_lead_assigned")
        return idOf(source.lead) === recipientId;
      if (job.eventType === "project_deadline_changed")
        return (
          idOf(source.lead) === recipientId ||
          (source.members || []).some((id) => idOf(id) === recipientId)
        );
      return (source.members || []).some((id) => idOf(id) === recipientId);
    case "sprint":
      return (
        (source.members || []).some((id) => idOf(id) === recipientId) &&
        (job.eventType !== "sprint_started" || source.status === "active")
      );
    case "task":
      return [source.assigneeId, ...(source.assigneeIds || [])].some(
        (assigneeId) => idOf(assigneeId) === recipientId,
      );
    case "bug":
      return idOf(source.assignedTo) === recipientId;
    default:
      return false;
  }
}

async function claimNext() {
  const now = new Date();
  return EmailNotification.findOneAndUpdate(
    {
      $or: [
        { status: "pending", nextAttemptAt: { $lte: now } },
        { status: "processing", lockedUntil: { $lte: now } },
      ],
    },
    {
      $set: {
        status: "processing",
        lockedUntil: new Date(now.getTime() + LOCK_MS),
      },
      $inc: { attempts: 1 },
    },
    { new: true, sort: { nextAttemptAt: 1, createdAt: 1 } },
  );
}

async function processOne() {
  const job = await claimNext();
  if (!job) return false;
  const recipient = await User.findById(job.recipientId).lean();
  const Source = sources[job.sourceType];
  const source = await Source.findById(job.sourceId).lean();
  if (
    !isActiveEmployee(recipient) ||
    !source ||
    !(await recipientStillAssigned(job, source))
  ) {
    await EmailNotification.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "failed",
          lockedUntil: null,
          lastError: "Recipient is no longer eligible for this assignment.",
        },
      },
    );
    return true;
  }

  try {
    const actor = job.actorId
      ? await User.findById(job.actorId).select("name role").lean()
      : null;
    let project = null;
    const projectId =
      job.sourceType === "project" ? source._id : source.projectId;
    if (projectId)
      project = await Project.findById(projectId).select("name key").lean();
    const entity = {
      type: job.sourceType,
      id: source._id,
      title: source.title || source.name,
      name: source.name,
      key: source.key || source.taskId || source.bugId,
      code: source.sprintId || source.sprintCode,
      priority: source.priority,
      severity: source.severity,
      startDate: source.startDate,
      endDate: source.endDate,
      dueDate: source.dueDate,
      status: source.status || source.workflowStatus,
      projectId: source.projectId,
    };
    const { subject, htmlContent } = buildAssignmentEmail({
      eventType: job.eventType,
      recipient,
      actor,
      source: entity,
      project,
      details: job.details,
    });
    const result = await EmailService.sendAssignmentEmail({
      toEmail: recipient.email,
      toName: recipient.name,
      subject,
      htmlContent,
      disableClickTracking: true,
    });
    if (!result?.delivered) {
      const deliveryError = new Error(
        result?.error || "Brevo API delivery failed.",
      );
      deliveryError.code = result?.errorCode || "BREVO_API_ERROR";
      deliveryError.retryable = result?.retryable !== false;
      throw deliveryError;
    }
    await EmailNotification.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "sent",
          sentAt: new Date(),
          providerMessageId: result.messageId || "",
          lastError: "",
          lockedUntil: null,
        },
      },
    );
  } catch (error) {
    const failed = error?.retryable === false || job.attempts >= MAX_ATTEMPTS;
    const backoff = Math.min(
      60 * 60_000,
      30_000 * 2 ** Math.max(0, job.attempts - 1),
    );
    const safeError = String(
      error?.code || error?.name || "BREVO_API_ERROR",
    ).slice(0, 120);
    await EmailNotification.updateOne(
      { _id: job._id },
      {
        $set: {
          status: failed ? "failed" : "pending",
          nextAttemptAt: new Date(Date.now() + backoff),
          lockedUntil: null,
          lastError: safeError,
        },
      },
    );
  }
  return true;
}

async function tick() {
  if (workerRunning || mongoose.connection.readyState !== 1) return;
  workerRunning = true;
  try {
    for (let i = 0; i < 10; i += 1) {
      if (!(await processOne())) break;
    }
  } catch (error) {
    console.error("[Email queue] Worker cycle failed.");
  } finally {
    workerRunning = false;
  }
}

async function startEmailNotificationWorker() {
  if (workerTimer) return;
  await EmailNotification.createIndexes();
  workerTimer = setInterval(tick, 5_000);
  workerTimer.unref?.();
  console.info("[Email queue] Worker started.");
  void tick();
}

module.exports = { queueAssignmentEmail, startEmailNotificationWorker };
