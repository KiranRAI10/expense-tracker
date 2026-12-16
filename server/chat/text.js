// Small text helpers shared by the chat engine (no external dependencies).

const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

// Very small stemmer: enough to treat "groceries"/"grocery" and "expenses"/"expense" alike.
const stem = (word) => {
  const w = String(word || "").toLowerCase();
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};

const tokenize = (text) =>
  normalize(text)
    .replace(/[^a-z0-9'\s]/g, " ")
    .split(" ")
    .filter(Boolean);

const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[b.length];
};

const STOPWORDS = new Set(
  (
    "a an the and or of to for on in at by with from my me i is are was were be been am it its this that these those " +
    "add log record enter put save spent spend paid pay bought buy got get received earned earn income expense " +
    "under as into category cat today yesterday tomorrow ago last next week month year day days some just new " +
    "rs usd gbp eur inr npr pkr dollars dollar rupees rupee pounds pound euros euro bucks buck"
  ).split(" ")
);

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

module.exports = { normalize, stem, tokenize, levenshtein, STOPWORDS, capitalize, round2 };
