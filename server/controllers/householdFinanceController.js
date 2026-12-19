const mongoose = require("mongoose");
const HouseholdExpense = require("../models/HouseholdExpense");
const HouseholdBudget = require("../models/HouseholdBudget");
const Category = require("../models/Category");
const User = require("../models/User");
const { HttpError, householdHandler } = require("../utils/httpError");
const { canModifyExpense, canDeleteExpense } = require("../utils/householdRoles");
const { notifyHousehold } = require("../utils/householdEvents");
const { logHousehold, categoryName } = require("../utils/householdAudit");
const { diffFields } = require("../utils/auditLogger");

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const idOf = (v) => String(v?._id || v);

const monthRange = (month) => {
  const [year, mon] = month.split("-").map(Number);
  return { start: new Date(Date.UTC(year, mon - 1, 1)), end: new Date(Date.UTC(year, mon, 1)) };
};

const requireMonth = (month) => {
  if (!MONTH_RE.test(String(month || ""))) {
    throw new HttpError(400, "A month query param (YYYY-MM) is required");
  }
  return month;
};

// Version numbers always come from the client as plain integers.
const parseVersion = (raw) => {
  const v = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (!Number.isInteger(v) || v < 0) throw new HttpError(400, "version is required");
  return v;
};

// Categories a household may use: the shared defaults plus any custom category
// created by one of its members.
const householdCategoryFilter = (household) => ({
  $or: [{ userId: null }, { userId: { $in: household.members.map((m) => m.user) } }],
});

const assertCategory = async (household, categoryId, type) => {
  if (!mongoose.isValidObjectId(categoryId)) throw new HttpError(400, "Choose a valid category");
  const category = await Category.findOne({ _id: categoryId, ...householdCategoryFilter(household) }).lean();
  if (!category) throw new HttpError(400, "That category is not available to this household");
  if (type && category.type !== type) {
    throw new HttpError(400, `Category "${category.name}" is not an ${type} category`);
  }
  return category;
};

const decorateExpense = (expense, role, userId) => ({
  ...expense,
  canEdit: canModifyExpense(role, expense.addedBy?._id || expense.addedBy, userId),
  canDelete: canDeleteExpense(role, expense.addedBy?._id || expense.addedBy, userId),
});

const populateExpense = (query) =>
  query.populate("category", "name type color").populate("addedBy", "name");

const conflict = (message, current, extra = {}) =>
  new HttpError(409, message, { code: "VERSION_CONFLICT", current, ...extra });

// What the timeline shows for a shared entry: category by name, date without the time.
const readableExpense = async (e) => ({
  amount: e.amount,
  type: e.type,
  description: e.description,
  date: e.date.toISOString().slice(0, 10),
  category: await categoryName(e.category?._id || e.category),
});

const logExpense = async (req, action, verb, expense, changes) => {
  const { type, amount, category, description } = await readableExpense(expense);
  await logHousehold(req, req.household, {
    action,
    entityType: "Household entry",
    entityId: expense._id,
    description: `${verb} ${type} of ${amount} (${category}${description ? `: ${description}` : ""})`,
    changes,
  });
};

// @route GET /api/households/:id/categories
const getCategories = householdHandler(async (req, res) => {
  const categories = await Category.find(householdCategoryFilter(req.household))
    .sort({ type: 1, name: 1 })
    .lean();
  res.json(categories);
});

