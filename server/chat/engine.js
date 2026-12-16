// The chat "brain": parse the message, remember the conversation, pick a handler.
// Stateless on the server – the client sends back the `context` we returned last time.

const Category = require("../models/Category");
const { normalize, round2 } = require("./text");
const { extractAmount, extractLimit } = require("./amount");
const { parsePeriods, reviveStoredPeriod, startOfDay } = require("./period");
const { matchCategory, detectType } = require("./category");
const { classify, EXAMPLES } = require("./intents");
const handlers = require("./handlers");
const q = require("./queries");

const FOLLOWABLE = new Set([
  "summary",
  "category_spend",
  "by_category",
  "top_category",
  "top_expenses",
  "recent",
  "trend",
  "compare",
  "average",
  "budget_status",
]);
const PENDING_KINDS = new Set(["add", "set_budget", "contribution"]);
const PENDING_INTENT = { add: "add", set_budget: "set_budget", contribution: "add_contribution" };
const CANCEL = /^(cancel|never ?mind|nvm|stop|forget it|no thanks|no|nope)\b/;

// Never trust what comes back from the browser: keep only the fields we know.
const sanitizeContext = (raw) => {
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  if (typeof raw.lastIntent === "string" && handlers[raw.lastIntent]) out.lastIntent = raw.lastIntent;
  const period = reviveStoredPeriod(raw.period);
  if (period) out.period = period;
  if (typeof raw.categoryId === "string") out.categoryId = raw.categoryId;
  if (raw.type === "income" || raw.type === "expense") out.type = raw.type;
  if (Number.isInteger(raw.limit) && raw.limit > 0 && raw.limit <= 50) out.limit = raw.limit;

  const p = raw.pending;
  if (p && PENDING_KINDS.has(p.kind)) {
    if (p.kind === "add" && p.proposal && Number.isFinite(Number(p.proposal.amount))) {
      const x = p.proposal;
      out.pending = {
        kind: "add",
        proposal: {
          amount: Number(x.amount),
          type: x.type === "income" ? "income" : "expense",
          category: null,
          categoryName: null,
          candidates: [],
          via: null,
          description: String(x.description || "").slice(0, 80),
          date: Number.isNaN(new Date(x.date).getTime()) ? new Date().toISOString() : new Date(x.date).toISOString(),
        },
      };
    } else if (p.kind !== "add") {
      const slots = p.slots || {};
      out.pending = {
        kind: p.kind,
        slots: {
          amount: Number.isFinite(Number(slots.amount)) && slots.amount !== null ? Number(slots.amount) : null,
          categoryId: typeof slots.categoryId === "string" ? slots.categoryId : null,
          goalId: typeof slots.goalId === "string" ? slots.goalId : null,
        },
      };
    }
  }
  return out;
};

const wrapUp = (result, c, intent) => {
  const used = result.used || {};
  const period = used.period || c.period || null;
  const context = {
    lastIntent: FOLLOWABLE.has(intent) ? intent : c.prev.lastIntent,
    period: FOLLOWABLE.has(intent) ? period : c.prev.period || null,
    categoryId: used.category ? String(used.category._id) : used.categoryIds?.length === 1 ? used.categoryIds[0] : null,
    type: used.type || null,
    limit: used.limit || null,
    pending: result.pending || null,
  };
  return {
    response: result.text,
    intent,
    action: result.action || null,
    data: result.data || null,
    suggestions: (result.suggestions || []).slice(0, 5),
    month: period?.month || null,
    context,
  };
};

const resolvePending = async (c, cls) => {
  const p = c.prev.pending;
  if (CANCEL.test(c.lower)) {
    return { intent: "cancel", text: "Okay, cancelled. Nothing was changed.", suggestions: ["How much did I spend this month?"] };
  }

  // a brand-new, clearly different question drops the pending one
  if (cls.intent !== "unknown" && cls.score >= 9 && !["cancel"].includes(cls.intent) && !(p.kind === "add" && cls.intent === "add")) return null;

  if (p.kind === "add") {
    const match = matchCategory(c.text, c.categories, { type: p.proposal.type });
    const proposal = { ...p.proposal };
    if (match.category) {
      proposal.category = String(match.category._id);
      proposal.categoryName = match.category.name;
      return {
        text: `Log ${`{{amt:${proposal.amount}}}`} as ${proposal.type === "income" ? "income" : "spent"} on ${match.category.name}?`,
        action: { type: "add_transactions", proposals: [proposal] },
      };
    }
    const options = (match.candidates.length ? match.candidates : c.categories.filter((x) => x.type === proposal.type)).map((x) => x.name).slice(0, 6);
    return {
      text: match.candidates.length ? "That could be a few things — which one?" : "I couldn't match that to one of your categories. Pick one, or say “cancel”.",
      suggestions: options,
      pending: p,
    };
  }

  if (p.kind === "set_budget") {
    const category = matchCategory(c.text, c.categories, { type: "expense" }).category || c.categories.find((x) => String(x._id) === p.slots.categoryId);
    const amount = extractAmount(c.text)?.value ?? p.slots.amount;
    if (!category && amount === null) return { text: "Tell me a category and a monthly limit, like “Groceries 300”.", pending: p };
    return handlers.set_budget({ ...c, category: category || null }, { category: category || null, amount });
  }

  if (p.kind === "contribution") {
    const amount = extractAmount(c.text)?.value ?? p.slots.amount;
    return handlers.add_contribution({ ...c, text: c.text }, { amount, goalId: p.slots.goalId });
  }
  return null;
};

