// Finds the category a message refers to – without an LLM.
// Order of trust: the category's own name  >  typo-tolerant name  >  the user's own history
// (what they filed "lunch" under before)  >  a built-in synonym list.

const { normalize, stem, tokenize, levenshtein, STOPWORDS, capitalize } = require("./text");

// `hints` are matched against the user's category names, so renamed/custom categories still work.
const GROUPS = [
  {
    hints: ["dining", "restaurant", "eating"],
    words: [
      "lunch", "dinner", "breakfast", "brunch", "restaurant", "cafe", "coffee", "tea", "pizza", "burger",
      "takeaway", "takeout", "snack", "meal", "food", "drinks", "pub", "bar", "mcdonalds", "kfc", "starbucks",
    ],
  },
  {
    hints: ["grocer", "supermarket", "food"],
    words: [
      "grocery", "supermarket", "vegetables", "veggies", "fruit", "milk", "bread", "eggs", "tesco", "lidl",
      "aldi", "sainsburys", "walmart", "costco", "food",
    ],
  },
  {
    hints: ["transport", "travel", "commute"],
    words: [
      "uber", "taxi", "cab", "bus", "train", "metro", "tube", "fuel", "petrol", "diesel", "parking", "flight",
      "fare", "commute", "lyft", "toll", "gas",
    ],
  },
  { hints: ["rent", "housing", "mortgage"], words: ["rent", "mortgage", "landlord", "lease"] },
  {
    hints: ["utilit", "bills"],
    words: ["electricity", "electric", "water", "wifi", "internet", "broadband", "phone", "mobile", "heating", "bills", "bill"],
  },
  {
    hints: ["entertain", "fun", "leisure"],
    words: ["movie", "movies", "cinema", "concert", "game", "games", "gaming", "theatre", "party", "bowling"],
  },
  {
    hints: ["health", "medical", "fitness"],
    words: ["doctor", "medicine", "pharmacy", "dentist", "hospital", "gym", "medical", "prescription", "clinic"],
  },
  {
    hints: ["shop", "clothing", "personal"],
    words: ["clothes", "shoes", "amazon", "ebay", "shirt", "jacket", "electronics", "gadget", "mall", "jeans"],
  },
  {
    hints: ["subscri"],
    words: ["netflix", "spotify", "prime", "disney", "youtube", "icloud", "membership", "hulu"],
  },
  { hints: ["salary", "wage", "income"], words: ["salary", "paycheck", "paycheque", "wages", "payslip"], type: "income" },
  { hints: ["freelance", "side"], words: ["freelance", "client", "invoice", "gig", "contract"], type: "income" },
  {
    hints: ["invest"],
    words: ["dividend", "dividends", "stocks", "shares", "investment", "crypto", "interest"],
    type: "income",
  },
];

const catWords = (name) => tokenize(name).map(stem).filter((w) => w.length > 1);

const filterByType = (categories, type) => (type ? categories.filter((c) => c.type === type) : categories);

// Direct hit: every word of the category name appears (singular/plural insensitive).
const byName = (stems, categories) => {
  let best = null;
  categories.forEach((c) => {
    const words = catWords(c.name);
    if (!words.length) return;
    if (words.every((w) => stems.includes(w))) {
      if (!best || c.name.length > best.name.length) best = c;
    }
  });
  return best;
};

// "dining" is enough for "Dining Out": the one word of the name that actually identifies it.
const GENERIC = new Set(["other", "out", "expense", "income", "misc", "general"]);
const byDistinctiveWord = (stems, categories) => {
  const hits = categories.filter((c) => {
    const words = catWords(c.name).filter((w) => !GENERIC.has(w) && w.length >= 4);
    return words.length === 1 && stems.includes(words[0]);
  });
  return hits.length === 1 ? hits[0] : null;
};

// Typo tolerance: "groceris", "entertainmnt"
const byFuzzyName = (tokens, categories) => {
  let best = null;
  let bestDist = Infinity;
  categories.forEach((c) => {
    catWords(c.name).forEach((cw) => {
      if (cw.length < 5) return;
      tokens.forEach((t) => {
        if (t.length < 5 || Math.abs(t.length - cw.length) > 2) return;
        const limit = cw.length >= 9 ? 2 : 1;
        const dist = levenshtein(stem(t), cw);
        if (dist > 0 && dist <= limit && dist < bestDist) {
          best = c;
          bestDist = dist;
        }
      });
    });
  });
  return best;
};

// learned: Map<token, Map<categoryId, count>> built from the user's own transaction descriptions
const byLearned = (stems, learned, categories) => {
  if (!learned || !learned.size) return null;
  const totals = new Map();
  stems.forEach((t) => {
    const row = learned.get(t);
    if (!row) return;
    row.forEach((count, id) => totals.set(id, (totals.get(id) || 0) + count));
  });
  if (!totals.size) return null;
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const [topId, topCount] = [...totals.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topCount < 2 || topCount / sum < 0.6) return null;
  return categories.find((c) => String(c._id) === String(topId)) || null;
};

