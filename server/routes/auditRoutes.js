
const express = require("express");

const router = express.Router();

const {
  getAuditLogs,
} = require("../controllers/auditController");

// Get audit activity timeline
router.get("/", getAuditLogs);

module.exports = router;
