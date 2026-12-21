const escapeHtml = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const formatDate = (value) => {
  if (!value) return "";
  const match = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const date = match
    ? new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};

const eventLabels = {
  project_assigned: "A project has been assigned to you",
  project_lead_assigned: "You are leading a project",
  project_deadline_changed: "A project deadline has changed",
  sprint_assigned: "A sprint has been assigned to you",
  sprint_deadline_changed: "A sprint date has changed",
  sprint_started: "Your sprint has started",
  task_assigned: "A task has been assigned to you",
  task_reassigned: "A task has been reassigned to you",
  task_deadline_changed: "A task deadline has changed",
  task_changes_requested: "Changes have been requested on your task",
  bug_assigned: "A bug has been assigned to you",
  bug_reassigned: "A bug has been reassigned to you",
};

const assignmentPath = (eventType, sourceId) => {
  if (eventType.startsWith("project_"))
    return `/employee/projects/${encodeURIComponent(String(sourceId))}`;
  if (eventType.startsWith("sprint_"))
    return `/employee/sprints/${encodeURIComponent(String(sourceId))}`;
  if (eventType.startsWith("task_"))
    return `/employee/tasks/${encodeURIComponent(String(sourceId))}`;
  if (eventType.startsWith("bug_")) return "/employee/bugs";
  return "/employee/dashboard";
};

const getFrontendUrl = () => {
  const configuredUrl = String(
    process.env.FRONTEND_URL || process.env.PUBLIC_APP_URL || "",
  ).trim();
  let parsed;
  try {
    parsed = new URL(configuredUrl);
  } catch {
    throw new Error(
      "A valid FRONTEND_URL is required to generate assignment links.",
    );
  }
  const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(
    parsed.hostname,
  );
  if (
    parsed.protocol !== "https:" &&
    (process.env.NODE_ENV === "production" || !isLocalHost)
  ) {
    throw new Error("Assignment email frontend URL must use HTTPS.");
  }
  return parsed.origin;
};

function buildAssignmentEmail({
  eventType,
  recipient,
  actor,
  source,
  project,
  details = {},
}) {
  const label = eventLabels[eventType] || "You have a new assignment";
  const sourceType = source.type;
  const title = source.title || source.name || source.key || "Assignment";
  const frontendUrl = getFrontendUrl();
  const path = assignmentPath(eventType, source.id);
  const viewUrl = `${frontendUrl}${path}`;
  const actorName = actor?.name || "KaizenSprint Admin";
  const projectName = project?.name || "";
  const projectKey = project?.key || "";
  const rows = [];
  if (source.key || source.code)
    rows.push(["Reference", source.key || source.code]);
  if (projectName)
    rows.push([
      "Project",
      `${projectName}${projectKey ? ` (${projectKey})` : ""}`,
    ]);
  if (source.priority || source.severity)
    rows.push(["Priority", source.priority || source.severity]);
  if (source.startDate) rows.push(["Start date", formatDate(source.startDate)]);
  if (source.dueDate || source.endDate)
    rows.push([
      sourceType === "task" ? "Due date" : "End date",
      formatDate(source.dueDate || source.endDate),
    ]);
  if (source.status) rows.push(["Status", source.status]);
  if (details.feedback) rows.push(["Request", details.feedback]);
  const detailRows = rows
    .map(
      ([key, value]) =>
        `<tr><td style="padding:10px 0;color:#64748b;font-size:13px;border-bottom:1px solid #eef2ff;width:130px">${escapeHtml(key)}</td><td style="padding:10px 0;color:#1e293b;font-size:13px;font-weight:600;border-bottom:1px solid #eef2ff">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const safeName = escapeHtml(recipient.name || "there");
  const safeTitle = escapeHtml(title);
  const safeLabel = escapeHtml(label);
  const safeActor = escapeHtml(actorName);
  const subject = `${label}: ${title}`.replace(/[\r\n\t]+/g, " ").slice(0, 240);

  const htmlContent = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f4f7ff;font-family:Poppins,Arial,sans-serif;color:#172554"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7ff;padding:32px 12px"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #e5eafe;border-radius:20px;overflow:hidden"><tr><td style="padding:24px 32px;background:linear-gradient(115deg,#2563eb,#6d5ce8);color:#fff"><div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">KAIZENSPRINT</div><div style="margin-top:6px;font-size:13px;color:#e0e7ff">Project delivery, in sync</div></td></tr><tr><td style="padding:32px"><div style="display:inline-block;padding:7px 11px;border-radius:999px;background:#eef2ff;color:#4f46e5;font-size:12px;font-weight:700">${safeLabel}</div><h1 style="margin:16px 0 8px;font-size:23px;line-height:1.35;color:#111827">${safeTitle}</h1><p style="margin:0 0 22px;font-size:14px;line-height:1.7;color:#475569">Hi ${safeName}, ${safeLabel.toLowerCase()}. ${safeActor} made this update in KaizenSprint.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${detailRows}</table><p style="margin:26px 0 0"><a href="${escapeHtml(viewUrl)}" style="display:inline-block;padding:12px 20px;border-radius:11px;background:linear-gradient(115deg,#2563eb,#6d5ce8);color:#fff;text-decoration:none;font-size:14px;font-weight:700">View assignment</a></p><p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#94a3b8">This link opens KaizenSprint and requires your signed-in account. If you believe this assignment is unexpected, contact your administrator.</p></td></tr><tr><td style="padding:18px 32px;background:#fafbff;border-top:1px solid #eef2ff;color:#94a3b8;font-size:11px">KaizenSprint · Project workspace notifications</td></tr></table></td></tr></table></body></html>`;
  return { subject, htmlContent };
}

module.exports = { buildAssignmentEmail };