// @route GET /api/households/:id/summary?month=YYYY-MM
// Shared totals are always calculated from the entries themselves (never kept
// as a running counter), so simultaneous writes cannot make them drift.
const getSummary = householdHandler(async (req, res) => {
  const month = requireMonth(req.query.month);
  const { start, end } = monthRange(month);
  const household = req.household;

  const [facets] = await HouseholdExpense.aggregate([
    { $match: { household: household._id, date: { $gte: start, $lt: end } } },
    {
      $facet: {
        totals: [{ $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } }],
        byMember: [
          { $match: { type: "expense" } },
          { $group: { _id: "$addedBy", total: { $sum: "$amount" }, count: { $sum: 1 } } },
        ],
        byCategory: [
          { $match: { type: "expense" } },
          { $group: { _id: "$category", total: { $sum: "$amount" } } },
        ],
      },
    },
  ]);

  const totalOf = (type) => facets.totals.find((t) => t._id === type) || { total: 0, count: 0 };
  const income = round2(totalOf("income").total);
  const expense = round2(totalOf("expense").total);

  // Members
  const users = await User.find({ _id: { $in: household.members.map((m) => m.user) } })
    .select("name")
    .lean();
  const nameById = new Map(users.map((u) => [String(u._id), u.name]));
  const spentByMember = new Map(facets.byMember.map((m) => [String(m._id), m]));
  const members = household.members.map((m) => {
    const s = spentByMember.get(String(m.user));
    const spent = round2(s?.total || 0);
    return {
      user: { _id: m.user, name: nameById.get(String(m.user)) || "Former member" },
      role: m.role,
      spent,
      count: s?.count || 0,
      share: expense > 0 ? Math.round((spent / expense) * 100) : 0,
    };
  });
  // Spend from people who have since left still counts towards the total.
  const formerSpend = round2(
    facets.byMember
      .filter((m) => !household.members.some((hm) => String(hm.user) === String(m._id)))
      .reduce((sum, m) => sum + m.total, 0)
  );

  // Budgets vs. actual
  const budgets = await HouseholdBudget.find({ household: household._id, month })
    .populate("category", "name color")
    .lean();
  const spentByCategory = new Map(facets.byCategory.map((c) => [String(c._id), c.total]));
  const budgetRows = budgets
    .filter((b) => b.category)
    .map((b) => {
      const spent = round2(spentByCategory.get(String(b.category._id)) || 0);
      const pct = b.monthlyLimit > 0 ? Math.round((spent / b.monthlyLimit) * 100) : spent > 0 ? 101 : 0;
      const status = pct > 100 ? "OVER" : pct >= 90 ? "CRITICAL" : pct >= 75 ? "WARNING" : "OK";
      return {
        _id: b._id,
        category: b.category,
        month: b.month,
        monthlyLimit: b.monthlyLimit,
        spent,
        remaining: round2(b.monthlyLimit - spent),
        pct,
        status,
        version: b.version,
      };
    })
    .sort((a, b) => b.pct - a.pct);

  const totalLimit = round2(budgetRows.reduce((s, b) => s + b.monthlyLimit, 0));
  const budgetedSpent = round2(budgetRows.reduce((s, b) => s + b.spent, 0));

  res.json({
    month,
    totals: {
      income,
      expense,
      balance: round2(income - expense),
      entries: totalOf("income").count + totalOf("expense").count,
    },
    members,
    formerMembersSpent: formerSpend,
    budgets: budgetRows,
    budgetSummary: {
      totalLimit,
      budgetedSpent,
      remaining: round2(totalLimit - budgetedSpent),
    },
  });
});

// @route GET /api/households/:id/expenses?month=&category=&member=&type=&page=&limit=
const listExpenses = householdHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);

  const filter = { household: req.household._id };
  if (req.query.month) {
    const { start, end } = monthRange(requireMonth(req.query.month));
    filter.date = { $gte: start, $lt: end };
  }
  if (req.query.type && ["income", "expense"].includes(req.query.type)) filter.type = req.query.type;
  if (req.query.category && mongoose.isValidObjectId(req.query.category)) filter.category = req.query.category;
  if (req.query.member && mongoose.isValidObjectId(req.query.member)) filter.addedBy = req.query.member;

  const [expenses, total] = await Promise.all([
    populateExpense(
      HouseholdExpense.find(filter)
        .sort({ date: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
    ).lean(),
    HouseholdExpense.countDocuments(filter),
  ]);

  res.json({
    expenses: expenses.map((e) => decorateExpense(e, req.memberRole, req.user._id)),
    page,
    totalPages: Math.ceil(total / limit),
    total,
  });
});

// @route POST /api/households/:id/expenses
// { amount, type?, category, description?, date?, clientRequestId? }
const createExpense = householdHandler(async (req, res) => {
  const { category, description, date, clientRequestId } = req.body;
  const type = req.body.type || "expense";
  const amount = Number(req.body.amount);

  if (!["income", "expense"].includes(type)) throw new HttpError(400, "Type must be income or expense");
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "Amount must be greater than 0");
  await assertCategory(req.household, category, type);

  const when = date ? new Date(date) : new Date();
  if (Number.isNaN(when.getTime())) throw new HttpError(400, "Enter a valid date");

  const doc = {
    household: req.household._id,
    addedBy: req.user._id,
    amount: round2(amount),
    type,
    category,
    description: description || "",
    date: when,
  };
  if (typeof clientRequestId === "string" && clientRequestId) doc.clientRequestId = clientRequestId.slice(0, 64);

  let created;
  let duplicate = false;
  try {
    created = await HouseholdExpense.create(doc);
  } catch (err) {
    // Same clientRequestId already saved (double click / network retry): return the original.
    if (err.code === 11000 && doc.clientRequestId) {
      created = await HouseholdExpense.findOne({
        household: doc.household,
        clientRequestId: doc.clientRequestId,
      });
      duplicate = true;
    } else {
      throw err;
    }
  }

  const populated = await populateExpense(HouseholdExpense.findById(created._id)).lean();
  if (!duplicate) {
    notifyHousehold(req.household, { type: "expense_created", by: String(req.user._id) });
    await logExpense(req, "CREATE", "Added", created);
  }
  res.status(duplicate ? 200 : 201).json(decorateExpense(populated, req.memberRole, req.user._id));
});

