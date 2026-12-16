const mongoose = require("mongoose");

const householdExpenseSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Household",
      required: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0.01, "Amount must be greater than 0"],
    },
    type: {
      type: String,
      enum: ["income", "expense"],
      default: "expense",
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: [200, "Description must be 200 characters or fewer"],
    },
    date: { type: Date, required: true, default: Date.now },
    // Optimistic-concurrency counter: every update must quote the version it saw.
    version: { type: Number, default: 0 },
    // Optional client-generated id so a retried / double-clicked "add" request
    // cannot create the same entry twice.
    clientRequestId: { type: String, maxlength: 64 },
  },
  { timestamps: true, versionKey: false }
);

householdExpenseSchema.index({ household: 1, date: -1 });
householdExpenseSchema.index(
  { household: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } }
);

module.exports = mongoose.model("HouseholdExpense", householdExpenseSchema);
