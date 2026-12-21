const AuditLog = require("../models/AuditLog");

const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
const makeFilter = (query) => {
  const filter = {};
  const { module, search, employee, action, from, to, status } = query;
  if (module && module !== "All") filter.module = module;
  if (employee) filter.userName = { $regex: employee, $options: "i" };
  const actionFilters = [];
  if (action) actionFilters.push({ action: { $regex: action, $options: "i" } });
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) filter.createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
  }
  if (status === "Failed")
    actionFilters.push({ action: { $regex: "(FAIL|ERROR)", $options: "i" } });
  if (status === "Success")
    actionFilters.push({ action: { $not: /(FAIL|ERROR)/i } });
  if (actionFilters.length)
    filter.$and = [...(filter.$and || []), ...actionFilters];
  if (search)
    filter.$or = [
      { action: { $regex: search, $options: "i" } },
      { userName: { $regex: search, $options: "i" } },
      { details: { $regex: search, $options: "i" } },
      { affectedType: { $regex: search, $options: "i" } },
      { affectedId: { $regex: search, $options: "i" } },
    ];
  return filter;
};

const getAuditLogs = async (req, res) => {
  try {
    const filter = makeFilter(req.query);
    if (req.query.export === "csv") {
      const logs = await AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .limit(10000)
        .lean();
      const headers = [
        "Timestamp",
        "Actor",
        "Role",
        "Module",
        "Action",
        "Affected type",
        "Affected ID",
        "Previous value",
        "New value",
        "Details",
        "IP address",
      ];
      const lines = logs.map((log) =>
        [
          log.createdAt?.toISOString(),
          log.userName,
          log.performedByRole,
          log.module,
          log.action,
          log.affectedType,
          log.affectedId,
          JSON.stringify(log.previousValue),
          JSON.stringify(log.newValue),
          log.details,
          log.ipAddress,
        ]
          .map(csvCell)
          .join(","),
      );
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="audit-logs.csv"',
      );
      return res.send([headers.map(csvCell).join(","), ...lines].join("\r\n"));
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate("performedBy", "name email avatar role")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);
    res.json({
      logs,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getAuditLogs };
