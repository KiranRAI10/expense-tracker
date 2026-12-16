const express = require("express");
const router = express.Router();
const { previewReport, downloadReport } = require("../controllers/reportController");
const { protect } = require("../middleware/auth");
const { simpleRateLimit } = require("../middleware/simpleRateLimit");

router.use(protect);

router.get("/preview", previewReport);
// building a PDF is the heaviest thing the API does, so limit repeat downloads per user
router.get("/download", simpleRateLimit({ windowMs: 60_000, max: 20 }), downloadReport);

module.exports = router;
