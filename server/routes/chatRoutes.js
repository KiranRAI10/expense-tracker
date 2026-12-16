const express = require("express");
const router = express.Router();
const { chat, digest } = require("../controllers/chatController");
const { protect } = require("../middleware/auth");

router.use(protect);

router.post("/", chat);
router.get("/digest", digest);

module.exports = router;
