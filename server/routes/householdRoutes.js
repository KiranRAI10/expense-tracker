const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { withHousehold } = require("../middleware/householdAccess");
const { simpleRateLimit } = require("../middleware/simpleRateLimit");
const h = require("../controllers/householdController");
const f = require("../controllers/householdFinanceController");

router.use(protect);

// Households
router.route("/").get(h.listHouseholds).post(h.createHousehold);
router.post("/join", simpleRateLimit({ windowMs: 60_000, max: 10 }), h.joinHousehold);

router
  .route("/:id")
  .get(withHousehold("household:read"), h.getHousehold)
  .patch(withHousehold("household:update"), h.updateHousehold)
  .delete(withHousehold("household:delete"), h.deleteHousehold);

router.post("/:id/invite/regenerate", withHousehold("invite:manage"), h.regenerateInvite);

// Members (finer-grained rules are enforced inside the controller, atomically)
router.post("/:id/transfer-ownership", withHousehold("ownership:transfer"), h.transferOwnership);
router.patch("/:id/members/:userId", withHousehold("member:manage"), h.updateMemberRole);
router.delete("/:id/members/:userId", withHousehold("household:read"), h.removeMember);

// Shared finances
router.get("/:id/categories", withHousehold("household:read"), f.getCategories);
router.get("/:id/summary", withHousehold("household:read"), f.getSummary);

router
  .route("/:id/expenses")
  .get(withHousehold("household:read"), f.listExpenses)
  .post(withHousehold("expense:create"), f.createExpense);
// edit/delete: members may only touch their own entries – checked in the controller
router
  .route("/:id/expenses/:expenseId")
  .patch(withHousehold("household:read"), f.updateExpense)
  .delete(withHousehold("household:read"), f.deleteExpense);

router.post("/:id/budgets", withHousehold("budget:manage"), f.upsertBudget);
router.delete("/:id/budgets/:budgetId", withHousehold("budget:manage"), f.deleteBudget);

module.exports = router;
