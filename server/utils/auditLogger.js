const AuditLog = require("../models/AuditLog");

/**
 * Writes one audit entry. Auditing is best-effort: a failure is logged but never
 * breaks the request the user actually made, so callers can simply `await logAudit(...)`
 * (or fire and forget with `void logAudit(...)`).
 */
const logAudit = async ({ userId, householdId, action, entityType, entityId, description, changes = {} }) => {
  try {
    if (!userId || !action || !entityType || !entityId || !description) {
      throw new Error("Required audit log information is missing");
    }
    return await AuditLog.create({ userId, householdId, action, entityType, entityId, description, changes });
  } catch (error) {
    console.error("Audit logging failed:", error.message);
    return null;
  }
};

const plain = (v) => (v && typeof v.toString === "function" && v._bsontype ? v.toString() : v);

// Picks the given fields from a document/object as plain values.
const pick = (doc, fields) => {
  const src = doc && typeof doc.toObject === "function" ? doc.toObject() : doc || {};
  return Object.fromEntries(fields.map((f) => [f, plain(src[f])]));
};

// { field: { from, to } } for every listed field whose value changed.
const diffFields = (before, after, fields) => {
  const a = pick(before, fields);
  const b = pick(after, fields);
  const out = {};
  fields.forEach((f) => {
    const from = a[f] instanceof Date ? a[f].toISOString() : a[f];
    const to = b[f] instanceof Date ? b[f].toISOString() : b[f];
    if (JSON.stringify(from) !== JSON.stringify(to)) out[f] = { from, to };
  });
  return out;
};

module.exports = { logAudit, pick, diffFields };