const handleMessage = async ({ user, message, context, now = new Date() }) => {
  const userId = user._id;
  const text = String(message).trim().slice(0, 500);
  const lower = normalize(text);
  const prev = sanitizeContext(context);

  const hidden = new Set((user.hiddenCategories || []).map(String));
  const categories = (await Category.find({ $or: [{ userId: null }, { userId }] }).lean()).filter((x) => !hidden.has(String(x._id)));

  const periods = parsePeriods(text, now);
  const amountObj = extractAmount(text);
  const detectedType = detectType(text);
  const match = matchCategory(text, categories, { type: detectedType === "income" ? "income" : null });
  const hasCategory = Boolean(match.category) || match.candidates.length > 0;

  const cls = classify(text, {
    hasAmount: Boolean(amountObj),
    hasCategory,
    hasPeriod: periods.length > 0,
    wordCount: lower.split(" ").length,
  });

  const c = {
    userId,
    user,
    text,
    lower,
    now,
    categories,
    prev,
    ranking: cls.ranking,
    periods,
    period: periods[0] || null,
    category: match.category || null,
    categoryCandidates: match.candidates || [],
    type: detectedType,
    limit: extractLimit(text),
  };

  // ---- 1. an unanswered question from last turn ("which category?") ----
  if (prev.pending) {
    const resolved = await resolvePending(c, cls);
    if (resolved) return wrapUp(resolved, c, resolved.intent || PENDING_INTENT[prev.pending.kind]);
  }

  // ---- 2. follow-ups: "and last month?", "what about transport?", "show more" ----
  let intent = cls.intent;
  const more = /^(more|show more|see more|next|again|a few more)\b/.test(lower);
  const opener = /^(and|what about|how about|also|same for|now|then|ok and|okay and)\b/.test(lower);
  const hasFeatures = periods.length > 0 || hasCategory || detectedType !== null || c.limit !== null;
  if (prev.lastIntent && FOLLOWABLE.has(prev.lastIntent) && (more || ((intent === "unknown" || opener) && hasFeatures))) {
    intent = prev.lastIntent;
    if (hasCategory && ["summary", "by_category", "top_category"].includes(intent)) intent = "category_spend";
    if (more) c.limit = Math.min((prev.limit || 5) * 2, 50);
    if (!c.period && prev.period) c.period = prev.period;
    if (!c.category && !c.categoryCandidates.length && prev.categoryId && ["category_spend", "compare", "top_expenses"].includes(intent)) {
      c.category = categories.find((x) => String(x._id) === prev.categoryId) || null;
    }
    if (!c.type && prev.type) c.type = prev.type;
    if (!c.limit && prev.limit) c.limit = prev.limit;
  } else if (intent === "category_spend" && !hasCategory) {
    intent = "unknown";
  }

  // ---- 3. run the handler ----
  const handler = handlers[intent] || handlers.unknown;
  let result;
  try {
    result = await handler(c);
  } catch (err) {
    console.error("Chat handler failed:", intent, err);
    result = { text: "Sorry, I hit a problem looking that up. Please try again.", suggestions: ["How much did I spend this month?"] };
    intent = "error";
  }
  return wrapUp(result, c, intent);
};

// Proactive summary shown when the chat opens.
const buildDigest = async ({ user, now = new Date() }) => {
  const userId = user._id;
  const items = await handlers.buildInsights(userId, now);
  const last = await q.lastEntryDate(userId);
  if (last) {
    const days = Math.floor((startOfDay(now) - startOfDay(new Date(last))) / 86400000);
    if (days >= 3) items.push({ tone: "info", text: `You haven't logged anything for ${days} days. Try “Add 25 for lunch”.` });
  } else {
    items.push({ tone: "info", text: "You haven't added any transactions yet. Try “Add 25 for lunch”." });
  }
  return {
    items: items.slice(0, 4),
    suggestions: ["How much did I spend this month?", "Will I stay within budget?", "Biggest expenses this month"],
  };
};

module.exports = { handleMessage, buildDigest, sanitizeContext, EXAMPLES, round2 };
