// Money and text formatting for report files.

// Currencies whose symbol exists in the PDF's built-in font. Others print as "INR 1,234.56".
const SYMBOLS = new Set(["GBP", "USD", "EUR", "CAD", "AUD", "JPY"]);

const money = (amount, currency = "GBP") => {
  const n = Number.isFinite(amount) ? amount : 0;
  if (SYMBOLS.has(currency)) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: currency === "JPY" ? 0 : 2,
      maximumFractionDigits: currency === "JPY" ? 0 : 2,
    }).format(n);
  }
  return `${currency} ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
};

const percent = (n) => `${Math.round(n * 10) / 10}%`;

// The PDF's built-in font covers Latin-1 plus a few punctuation marks; anything else would print as junk.
const pdfSafe = (value) =>
  String(value ?? "").replace(/[^ -~ -ÿ€–—‘’“”•…]/g, "?");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

module.exports = { money, percent, pdfSafe, round2 };