const loadExpenseOr404 = async (req) => {
  if (!mongoose.isValidObjectId(req.params.expenseId)) throw new HttpError(404, "Entry not found");
  const expense = await HouseholdExpense.findOne({
    _id: req.params.expenseId,
    household: req.household._id,
  }).lean();
  if (!expense) throw new HttpError(404, "This entry no longer exists. It may have been deleted by someone else.");
  return expense;
};

const currentExpenseFor = async (req) => {
  const current = await populateExpense(
    HouseholdExpense.findOne({ _id: req.params.expenseId, household: req.household._id })
  ).lean();
  return current ? decorateExpense(current, req.memberRole, req.user._id) : null;
};

// @route PATCH /api/households/:id/expenses/:expenseId
// { version, amount?, type?, category?, description?, date? }
const updateExpense = householdHandler(async (req, res) => {
  const version = parseVersion(req.body.version);
  const existing = await loadExpenseOr404(req);

  if (!canModifyExpense(req.memberRole, existing.addedBy, req.user._id)) {
    throw new HttpError(403, "You can only edit entries you added");
  }

  const $set = {};
  if (req.body.amount !== undefined) {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "Amount must be greater than 0");
    $set.amount = round2(amount);
  }
  if (req.body.type !== undefined) {
    if (!["income", "expense"].includes(req.body.type)) throw new HttpError(400, "Type must be income or expense");
    $set.type = req.body.type;
  }
  if (req.body.description !== undefined) $set.description = String(req.body.description).trim();
  if (req.body.date !== undefined) {
    const when = new Date(req.body.date);
    if (Number.isNaN(when.getTime())) throw new HttpError(400, "Enter a valid date");
    $set.date = when;
  }
  if (req.body.category !== undefined || $set.type) {
    const categoryId = req.body.category !== undefined ? req.body.category : existing.category;
    await assertCategory(req.household, categoryId, $set.type || existing.type);
    $set.category = categoryId;
  }

  // The write only succeeds if nobody changed the entry since the client loaded it.
  const updated = await HouseholdExpense.findOneAndUpdate(
    { _id: existing._id, household: req.household._id, version },
    { $set, $inc: { version: 1 } },
    { new: true, runValidators: true }
  );

  if (!updated) {
    const current = await currentExpenseFor(req);
    if (!current) throw new HttpError(404, "This entry was deleted by someone else.");
    throw conflict("Someone else changed this entry while you were editing. The latest values have been loaded.", current);
  }

  const populated = await populateExpense(HouseholdExpense.findById(updated._id)).lean();
  notifyHousehold(req.household, { type: "expense_updated", by: String(req.user._id) });
  const before = await readableExpense(existing);
  const changes = diffFields(before, await readableExpense(updated), Object.keys(before));
  if (Object.keys(changes).length) await logExpense(req, "UPDATE", "Edited", updated, changes);
  res.json(decorateExpense(populated, req.memberRole, req.user._id));
});

// @route DELETE /api/households/:id/expenses/:expenseId?version=N
const deleteExpense = householdHandler(async (req, res) => {
  const version = parseVersion(req.query.version ?? req.body?.version);
  const existing = await loadExpenseOr404(req).catch((err) => {
    // Already deleted by someone else: deleting is idempotent.
    if (err.status === 404) return null;
    throw err;
  });
  if (!existing) return res.json({ message: "Entry already deleted" });

  if (!canDeleteExpense(req.memberRole, existing.addedBy, req.user._id)) {
    throw new HttpError(403, "You can only delete entries you added");
  }

  const deleted = await HouseholdExpense.findOneAndDelete({
    _id: existing._id,
    household: req.household._id,
    version,
  });

  if (!deleted) {
    const current = await currentExpenseFor(req);
    if (!current) return res.json({ message: "Entry already deleted" });
    throw conflict("This entry was edited by someone else, so it was not deleted. Review the latest version first.", current);
  }

  notifyHousehold(req.household, { type: "expense_deleted", by: String(req.user._id) });
  await logExpense(req, "DELETE", "Deleted", deleted);
  res.json({ message: "Entry deleted" });
});

