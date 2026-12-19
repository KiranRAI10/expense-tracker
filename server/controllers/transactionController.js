const Transaction = require("../models/Transaction");
const Category = require("../models/Category");
const asyncHandler = require("../middleware/asyncHandler");
const { recalculateAfterTransaction } = require("./budgetMonitorController");
const { logAudit, pick, diffFields } = require("../utils/auditLogger");

const TX_FIELDS = ["amount", "type", "category", "description", "date"];

// Helper: build a date range for a given "YYYY-MM" month string
const monthRange = (month) => {
  const [year, mon] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, mon - 1, 1));
  const end = new Date(Date.UTC(year, mon, 1));
  return { start, end };
};

// Only the shared defaults and the user's own categories may be used.
const assertOwnCategory = async (categoryId, userId, res) => {
  const found = await Category.exists({ _id: categoryId, $or: [{ userId: null }, { userId }] });
  if (!found) {
    res.status(400);
    throw new Error("Selected category does not exist");
  }
};

// @desc    Get transactions for logged-in user (supports filters)
// @route   GET /api/transactions?month=YYYY-MM&category=&type=&search=&page=&limit=
// @access  Private
const getTransactions = asyncHandler(async (req, res) => {
  const { month, category, type, search } = req.query;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 50;

  const filter = { userId: req.user._id };

  if (month) {
    const { start, end } = monthRange(month);
    filter.date = { $gte: start, $lt: end };
  }
  if (category) filter.category = category;
  if (type) filter.type = type;
  if (search) {
    // match the text literally, not as a regular expression
    const literal = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.description = { $regex: literal, $options: "i" };
  }

  const [transactions, total] = await Promise.all([
    Transaction.find(filter)
      .populate("category", "name type color")
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Transaction.countDocuments(filter),
  ]);

  res.json({
    transactions,
    page,
    totalPages: Math.ceil(total / limit),
    total,
  });
});

// @desc    Create a transaction
// @route   POST /api/transactions
// @access  Private
const createTransaction = asyncHandler(async (req, res) => {
  const { amount, type, category, description, date } = req.body;

  if (!amount || !type || !category) {
    res.status(400);
    throw new Error("Amount, type, and category are required");
  }

  await assertOwnCategory(category, req.user._id, res);

  const transaction = await Transaction.create({
    userId: req.user._id,
    amount,
    type,
    category,
    description,
    date: date || Date.now(),
  });

  const populated = await transaction.populate("category", "name type color");

  const txDate = new Date(transaction.date);
  const monthStr = `${txDate.getUTCFullYear()}-${String(txDate.getUTCMonth() + 1).padStart(2, "0")}`;
  void recalculateAfterTransaction(req.user._id, monthStr, req.user.currency);
  void logAudit({
    userId: req.user._id,
    action: "CREATE",
    entityType: "Transaction",
    entityId: transaction._id,
    description: `Added ${type} of ${amount}${description ? ` (${description})` : ""}`,
    changes: { after: pick(transaction, TX_FIELDS) },
  });

  res.status(201).json(populated);
});

// @desc    Update a transaction
// @route   PUT /api/transactions/:id
// @access  Private
const updateTransaction = asyncHandler(async (req, res) => {
  const transaction = await Transaction.findById(req.params.id);

  if (!transaction) {
    res.status(404);
    throw new Error("Transaction not found");
  }
  if (transaction.userId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error("Not authorized to edit this transaction");
  }

  const before = pick(transaction, TX_FIELDS);
  const { amount, type, category, description, date } = req.body;
  if (amount !== undefined) transaction.amount = amount;
  if (type) transaction.type = type;
  if (category) {
    await assertOwnCategory(category, req.user._id, res);
    transaction.category = category;
  }
  if (description !== undefined) transaction.description = description;
  if (date) transaction.date = date;

  await transaction.save();
  // Diff before populating, otherwise `category` becomes an object instead of an id.
  const changes = diffFields(before, transaction, TX_FIELDS);
  const populated = await transaction.populate("category", "name type color");

  const txDate = new Date(transaction.date);
  const monthStr = `${txDate.getUTCFullYear()}-${String(txDate.getUTCMonth() + 1).padStart(2, "0")}`;
  void recalculateAfterTransaction(req.user._id, monthStr, req.user.currency);
  if (Object.keys(changes).length > 0) {
    void logAudit({
      userId: req.user._id,
      action: "UPDATE",
      entityType: "Transaction",
      entityId: transaction._id,
      description: `Edited transaction (${Object.keys(changes).join(", ")})`,
      changes,
    });
  }

  res.json(populated);
});

// @desc    Delete a transaction
// @route   DELETE /api/transactions/:id
// @access  Private
const deleteTransaction = asyncHandler(async (req, res) => {
  const transaction = await Transaction.findById(req.params.id);

  if (!transaction) {
    res.status(404);
    throw new Error("Transaction not found");
  }
  if (transaction.userId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error("Not authorized to delete this transaction");
  }

  const txDate = new Date(transaction.date);
  const monthStr = `${txDate.getUTCFullYear()}-${String(txDate.getUTCMonth() + 1).padStart(2, "0")}`;

  await transaction.deleteOne();
  void recalculateAfterTransaction(req.user._id, monthStr, req.user.currency);
  void logAudit({
    userId: req.user._id,
    action: "DELETE",
    entityType: "Transaction",
    entityId: transaction._id,
    description: `Deleted ${transaction.type} of ${transaction.amount}${
      transaction.description ? ` (${transaction.description})` : ""
    }`,
    changes: { before: pick(transaction, TX_FIELDS) },
  });

  res.json({ message: "Transaction deleted" });
});

module.exports = {
  getTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  monthRange,
};
