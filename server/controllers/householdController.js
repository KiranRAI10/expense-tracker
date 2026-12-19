const crypto = require("crypto");
const Household = require("../models/Household");
const HouseholdExpense = require("../models/HouseholdExpense");
const HouseholdBudget = require("../models/HouseholdBudget");
const User = require("../models/User");
const { HttpError, householdHandler } = require("../utils/httpError");
const {
  PERMISSIONS,
  can,
  canAssignRole,
  canRemoveMember,
} = require("../utils/householdRoles");
const { notifyHousehold } = require("../utils/householdEvents");
const { logAudit } = require("../utils/auditLogger");
const { logHousehold, userName } = require("../utils/householdAudit");

const MAX_MEMBERS = 20;
const MAX_RETRIES = 5;

const newInviteCode = () => crypto.randomBytes(4).toString("hex").toUpperCase();

// Create a document with a unique invite code (retry on the rare collision).
const withUniqueInviteCode = async (fn) => {
  for (let i = 0; i < 5; i += 1) {
    try {
      return await fn(newInviteCode());
    } catch (err) {
      const dupCode = err.code === 11000 && err.keyPattern?.inviteCode;
      if (!dupCode) throw err;
    }
  }
  throw new HttpError(500, "Could not generate an invite code, please try again");
};

// Serialise a household for the client, hiding the invite code from roles
// that cannot manage it.
const serialize = async (household, userId) => {
  const me = household.members.find((m) => String(m.user) === String(userId));
  const users = await User.find({ _id: { $in: household.members.map((m) => m.user) } })
    .select("name email")
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));

  return {
    _id: household._id,
    name: household.name,
    owner: household.owner,
    version: household.version,
    membersVersion: household.membersVersion,
    createdAt: household.createdAt,
    myRole: me?.role,
    permissions: PERMISSIONS[me?.role] || [],
    inviteCode: can(me?.role, "invite:manage") ? household.inviteCode : undefined,
    members: household.members.map((m) => ({
      user: byId.get(String(m.user)) || { _id: m.user, name: "Unknown user" },
      role: m.role,
      joinedAt: m.joinedAt,
    })),
  };
};

/**
 * Optimistic-concurrency update of the members array.
 * Reads the household, lets `build(h)` return the new members array (or null
 * for "nothing to do"), then writes only if `membersVersion` is unchanged.
 * If another request got in first the loop re-reads and re-validates against
 * the fresh data, so two simultaneous membership changes can never overwrite
 * each other or bypass a permission check.
 */
const updateMembers = async (householdId, build) => {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const h = await Household.findById(householdId).lean();
    if (!h) throw new HttpError(404, "Household not found");

    const result = build(h); // may throw HttpError
    if (!result) return { household: h, changed: false };

    const set = { members: result.members };
    if (result.owner) set.owner = result.owner;

    const updated = await Household.findOneAndUpdate(
      { _id: householdId, membersVersion: h.membersVersion },
      { $set: set, $inc: { membersVersion: 1 } },
      { new: true }
    ).lean();

    if (updated) return { household: updated, changed: true, previous: h };
  }
  throw new HttpError(409, "The household is being changed by several people at once. Please try again.", {
    code: "VERSION_CONFLICT",
  });
};

const roleOf = (h, userId) => h.members.find((m) => String(m.user) === String(userId))?.role;

// @route GET /api/households
const listHouseholds = householdHandler(async (req, res) => {
  const households = await Household.find({ "members.user": req.user._id })
    .sort({ createdAt: -1 })
    .lean();

  res.json(
    households.map((h) => ({
      _id: h._id,
      name: h.name,
      myRole: roleOf(h, req.user._id),
      memberCount: h.members.length,
      createdAt: h.createdAt,
    }))
  );
});

// @route POST /api/households   { name }
const createHousehold = householdHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) throw new HttpError(400, "Household name is required");

  const household = await withUniqueInviteCode((inviteCode) =>
    Household.create({
      name,
      owner: req.user._id,
      inviteCode,
      members: [{ user: req.user._id, role: "owner" }],
    })
  );

  await logHousehold(req, household, {
    action: "CREATE",
    entityType: "Household",
    entityId: household._id,
    description: `Created the household "${household.name}"`,
  });
  res.status(201).json(await serialize(household.toObject(), req.user._id));
});

