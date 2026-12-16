const asyncHandler = require("../middleware/asyncHandler");
const { handleMessage, buildDigest } = require("../chat/engine");

// @desc    Chat with the finance assistant (rule-based – no external AI service)
// @route   POST /api/chat    { message, context? }
// @access  Private
// Returns { response, intent, action, data, suggestions, month, context }.
// `context` is opaque to the client: send it back with the next message so the
// assistant remembers what you were talking about.
const chat = asyncHandler(async (req, res) => {
  const { message, context } = req.body;
  if (!message || typeof message !== "string" || !message.trim()) {
    res.status(400);
    throw new Error("Message is required");
  }
  res.json(await handleMessage({ user: req.user, message, context }));
});

// @desc    Short "what needs attention" summary shown when the chat opens
// @route   GET /api/chat/digest
// @access  Private
const digest = asyncHandler(async (req, res) => {
  res.json(await buildDigest({ user: req.user }));
});

module.exports = { chat, digest };
