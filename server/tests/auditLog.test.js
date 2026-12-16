const test = require("node:test");
const assert = require("node:assert");
const mongoose = require("mongoose");

// No database needed: the append-only hooks reject before any query is sent.
mongoose.set("bufferCommands", false);
const AuditLog = require("../models/AuditLog");
const { diffFields, pick } = require("../utils/auditLogger");

const id = () => new mongoose.Types.ObjectId();
const APPEND_ONLY = /append-only/;

test("audit entries cannot be updated or deleted through Mongoose", async () => {
  for (const op of [
    "updateOne",
    "updateMany",
    "replaceOne",
    "findOneAndUpdate",
    "findOneAndReplace",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ]) {
    await assert.rejects(() => AuditLog[op]({}, {}).exec(), APPEND_ONLY, op);
  }
  await assert.rejects(() => AuditLog.bulkWrite([{ deleteOne: { filter: {} } }]), APPEND_ONLY);
});

test("an existing audit document cannot be saved again or deleted", async () => {
  const doc = new AuditLog({
    userId: id(),
    action: "CREATE",
    entityType: "Transaction",
    entityId: id(),
    description: "test",
  });
  doc.isNew = false;
  await assert.rejects(() => doc.save(), APPEND_ONLY);
  await assert.rejects(() => doc.deleteOne(), APPEND_ONLY);
});

test("diffFields reports only changed fields", () => {
  const cat = id();
  const diff = diffFields(
    { amount: 5, description: "a", category: cat, date: new Date("2026-01-01") },
    { amount: 7, description: "a", category: cat, date: new Date("2026-01-01") },
    ["amount", "description", "category", "date"]
  );
  assert.deepStrictEqual(diff, { amount: { from: 5, to: 7 } });
});

test("pick returns plain values for ObjectIds", () => {
  const cat = id();
  assert.strictEqual(pick({ category: cat }, ["category"]).category, cat.toString());
});
