const AuditLog = require("../models/AuditLog");
const asyncHandler = require("../middleware/asyncHandler");

// @desc    Activity timeline for the logged-in user (newest first)
// @route   GET /api/audit?search=&page=&limit=
// @access  Private
const getAuditLogs = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
  const search = String(req.query.search || "").trim().slice(0, 100);

  const filter = { userId: req.user._id };
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = ["action", "entityType", "description"].map((field) => ({
      [field]: { $regex: escaped, $options: "i" },
    }));
  }

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  res.json({ logs, page, totalPages: Math.ceil(total / limit), total });
});

module.exports = { getAuditLogs };
