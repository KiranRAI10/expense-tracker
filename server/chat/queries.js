// Database questions the chatbot can ask. All amounts are in the app's stored unit
// (the client converts for display, exactly like every other page).

const Transaction = require("../models/Transaction");
const Budget = require("../models/Budget");
const { round2 } = require("./text");
const { normalize } = require("./text");

const inRange = (period) => ({ $gte: period.start, $lt: period.end });

const totalsByType = async (userId, period) => {
  const rows = await Transaction.aggregate([
    { $match: { userId, date: inRange(period) } },
    { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  const out = { income: 0, expense: 0, incomeCount: 0, expenseCount: 0 };
  rows.forEach((r) => {
    out[r._id] = round2(r.total);
    out[`${r._id}Count`] = r.count;
  });
  out.balance = round2(out.income - out.expense);
  return out;
};

const byCategory = async (userId, type, period, limit = 50) => {
  const rows = await Transaction.aggregate([
    { $match: { userId, type, date: inRange(period) } },
    { $group: { _id: "$category", total: { $sum: "$amount" }, count: { $sum: 1 } } },
    { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "ci" } },
    { $unwind: { path: "$ci", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 1,
        name: { $ifNull: ["$ci.name", "Uncategorised"] },
        color: { $ifNull: ["$ci.color", "#5B6A76"] },
        total: 1,
        count: 1,
      },
    },
    { $sort: { total: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ ...r, total: round2(r.total) }));
};

const categoryTotal = async (userId, categoryId, period) => {
  const [row] = await Transaction.aggregate([
    { $match: { userId, category: categoryId, date: inRange(period) } },
    { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  return { total: round2(row?.total || 0), count: row?.count || 0 };
};

const topTransactions = (userId, type, period, limit = 5, categoryId = null) => {
  const filter = { userId, date: inRange(period) };
  if (type) filter.type = type;
  if (categoryId) filter.category = categoryId;
  return Transaction.find(filter)
    .populate("category", "name color type")
    .sort({ amount: -1, date: -1 })
    .limit(limit)
    .lean();
};

const recentTransactions = (userId, limit = 5, skip = 0) =>
  Transaction.find({ userId })
    .populate("category", "name color type")
    .sort({ date: -1, createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

const monthlySeries = async (userId, months) => {
  const first = months[0].start;
  const last = months[months.length - 1].end;
  const rows = await Transaction.aggregate([
    { $match: { userId, date: { $gte: first, $lt: last } } },
    {
      $group: {
        _id: { y: { $year: "$date" }, m: { $month: "$date" }, type: "$type" },
        total: { $sum: "$amount" },
      },
    },
  ]);
  return months.map((mp) => {
    const y = mp.start.getUTCFullYear();
    const m = mp.start.getUTCMonth() + 1;
    const get = (type) => round2(rows.find((r) => r._id.y === y && r._id.m === m && r._id.type === type)?.total || 0);
    return { label: mp.label, month: mp.month, income: get("income"), expense: get("expense") };
  });
};

const budgetsWithSpend = async (userId, monthStr) => {
  const budgets = await Budget.find({ userId, month: monthStr }).populate("category", "name color").lean();
  if (!budgets.length) return [];
  const [y, m] = monthStr.split("-").map(Number);
  const period = { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 1)) };
  const ids = budgets.map((b) => b.category?._id).filter(Boolean);
  const spent = await Transaction.aggregate([
    { $match: { userId, type: "expense", category: { $in: ids }, date: inRange(period) } },
    { $group: { _id: "$category", total: { $sum: "$amount" } } },
  ]);
  const spentMap = new Map(spent.map((s) => [String(s._id), s.total]));
  return budgets
    .filter((b) => b.category)
    .map((b) => {
      const s = round2(spentMap.get(String(b.category._id)) || 0);
      const pct = b.monthlyLimit > 0 ? Math.round((s / b.monthlyLimit) * 100) : s > 0 ? 101 : 0;
      const status = pct > 100 ? "OVER" : pct >= 90 ? "CRITICAL" : pct >= 75 ? "WARNING" : "OK";
      return {
        _id: b._id,
        categoryId: b.category._id,
        label: b.category.name,
        color: b.category.color,
        limit: b.monthlyLimit,
        spent: s,
        remaining: round2(b.monthlyLimit - s),
        pct,
        status,
      };
    })
    .sort((a, b) => b.pct - a.pct);
};

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// Payments that come back month after month (rent, Netflix, gym...).
const detectRecurring = async (userId, now, monthsBack = 6) => {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack + 1, 1));
  const txs = await Transaction.find({ userId, type: "expense", date: { $gte: since } })
    .populate("category", "name")
    .lean();

  const groups = new Map();
  txs.forEach((t) => {
    const desc = normalize(t.description).replace(/\d+/g, "").replace(/\s+/g, " ").trim();
    const generic = !desc || desc === "seed" || desc === "added via chat";
    // a generic description only groups by category, so an uncategorised entry has nothing to group on
    if (generic && !t.category?._id) return;
    const key = generic ? `cat:${t.category._id}:${Math.round(t.amount / 5)}` : `desc:${desc}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });

  const result = [];
  groups.forEach((list) => {
    const months = new Set(list.map((t) => `${t.date.getUTCFullYear()}-${t.date.getUTCMonth()}`));
    if (months.size < 3) return;
    const amounts = list.map((t) => t.amount);
    const med = median(amounts);
    const stable = amounts.every((a) => Math.abs(a - med) <= Math.max(med * 0.2, 1));
    if (!stable) return;
    // roughly monthly: about one charge per month it appears in
    if (list.length > months.size * 2) return;
    const last = list.reduce((a, b) => (a.date > b.date ? a : b));
    result.push({
      title: last.description && !/^(seed|added via chat)$/i.test(last.description) ? last.description : last.category?.name || "Payment",
      category: last.category?.name || "",
      amount: round2(med),
      months: months.size,
      last: last.date,
    });
  });
  return result.sort((a, b) => b.amount - a.amount);
};

// Unusually large single payments and categories running far above their normal level.
const detectUnusual = async (userId, now, period) => {
  const lookbackStart = new Date(Date.UTC(period.start.getUTCFullYear(), period.start.getUTCMonth() - 3, 1));
  const history = await Transaction.find({ userId, type: "expense", date: { $gte: lookbackStart, $lt: period.start } })
    .select("amount category date")
    .lean();
  const historyMonths = Math.max(
    1,
    new Set(history.map((t) => `${t.date.getUTCFullYear()}-${t.date.getUTCMonth()}`)).size
  );
  const current = await Transaction.find({ userId, type: "expense", date: inRange(period) })
    .populate("category", "name")
    .lean();

  const byCat = new Map();
  history.forEach((t) => {
    const k = String(t.category);
    if (!byCat.has(k)) byCat.set(k, []);
    byCat.get(k).push(t.amount);
  });

  const bigOnes = [];
  current.forEach((t) => {
    const past = byCat.get(String(t.category?._id)) || [];
    if (past.length < 3) return;
    const med = median(past);
    if (t.amount >= med * 3 && t.amount - med >= 20) {
      bigOnes.push({ transaction: t, typical: round2(med) });
    }
  });

  // category totals vs the previous 3 months' average
  const curTotals = new Map();
  current.forEach((t) => {
    const k = String(t.category?._id);
    curTotals.set(k, { name: t.category?.name || "Other", total: (curTotals.get(k)?.total || 0) + t.amount });
  });
  const hotCategories = [];
  curTotals.forEach((v, k) => {
    // monthly average over the months the user actually has history for (1-3), not a fixed 3
    const past = (byCat.get(k) || []).reduce((a, b) => a + b, 0) / historyMonths;
    if (past > 0 && v.total >= past * 1.5 && v.total - past >= 20) {
      hotCategories.push({ name: v.name, total: round2(v.total), usual: round2(past) });
    }
  });

  return {
    large: bigOnes.sort((a, b) => b.transaction.amount - a.transaction.amount).slice(0, 3),
    hot: hotCategories.sort((a, b) => b.total - b.usual - (a.total - a.usual)).slice(0, 3),
  };
};

const lastEntryDate = async (userId) => {
  const t = await Transaction.findOne({ userId }).sort({ date: -1 }).select("date").lean();
  return t?.date || null;
};

module.exports = {
  totalsByType,
  byCategory,
  categoryTotal,
  topTransactions,
  recentTransactions,
  monthlySeries,
  budgetsWithSpend,
  detectRecurring,
  detectUnusual,
  lastEntryDate,
  median,
};
