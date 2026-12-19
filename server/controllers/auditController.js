const AuditLog = require("../models/AuditLog");
const Household = require("../models/Household");
const User = require("../models/User");
const asyncHandler = require("../middleware/asyncHandler");

// @desc    Activity timeline: the user's own changes plus those in households
//          they currently belong to (newest first)
// @route   GET /api/audit?search=&page=&limit=
// @access  Private
const getAuditLogs = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
  const search = String(req.query.search || "").trim().slice(0, 100);

  const households = await Household.find({ "members.user": req.user._id }).select("name").lean();
  const visible = {
    $or: [
      { userId: req.user._id, householdId: null },
      { householdId: { $in: households.map((h) => h._id) } },
    ],
  };
  const filter = { $and: [visible] };
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$and.push({
      $or: ["action", "entityType", "description"].map((field) => ({
        [field]: { $regex: escaped, $options: "i" },
      })),
    });
  }

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  // Household entries also say which household and who did it.
  const actors = await User.find({ _id: { $in: logs.filter((l) => l.householdId).map((l) => l.userId) } })
    .select("name")
    .lean();
  const actorName = new Map(actors.map((u) => [String(u._id), u.name]));
  const householdName = new Map(households.map((h) => [String(h._id), h.name]));
  const rows = logs.map((l) =>
    l.householdId
      ? {
          ...l,
          household: householdName.get(String(l.householdId)),
          actor: String(l.userId) === String(req.user._id) ? "You" : actorName.get(String(l.userId)) || "Former member",
        }
      : l
  );

  res.json({ logs: rows, page, totalPages: Math.ceil(total / limit), total });
});

module.exports = { getAuditLogs };
