const express = require("express");
const { protect } = require("../middleware/auth");
const { getAuditLogs } = require("../controllers/auditController");

const router = express.Router();

// Read-only: audit entries are created by the server, never through the API.
router.get("/", protect, getAuditLogs);

module.exports = router;