// @route POST /api/households/join   { inviteCode }
// Idempotent: joining twice (or from two tabs at once) adds the user only once.
const joinHousehold = householdHandler(async (req, res) => {
  const inviteCode = String(req.body.inviteCode || "").trim().toUpperCase();
  if (!inviteCode) throw new HttpError(400, "Invite code is required");

  const found = await Household.findOne({ inviteCode }).select("_id").lean();
  if (!found) throw new HttpError(404, "Invalid invite code");

  const { household, changed } = await updateMembers(found._id, (h) => {
    if (roleOf(h, req.user._id)) return null; // already a member
    if (h.members.length >= MAX_MEMBERS) {
      throw new HttpError(400, `A household can have at most ${MAX_MEMBERS} members`);
    }
    return {
      members: [...h.members, { user: req.user._id, role: "member", joinedAt: new Date() }],
    };
  });

  if (changed) {
    notifyHousehold(household, { type: "member_joined", by: String(req.user._id) });
    await logHousehold(req, household, {
      action: "CREATE",
      entityType: "Household member",
      entityId: req.user._id,
      description: "Joined the household",
    });
  }
  res.status(changed ? 201 : 200).json(await serialize(household, req.user._id));
});

// @route GET /api/households/:id
const getHousehold = householdHandler(async (req, res) => {
  res.json(await serialize(req.household, req.user._id));
});

// @route PATCH /api/households/:id   { name, version }
const updateHousehold = householdHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) throw new HttpError(400, "Household name is required");
  if (!Number.isInteger(req.body.version)) {
    throw new HttpError(400, "version is required");
  }

  const updated = await Household.findOneAndUpdate(
    { _id: req.household._id, version: req.body.version },
    { $set: { name }, $inc: { version: 1 } },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) {
    const current = await Household.findById(req.household._id).lean();
    throw new HttpError(409, "Someone else changed this household. The latest version has been loaded.", {
      code: "VERSION_CONFLICT",
      current: current ? await serialize(current, req.user._id) : null,
    });
  }

  notifyHousehold(updated, { type: "household_updated", by: String(req.user._id) });
  if (updated.name !== req.household.name) {
    await logHousehold(req, updated, {
      action: "UPDATE",
      entityType: "Household",
      entityId: updated._id,
      description: "Renamed the household",
      changes: { name: { from: req.household.name, to: updated.name } },
    });
  }
  res.json(await serialize(updated, req.user._id));
});

// @route DELETE /api/households/:id   (owner only)
const deleteHousehold = householdHandler(async (req, res) => {
  const deleted = await Household.findOneAndDelete({ _id: req.household._id, owner: req.user._id });
  if (!deleted) throw new HttpError(403, "Only the owner can delete this household");

  await Promise.all([
    HouseholdExpense.deleteMany({ household: deleted._id }),
    HouseholdBudget.deleteMany({ household: deleted._id }),
  ]);

  notifyHousehold(deleted, { type: "household_deleted", by: String(req.user._id) });
  // No members are left to read a household entry, so this one goes on the owner's own timeline.
  await logAudit({
    userId: req.user._id,
    action: "DELETE",
    entityType: "Household",
    entityId: deleted._id,
    description: `Deleted the household "${deleted.name}"`,
  });
  res.json({ message: "Household deleted" });
});

// @route POST /api/households/:id/invite/regenerate
const regenerateInvite = householdHandler(async (req, res) => {
  const updated = await withUniqueInviteCode((inviteCode) =>
    Household.findByIdAndUpdate(req.household._id, { $set: { inviteCode } }, { new: true }).lean()
  );
  await logHousehold(req, updated, {
    action: "UPDATE",
    entityType: "Household",
    entityId: updated._id,
    description: "Generated a new invite code",
  });
  res.json({ inviteCode: updated.inviteCode });
});

