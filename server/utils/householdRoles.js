// Pure role / permission rules for shared households (no DB access, easy to test).
//
//   owner  – everything, incl. deleting the household and transferring ownership
//   admin  – manage budgets, invite code, members/viewers, edit/delete any expense
//   member – add expenses, edit/delete their own expenses
//   viewer – read only

const ROLES = ["owner", "admin", "member", "viewer"];
const RANK = { viewer: 1, member: 2, admin: 3, owner: 4 };

const VIEWER = ["household:read"];
const MEMBER = [...VIEWER, "expense:create", "expense:edit:own", "expense:delete:own"];
const ADMIN = [
  ...MEMBER,
  "expense:edit:any",
  "expense:delete:any",
  "budget:manage",
  "member:manage",
  "invite:manage",
  "household:update",
];
const OWNER = [...ADMIN, "household:delete", "ownership:transfer"];

const PERMISSIONS = { viewer: VIEWER, member: MEMBER, admin: ADMIN, owner: OWNER };

const can = (role, permission) => Boolean(PERMISSIONS[role]?.includes(permission));

const canModifyExpense = (role, expenseAddedBy, userId) => {
  if (can(role, "expense:edit:any")) return true;
  return can(role, "expense:edit:own") && String(expenseAddedBy) === String(userId);
};

const canDeleteExpense = (role, expenseAddedBy, userId) => {
  if (can(role, "expense:delete:any")) return true;
  return can(role, "expense:delete:own") && String(expenseAddedBy) === String(userId);
};

// Can `actorRole` change a member currently at `targetRole` to `newRole`?
// Owners are never changed here (use ownership transfer instead).
const canAssignRole = (actorRole, targetRole, newRole) => {
  if (!RANK[actorRole] || !RANK[targetRole] || !RANK[newRole]) return false;
  if (newRole === "owner" || targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") {
    return RANK[targetRole] < RANK.admin && RANK[newRole] < RANK.admin;
  }
  return false;
};

// Can `actorRole` remove a member at `targetRole`? (Leaving is handled separately.)
const canRemoveMember = (actorRole, targetRole) => {
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return RANK[targetRole] < RANK.admin;
  return false;
};

module.exports = {
  ROLES,
  PERMISSIONS,
  can,
  canModifyExpense,
  canDeleteExpense,
  canAssignRole,
  canRemoveMember,
};
