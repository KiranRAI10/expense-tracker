const { round2 } = require("./text");

const MONTHS =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

// Parts of a sentence that contain numbers which are dates / periods, not money.
const DATE_PATTERNS = [
  /\b\d{4}-\d{1,2}(?:-\d{1,2})?\b/g,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
  /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g,
  /\b(?:last|past|previous|next|coming)\s+\d+\s+(?:days?|weeks?|months?|years?)\b/g,
  /\b\d+\s+(?:days?|weeks?|months?|years?)\s+(?:ago|back|earlier)\b/g,
  new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\s*(?:k\\b|,\\d{3}))`, "gi"),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\b`, "gi"),
  new RegExp(`\\b(?:${MONTHS})\\.?\\s+(?:19|20)\\d{2}\\b`, "gi"),
  /\b\d{1,2}(?:st|nd|rd|th)\b/gi,
  /\b(?:in|during|year|since|throughout)\s+(?:19|20)\d{2}\b/gi,
];

// Replaces date-like substrings with spaces (same length, so indexes stay valid).
const maskDates = (text) => {
  let out = String(text);
  DATE_PATTERNS.forEach((re) => {
    out = out.replace(re, (m) => " ".repeat(m.length));
  });
  return out;
};

const AMOUNT_RE =
  /(?:(?<sym>[$£€₹])|\b(?<code>rs\.?|inr|usd|gbp|eur|npr|pkr)\s*)?\s*(?<num>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+,\d{1,2}(?!\d)|\d+(?:\.\d+)?)\s*(?<mult>k\b|thousand\b|lakhs?\b|lacs?\b|million\b)?\s*(?<cur>rupees?|dollars?|bucks?|pounds?|quid|euros?|usd|gbp|eur|inr|npr|pkr)?(?![a-z0-9])/gi;

const MULTIPLIERS = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, million: 1e6 };

// All money-looking numbers in a message, best candidate first.
const findAmounts = (text) => {
  const masked = maskDates(text);
  const found = [];
  let m;
  AMOUNT_RE.lastIndex = 0;
  while ((m = AMOUNT_RE.exec(masked)) !== null) {
    if (m[0].trim() === "") {
      AMOUNT_RE.lastIndex += 1;
      continue;
    }
    const g = m.groups;
    // "12,50" is a decimal comma; "1,200" is a thousands separator
    const num = /^\d+,\d{1,2}$/.test(g.num) ? g.num.replace(",", ".") : g.num.replace(/,/g, "");
    let value = parseFloat(num);
    if (!Number.isFinite(value)) continue;
    if (g.mult) value *= MULTIPLIERS[g.mult.toLowerCase()] || 1;

    const before = masked.slice(0, m.index).toLowerCase();
    const after = masked.slice(m.index + m[0].length).trimStart().toLowerCase();
    let score = 0;
    if (g.sym || g.code || g.cur) score += 6;
    if (/(?:\bfor|\bof|\bworth|\bat|\bwas|@|=)\s*$/.test(before)) score += 3;
    if (/^x\b/.test(after)) score -= 4;
    const nextWord = after.match(/^([a-z]+)/)?.[1];
    // "2 coffees" -> the 2 is a quantity, not the price
    if (nextWord && nextWord.length > 3 && nextWord.endsWith("s") && !g.cur) score -= 3;

    found.push({
      value: round2(value),
      raw: m[0].trim(),
      index: m.index + (m[0].length - m[0].trimStart().length),
      length: m[0].trim().length,
      score,
    });
  }
  return found.sort((a, b) => b.score - a.score || a.index - b.index);
};

const extractAmount = (text) => {
  const all = findAmounts(text);
  return all.length ? all[0] : null;
};

// "top 5 expenses", "last 10 transactions" -> 5 / 10
const extractLimit = (text) => {
  const lower = String(text).toLowerCase();
  const m =
    lower.match(/\b(?:top|first|biggest|largest|highest|latest|recent|last)\s+(\d{1,2})\b(?!\s*(?:days?|weeks?|months?|years?))/) ||
    lower.match(/\b(\d{1,2})\s+(?:transactions?|expenses?|entries|purchases?|items?|payments?)\b/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 50 ? n : null;
};

module.exports = { findAmounts, extractAmount, extractLimit, maskDates, MONTHS };
