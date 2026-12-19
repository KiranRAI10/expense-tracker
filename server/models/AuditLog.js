const mongoose = require("mongoose");

// Append-only record of who did what. Entries can be created and read, but never
// changed or removed through Mongoose: every update/delete path is rejected below.
// (Raw driver access or database admin rights can still bypass this, so for real
// tamper-resistance also restrict the database user to insert/find on this collection.)
const auditLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    // Set for changes to a shared household: every current member can see the entry,
    // and userId is the person who made the change.
    householdId: { type: mongoose.Schema.Types.ObjectId, ref: "Household", immutable: true },
    action: { type: String, required: true, immutable: true, trim: true },
    entityType: { type: String, required: true, immutable: true, trim: true },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    description: { type: String, required: true, immutable: true, maxlength: 500 },
    changes: { type: mongoose.Schema.Types.Mixed, default: {}, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ householdId: 1, createdAt: -1 });

const rejectChange = () => {
  throw new Error("Audit log entries are append-only and cannot be modified or deleted");
};

auditLogSchema.pre("save", function () {
  if (!this.isNew) rejectChange();
});
auditLogSchema.pre(
  [
    "updateOne",
    "updateMany",
    "replaceOne",
    "findOneAndUpdate",
    "findOneAndReplace",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ],
  { document: false, query: true },
  rejectChange
);
auditLogSchema.pre("deleteOne", { document: true, query: false }, rejectChange);
auditLogSchema.pre("updateOne", { document: true, query: false }, rejectChange);
auditLogSchema.pre("bulkWrite", rejectChange);

module.exports = mongoose.model("AuditLog", auditLogSchema);
