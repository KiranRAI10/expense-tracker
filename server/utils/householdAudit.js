const Category = require("../models/Category");
const User = require("../models/User");
const { logAudit } = require("./auditLogger");

// One audit entry for a change to a shared household, made by the logged-in user.
const logHousehold = (req, household, entry) =>
  logAudit({
    ...entry,
    userId: req.user._id,
    householdId: household._id,
    description: entry.description.slice(0, 500),
  });

const userName = async (id) => (await User.findById(id).select("name").lean())?.name || "a former member";

const categoryName = async (id) => (await Category.findById(id).select("name").lean())?.name || "Deleted category";

module.exports = { logHousehold, userName, categoryName };
