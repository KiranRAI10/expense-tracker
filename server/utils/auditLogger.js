
const AuditLog = require("../models/AuditLog");

/**
 * Creates an audit log entry.
 * Existing audit records should never be overwritten.
 */
const logAudit = async ({
  userId,
  action,
  entityType,
  entityId,
  description,
  changes = {},
}) => {
  try {
    if (!userId || !action || !entityType || !entityId || !description) {
      throw new Error("Required audit log information is missing");
    }

    const auditEntry = new AuditLog({
      userId,
      action,
      entityType,
      entityId,
      description,
      changes,
    });

    return await auditEntry.save();
  } catch (error) {
    console.error("Audit logging failed:", error);
    throw error;
  }
};

module.exports = logAudit;