// @route PATCH /api/households/:id/members/:userId   { role }
const updateMemberRole = householdHandler(async (req, res) => {
  const { userId } = req.params;
  const { role } = req.body;

  if (String(userId) === String(req.user._id)) {
    throw new HttpError(400, "You cannot change your own role");
  }
  if (!["admin", "member", "viewer"].includes(role)) {
    throw new HttpError(400, "Role must be admin, member or viewer");
  }

  const { household, changed, previous } = await updateMembers(req.household._id, (h) => {
    const actorRole = roleOf(h, req.user._id);
    const targetRole = roleOf(h, userId);
    if (!actorRole) throw new HttpError(403, "You are no longer a member of this household");
    if (!targetRole) throw new HttpError(404, "That person is no longer in this household");
    if (!canAssignRole(actorRole, targetRole, role)) {
      throw new HttpError(403, "You are not allowed to give that role to this member");
    }
    if (targetRole === role) return null;
    return {
      members: h.members.map((m) => (String(m.user) === String(userId) ? { ...m, role } : m)),
    };
  });

  if (changed) {
    notifyHousehold(household, { type: "member_role_changed", by: String(req.user._id) });
    await logHousehold(req, household, {
      action: "UPDATE",
      entityType: "Household member",
      entityId: userId,
      description: `Changed the role of ${await userName(userId)}`,
      changes: { role: { from: roleOf(previous, userId), to: role } },
    });
  }
  res.json(await serialize(household, req.user._id));
});

// @route DELETE /api/households/:id/members/:userId   (self = leave)
const removeMember = householdHandler(async (req, res) => {
  const { userId } = req.params;
  const isSelf = String(userId) === String(req.user._id);

  const { household, changed, previous } = await updateMembers(req.household._id, (h) => {
    const actorRole = roleOf(h, req.user._id);
    const targetRole = roleOf(h, userId);
    if (!actorRole) throw new HttpError(403, "You are no longer a member of this household");
    if (!targetRole) return null; // already gone – idempotent

    if (isSelf) {
      if (targetRole === "owner") {
        throw new HttpError(400, "Transfer ownership or delete the household before leaving");
      }
    } else if (!canRemoveMember(actorRole, targetRole)) {
      throw new HttpError(403, "You are not allowed to remove this member");
    }
    return { members: h.members.filter((m) => String(m.user) !== String(userId)) };
  });

  // Tell everyone, including the person who was removed.
  if (changed) {
    notifyHousehold(previous, { type: "member_removed", by: String(req.user._id) });
    await logHousehold(req, previous, {
      action: "DELETE",
      entityType: "Household member",
      entityId: userId,
      description: isSelf ? "Left the household" : `Removed ${await userName(userId)} from the household`,
    });
  }
  res.json({ message: isSelf ? "You left the household" : "Member removed" });
});

// @route POST /api/households/:id/transfer-ownership   { userId }
const transferOwnership = householdHandler(async (req, res) => {
  const { userId } = req.body;
  if (String(userId) === String(req.user._id)) {
    throw new HttpError(400, "You already own this household");
  }

  const { household, changed } = await updateMembers(req.household._id, (h) => {
    if (roleOf(h, req.user._id) !== "owner") {
      throw new HttpError(403, "Only the owner can transfer ownership");
    }
    if (!roleOf(h, userId)) throw new HttpError(404, "That person is not in this household");
    return {
      owner: userId,
      members: h.members.map((m) => {
        if (String(m.user) === String(userId)) return { ...m, role: "owner" };
        if (String(m.user) === String(req.user._id)) return { ...m, role: "admin" };
        return m;
      }),
    };
  });

  if (changed) {
    notifyHousehold(household, { type: "ownership_transferred", by: String(req.user._id) });
    await logHousehold(req, household, {
      action: "UPDATE",
      entityType: "Household member",
      entityId: userId,
      description: `Transferred ownership to ${await userName(userId)}`,
    });
  }
  res.json(await serialize(household, req.user._id));
});

module.exports = {
  listHouseholds,
  createHousehold,
  joinHousehold,
  getHousehold,
  updateHousehold,
  deleteHousehold,
  regenerateInvite,
  updateMemberRole,
  removeMember,
  transferOwnership,
};