const bySynonym = (stems, categories) => {
  const hits = new Map();
  GROUPS.forEach((g) => {
    const words = g.words.map(stem);
    if (!stems.some((s) => words.includes(s))) return;
    const pool = g.type ? categories.filter((c) => c.type === g.type) : categories;
    const match = pool.filter((c) => g.hints.some((h) => c.name.toLowerCase().includes(h)));
    match.forEach((c) => hits.set(String(c._id), c));
  });
  return [...hits.values()];
};

/**
 * @returns {{ category: object|null, candidates: object[], via: string|null }}
 *   category   – the confident answer
 *   candidates – several equally likely categories (the bot then asks which one)
 */
const matchCategory = (text, categories, { type = null, learned = null } = {}) => {
  const pool = filterByType(categories, type);
  const tokens = tokenize(text);
  const stems = tokens.map(stem);

  const named = byName(stems, pool);
  if (named) return { category: named, candidates: [], via: "name" };

  const distinctive = byDistinctiveWord(stems, pool);
  if (distinctive) return { category: distinctive, candidates: [], via: "name" };

  const fuzzy = byFuzzyName(tokens, pool);
  if (fuzzy) return { category: fuzzy, candidates: [], via: "fuzzy" };

  const meaningful = stems.filter((s) => s.length > 2 && !STOPWORDS.has(s));
  const remembered = byLearned(meaningful, learned, pool);
  if (remembered) return { category: remembered, candidates: [], via: "history" };

  const synonyms = bySynonym(stems, pool);
  if (synonyms.length === 1) return { category: synonyms[0], candidates: [], via: "synonym" };
  if (synonyms.length > 1) return { category: null, candidates: synonyms.slice(0, 4), via: "ambiguous" };

  return { category: null, candidates: [], via: null };
};

// token -> categoryId counts from past descriptions (only words used at least twice matter).
const buildLearned = (transactions) => {
  const map = new Map();
  transactions.forEach((t) => {
    if (!t.description || !t.category) return;
    const id = String(t.category);
    tokenize(t.description)
      .map(stem)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w) && w !== "seed" && w !== "chat")
      .forEach((w) => {
        if (!map.has(w)) map.set(w, new Map());
        const row = map.get(w);
        row.set(id, (row.get(id) || 0) + 1);
      });
  });
  return map;
};

// Words people use for money direction
const detectType = (text) => {
  const lower = normalize(text);
  const income = /\b(income|earned|earn|salary|received|receive|deposit(?:ed)?|profit|paycheck|paycheque|bonus|refund(?:ed)?|sold|got paid|dividend)\b/;
  const expense = /\b(expense|expenses|spent|spend|spending|paid|pay|purchase|purchased|cost|bought|buy|bill)\b/;
  const i = income.test(lower);
  const e = expense.test(lower);
  if (i && !e) return "income";
  if (e && !i) return "expense";
  if (i && e && /\bgot paid\b|\bpaid me\b/.test(lower)) return "income";
  return null;
};

// A short, readable description from the free text ("Add 25 for lunch under Food" -> "Lunch").
const cleanDescription = (text, { amountRaw, category } = {}) => {
  const { maskDates } = require("./amount");
  let s = String(text);
  s = maskDates(s); // blanks out dates; amounts are removed below
  if (amountRaw) {
    const escaped = amountRaw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`(?:\\b(?:for|of|worth|at)\\s+|@\\s*)?${escaped}(?:\\s*(?:k|thousand|lakhs?|rupees?|dollars?|bucks?|pounds?|euros?))?`, "i"), " ");
  }
  if (category) {
    const name = category.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`\\b(?:under|in|into|to|as|category|filed under)\\s+(?:the\\s+)?${name}\\b`, "i"), " ");
    s = s.replace(new RegExp(`\\b${name}\\b`, "i"), " ");
  }
  s = s
    .replace(/\b(?:today|yesterday|tomorrow|tonight|this morning|day before yesterday)\b/gi, " ")
    .replace(/\b(?:last|next|this|on)\s+(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\b/gi, " ")
    .replace(/\bon\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, " ")
    .replace(/\blast week\b/gi, " ")
    .replace(/^(?:\s*(?:please|can you|could you|i|just|also)\b)+/i, " ")
    .replace(/^\s*(?:add|log|record|enter|put|save|create|spent|spend|paid|pay|bought|got|received|earned|made)\b/i, " ")
    .replace(/[.,;:!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (let i = 0; i < 2; i += 1) {
    s = s
      .replace(/^\s*(?:for|on|at|of|to|from|in|as|under)\b/i, " ")
      .replace(/^\s*(?:an?|the|my|some)\b/i, " ")
      .trim();
  }
  s = s.replace(/\b(?:for|on|at|of|to|from|in|as|under)$/i, "").replace(/\s+/g, " ").trim();
  return capitalize(s.slice(0, 80));
};

module.exports = { matchCategory, buildLearned, detectType, cleanDescription, GROUPS };
