const mongoose = require("mongoose");
const { ROLES } = require("../utils/householdRoles");

const memberSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ROLES, default: "member" },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const householdSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Household name is required"],
      trim: true,
      maxlength: [60, "Household name must be 60 characters or fewer"],
    },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    members: { type: [memberSchema], default: [] },
    inviteCode: { type: String, required: true, unique: true },
    // Optimistic-concurrency counters.
    //  version        – guards the household's own settings (name)
    //  membersVersion – guards the members array (join / role change / remove)
    version: { type: Number, default: 0 },
    membersVersion: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

householdSchema.index({ "members.user": 1 });

module.exports = mongoose.model("Household", householdSchema);