// @route POST /api/households/:id/budgets
// { category, month, monthlyLimit, version? }  – version is required when a budget already exists
const upsertBudget = householdHandler(async (req, res) => {
  const { category, month } = req.body;
  const monthlyLimit = Number(req.body.monthlyLimit);

  requireMonth(month);
  if (!Number.isFinite(monthlyLimit) || monthlyLimit < 0) {
    throw new HttpError(400, "Monthly limit must be 0 or more");
  }
  await assertCategory(req.household, category, "expense");

  const populateBudget = (q) => q.populate("category", "name color").lean();
  const key = { household: req.household._id, category, month };
  const existing = await HouseholdBudget.findOne(key).lean();

  if (existing) {
    const staleMsg =
      "This category already has a budget that someone else may have changed. The latest version has been loaded.";
    if (req.body.version === undefined || Number(req.body.version) !== existing.version) {
      throw conflict(staleMsg, await populateBudget(HouseholdBudget.findById(existing._id)));
    }
    const updated = await HouseholdBudget.findOneAndUpdate(
      { _id: existing._id, version: existing.version },
      { $set: { monthlyLimit, updatedBy: req.user._id }, $inc: { version: 1 } },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw conflict(staleMsg, await populateBudget(HouseholdBudget.findById(existing._id)));
    }
    notifyHousehold(req.household, { type: "budget_updated", by: String(req.user._id) });
    if (existing.monthlyLimit !== updated.monthlyLimit) {
      await logHousehold(req, req.household, {
        action: "UPDATE",
        entityType: "Household budget",
        entityId: updated._id,
        description: `Changed the ${month} ${await categoryName(category)} budget`,
        changes: { limit: { from: existing.monthlyLimit, to: updated.monthlyLimit } },
      });
    }
    return res.json(await populateBudget(HouseholdBudget.findById(updated._id)));
  }

  try {
    const created = await HouseholdBudget.create({ ...key, monthlyLimit, updatedBy: req.user._id });
    notifyHousehold(req.household, { type: "budget_updated", by: String(req.user._id) });
    await logHousehold(req, req.household, {
      action: "CREATE",
      entityType: "Household budget",
      entityId: created._id,
      description: `Set a ${month} ${await categoryName(category)} budget of ${created.monthlyLimit}`,
    });
    return res.status(201).json(await populateBudget(HouseholdBudget.findById(created._id)));
  } catch (err) {
    // Two people created the same budget at the same moment; the unique index let only one win.
    if (err.code === 11000) {
      throw conflict(
        "Someone else just set a budget for this category. The latest version has been loaded.",
        await populateBudget(HouseholdBudget.findOne(key))
      );
    }
    throw err;
  }
});

// @route DELETE /api/households/:id/budgets/:budgetId?version=N
const deleteBudget = householdHandler(async (req, res) => {
  const version = parseVersion(req.query.version ?? req.body?.version);
  const { budgetId } = req.params;
  if (!mongoose.isValidObjectId(budgetId)) throw new HttpError(404, "Budget not found");

  const deleted = await HouseholdBudget.findOneAndDelete({
    _id: budgetId,
    household: req.household._id,
    version,
  });

  if (!deleted) {
    const current = await HouseholdBudget.findOne({ _id: budgetId, household: req.household._id })
      .populate("category", "name color")
      .lean();
    if (!current) return res.json({ message: "Budget already deleted" });
    throw conflict("This budget was changed by someone else, so it was not deleted.", current);
  }

  notifyHousehold(req.household, { type: "budget_deleted", by: String(req.user._id) });
  await logHousehold(req, req.household, {
    action: "DELETE",
    entityType: "Household budget",
    entityId: deleted._id,
    description: `Deleted the ${deleted.month} ${await categoryName(deleted.category)} budget of ${deleted.monthlyLimit}`,
  });
  res.json({ message: "Budget deleted" });
});

module.exports = {
  getCategories,
  getSummary,
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  upsertBudget,
  deleteBudget,
};
