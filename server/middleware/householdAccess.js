const mongoose = require("mongoose");
const Household = require("../models/Household");
const { HttpError, householdHandler } = require("../utils/httpError");
const { can } = require("../utils/householdRoles");

// Loads the household named by :id, makes sure the logged-in user is a member
// and (optionally) that their role grants `permission`.
//   sets req.household  – lean household document
//   sets req.memberRole – the caller's role in it
// Non-members get a 404 so household ids cannot be probed.
const withHousehold = (permission = "household:read") =>
  householdHandler(async (req, res, next) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Household not found");

    const household = await Household.findOne({ _id: id, "members.user": req.user._id }).lean();
    if (!household) throw new HttpError(404, "Household not found");

    const me = household.members.find((m) => String(m.user) === String(req.user._id));
    if (!can(me.role, permission)) {
      throw new HttpError(403, "Your role does not allow this action");
    }

    req.household = household;
    req.memberRole = me.role;
    return next();
  });

module.exports = { withHousehold };
