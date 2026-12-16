const asyncHandler = require("../middleware/asyncHandler");
const { fetchRate } = require("./currencyController");
const { parseRange } = require("../reports/period");
const { buildReport } = require("../reports/builder");
const { transactionsCsv } = require("../reports/csv");
const { renderPdf } = require("../reports/pdf");

const CURRENCIES = ["GBP", "USD", "EUR", "NPR", "INR", "PKR", "AUD", "CAD", "JPY"];

const prepare = async (req, purpose) => {
  let range;
  try {
    range = parseRange(req.query.from, req.query.to);
  } catch (err) {
    return { error: err };
  }
  const requested = String(req.query.currency || req.user.currency || "GBP").toUpperCase();
  const currency = CURRENCIES.includes(requested) ? requested : "GBP";
  const rate = await fetchRate("GBP", currency);
  const report = await buildReport({ user: req.user, range, currency, rate, purpose });
  return { report, range };
};

// @desc    Report data for the on-screen preview
// @route   GET /api/reports/preview?from=YYYY-MM-DD&to=YYYY-MM-DD&currency=GBP
// @access  Private
const previewReport = asyncHandler(async (req, res) => {
  const { report, error } = await prepare(req, "preview");
  if (error) return res.status(error.status || 400).json({ message: error.message });
  return res.json(report);
});

// @desc    Download a report as PDF or CSV
// @route   GET /api/reports/download?format=pdf|csv&from=...&to=...&currency=GBP
// @access  Private
const downloadReport = asyncHandler(async (req, res) => {
  const format = String(req.query.format || "pdf").toLowerCase();
  if (!["pdf", "csv"].includes(format)) {
    return res.status(400).json({ message: "Format must be pdf or csv." });
  }
  const { report, range, error } = await prepare(req, format);
  if (error) return res.status(error.status || 400).json({ message: error.message });

  const name = `ledger-report-${range.from}_to_${range.to}.${format}`;
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    return res.send(transactionsCsv(report));
  }
  res.setHeader("Content-Type", "application/pdf");
  const doc = renderPdf(report);
  doc.on("error", () => res.destroy());
  return doc.pipe(res);
});

module.exports = { previewReport, downloadReport };
