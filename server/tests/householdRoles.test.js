// Run with:  node --test server/tests   (Node 18+, no extra packages needed)
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  can,
  canAssignRole,
  canRemoveMember,
  canModifyExpense,
  canDeleteExpense,
} = require("../utils/householdRoles");

test("viewer is read-only", () => {
  assert.equal(can("viewer", "household:read"), true);
  assert.equal(can("viewer", "expense:create"), false);
  assert.equal(can("viewer", "budget:manage"), false);
});

test("member can add expenses but not manage budgets or members", () => {
  assert.equal(can("member", "expense:create"), true);
  assert.equal(can("member", "budget:manage"), false);
  assert.equal(can("member", "member:manage"), false);
});

test("admin manages budgets/members; only owner deletes or transfers", () => {
  assert.equal(can("admin", "budget:manage"), true);
  assert.equal(can("admin", "member:manage"), true);
  assert.equal(can("admin", "household:delete"), false);
  assert.equal(can("admin", "ownership:transfer"), false);
  assert.equal(can("owner", "household:delete"), true);
});

test("members can only edit/delete their own entries; admins can touch any", () => {
  assert.equal(canModifyExpense("member", "u1", "u1"), true);
  assert.equal(canModifyExpense("member", "u1", "u2"), false);
  assert.equal(canDeleteExpense("member", "u1", "u2"), false);
  assert.equal(canModifyExpense("admin", "u1", "u2"), true);
  assert.equal(canModifyExpense("viewer", "u1", "u1"), false);
});

test("role assignment rules", () => {
  assert.equal(canAssignRole("owner", "member", "admin"), true);
  assert.equal(canAssignRole("owner", "admin", "viewer"), true);
  assert.equal(canAssignRole("owner", "member", "owner"), false); // use transfer
  assert.equal(canAssignRole("owner", "owner", "member"), false);
  assert.equal(canAssignRole("admin", "member", "viewer"), true);
  assert.equal(canAssignRole("admin", "member", "admin"), false); // cannot create admins
  assert.equal(canAssignRole("admin", "admin", "member"), false); // cannot demote peers
  assert.equal(canAssignRole("member", "viewer", "member"), false);
  assert.equal(canAssignRole("admin", "member", "nonsense"), false);
});

test("member removal rules", () => {
  assert.equal(canRemoveMember("owner", "admin"), true);
  assert.equal(canRemoveMember("owner", "owner"), false);
  assert.equal(canRemoveMember("admin", "member"), true);
  assert.equal(canRemoveMember("admin", "admin"), false);
  assert.equal(canRemoveMember("member", "viewer"), false);
});
