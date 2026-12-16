const Category = require("../models/Category");
const Transaction = require("../models/Transaction");
const Budget = require("../models/Budget");
const User = require("../models/User");
const asyncHandler = require("../middleware/asyncHandler");
const { logAudit, pick, diffFields } = require("../utils/auditLogger");

const CATEGORY_FIELDS = ["name", "type", "color"];

// @desc    Get all categories available to the logged-in user (default + their own, minus hidden)
// @route   GET /api/categories
// @access  Private
const getCategories = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("hiddenCategories").lean();
  const hidden = user?.hiddenCategories || [];

  const categories = await Category.find({
    _id: { $nin: hidden },
    $or: [{ userId: null }, { userId: req.user._id }],
  }).sort({ type: 1, name: 1 });

  res.json(categories);
});

// @desc    Create a custom category
// @route   POST /api/categories
// @access  Private
const createCategory = asyncHandler(async (req, res) => {
  const { name, type, color } = req.body;

  if (!name || !type) {
    res.status(400);
    throw new Error("Name and type are required");
  }

  const category = await Category.create({
    userId: req.user._id,
    name: name.trim(),
    type,
    color: color || (type === "income" ? "#3F7259" : "#C1533E"),
  });

  void logAudit({
    userId: req.user._id,
    action: "CREATE",
    entityType: "Category",
    entityId: category._id,
    description: `Created ${category.type} category "${category.name}"`,
    changes: { after: pick(category, CATEGORY_FIELDS) },
  });

  res.status(201).json(category);
});

// @desc    Update a custom category (default categories cannot be edited)
// @route   PUT /api/categories/:id
// @access  Private
const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);

  if (!category) {
    res.status(404);
    throw new Error("Category not found");
  }

  if (!category.userId || category.userId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error("You can only edit your own custom categories");
  }

  const before = pick(category, CATEGORY_FIELDS);
  const { name, color, type } = req.body;
  if (name) category.name = name.trim();
  if (color) category.color = color;
  if (type) category.type = type;

  await category.save();
  const changes = diffFields(before, category, CATEGORY_FIELDS);
  if (Object.keys(changes).length > 0) {
    void logAudit({
      userId: req.user._id,
      action: "UPDATE",
      entityType: "Category",
      entityId: category._id,
      description: `Edited category "${category.name}" (${Object.keys(changes).join(", ")})`,
      changes,
    });
  }
  res.json(category);
});

// @desc    Delete or hide a category (supports cascade=reassign or cascade=delete)
// @route   DELETE /api/categories/:id?cascade=reassign|delete
// @access  Private
const deleteCategory = asyncHandler(async (req, res) => {
  const { cascade } = req.query;
  const category = await Category.findById(req.params.id);

  if (!category) {
    res.status(404);
    throw new Error("Category not found");
  }

  // Case 1: Default shared category (userId is null)
  // Instead of completely blocking the user, hide it for this user
  if (!category.userId) {
    const txCount = await Transaction.countDocuments({
      userId: req.user._id,
      category: category._id,
    });

    if (txCount > 0 && !cascade) {
      return res.status(400).json({
        message: `This category is used in ${txCount} of your transaction(s). Choose whether to reassign them or delete them.`,
        hasTransactions: true,
        transactionCount: txCount,
        isDefault: true,
      });
    }

    // Reassign or delete user transactions linked to this default category
    if (cascade === "reassign") {
      const fallbackName = category.type === "income" ? "Other Income" : "Other Expense";
      let fallback = await Category.findOne({
        name: fallbackName,
        $or: [{ userId: null }, { userId: req.user._id }],
        _id: { $ne: category._id },
      });

      if (!fallback) {
        fallback = await Category.create({
          userId: req.user._id,
          name: fallbackName,
          type: category.type,
          color: "#7A7A7A",
        });
      }

      await Transaction.updateMany(
        { userId: req.user._id, category: category._id },
        { category: fallback._id }
      );
    } else if (cascade === "delete") {
      await Transaction.deleteMany({ userId: req.user._id, category: category._id });
    }

    await Budget.deleteMany({ userId: req.user._id, category: category._id });

    // Hide for this user
    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { hiddenCategories: category._id },
    });

    return res.json({ message: "Category removed from your list" });
  }

  // Case 2: Custom user category
  if (category.userId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error("You can only delete your own custom categories");
  }

  const txCount = await Transaction.countDocuments({ category: category._id });

  if (txCount > 0 && !cascade) {
    return res.status(400).json({
      message: `This category is used in ${txCount} transaction(s). Choose whether to reassign them to 'Other ${
        category.type === "income" ? "Income" : "Expense"
      }' or delete them with the category.`,
      hasTransactions: true,
      transactionCount: txCount,
      isDefault: false,
    });
  }

  if (cascade === "reassign") {
    const fallbackName = category.type === "income" ? "Other Income" : "Other Expense";
    let fallback = await Category.findOne({
      name: fallbackName,
      $or: [{ userId: null }, { userId: req.user._id }],
      _id: { $ne: category._id },
    });

    if (!fallback) {
      fallback = await Category.create({
        userId: req.user._id,
        name: fallbackName,
        type: category.type,
        color: "#7A7A7A",
      });
    }

    await Transaction.updateMany(
      { category: category._id },
      { category: fallback._id }
    );
  } else if (cascade === "delete") {
    await Transaction.deleteMany({ category: category._id });
  }

  await Budget.deleteMany({ category: category._id });
  await category.deleteOne();
  void logAudit({
    userId: req.user._id,
    action: "DELETE",
    entityType: "Category",
    entityId: category._id,
    description: `Deleted category "${category.name}"${cascade ? ` (transactions: ${cascade})` : ""}`,
    changes: { before: pick(category, CATEGORY_FIELDS) },
  });

  res.json({ message: "Category deleted successfully" });
});

// @desc    Restore all hidden default categories for logged-in user
// @route   POST /api/categories/restore-defaults
// @access  Private
const restoreDefaultCategories = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(req.user._id, { $set: { hiddenCategories: [] } });
  res.json({ message: "All default categories have been restored." });
});

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  restoreDefaultCategories,
};
