const mongoose = require("mongoose");

const householdBudgetSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Household",
      required: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    month: {
      // format: "YYYY-MM"
      type: String,
      required: true,
      match: [/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be in YYYY-MM format"],
    },
    monthlyLimit: {
      type: Number,
      required: true,
      min: [0, "Limit cannot be negative"],
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    version: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

// One budget per category per month per household – also makes simultaneous
// "create" requests safe (the second one fails with a duplicate-key error).
householdBudgetSchema.index({ household: 1, category: 1, month: 1 }, { unique: true });

module.exports = mongoose.model("HouseholdBudget", householdBudgetSchema);
