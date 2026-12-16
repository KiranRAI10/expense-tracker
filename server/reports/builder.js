const Transaction = require("../models/Transaction");
const Budget = require("../models/Budget");
const Goal = require("../models/Goal");
const Contribution = require("../models/Contribution");
const { computeProgress } = require("../controllers/goalController");
const { previousRange, monthsIn, isoDay } = require("./period");
const { round2 } = require("./format");

const TX_LIMIT = { pdf: 400, csv: 50000, preview: 0 };

const totalsFor = async (userId, range) => {
  const rows = await Transaction.aggregate([
    { $match: { userId, date: { $gte: range.start, $lt: range.end } } },
    { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  const out = { income: 0, expense: 0, count: 0 };
  rows.forEach((r) => {
    out[r._id] = r.total;
    out.count += r.count;
  });
  return out;
};

const byCategory = async (userId, range, type) => {
  const rows = await Transaction.aggregate([
    { $match: { userId, type, date: { $gte: range.start, $lt: range.end } } },
    { $group: { _id: "$category", total: { $sum: "$amount" }, count: { $sum: 1 } } },
    { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } },
    { $unwind: { path: "$c", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        name: { $ifNull: ["$c.name", "Uncategorised"] },
        color: { $ifNull: ["$c.color", "#5B6A76"] },
        total: 1,
        count: 1,
      },
    },
    { $sort: { total: -1 } },
  ]);
  return rows;
};

/**
 * Everything a report needs, with money already converted into `currency` (rate = GBP -> currency).
 * Amounts are stored as GBP-equivalent numbers throughout the app, so one multiplication converts them.
 * `purpose` decides how many transactions to include: "preview" none, "pdf" the latest 400, "csv" all.
 */
const buildReport = async ({ user, range, currency = "GBP", rate = 1, purpose = "preview" }) => {
  const userId = user._id;
  const conv = (n) => round2((Number(n) || 0) * rate);
  const prev = previousRange(range);
  const months = monthsIn(range);

  const [cur, before, expenseCats, incomeCats, monthlyRows, budgetDocs] = await Promise.all([
    totalsFor(userId, range),
    totalsFor(userId, prev),
    byCategory(userId, range, "expense"),
    byCategory(userId, range, "income"),
    Transaction.aggregate([
      { $match: { userId, date: { $gte: range.start, $lt: range.end } } },
      {
        $group: {
          _id: { m: { $dateToString: { format: "%Y-%m", date: "$date" } }, type: "$type" },
          total: { $sum: "$amount" },
        },
      },
    ]),
    Budget.find({ userId, month: { $in: months } }).populate("category", "name color").lean(),
  ]);

  const net = cur.income - cur.expense;
  const share = (list, total) =>
    list.map((c) => ({
      name: c.name,
      color: c.color,
      count: c.count,
      total: conv(c.total),
      pct: total > 0 ? Math.round((c.total / total) * 1000) / 10 : 0,
    }));

  // month-by-month figures (every month in the range appears, even with no activity)
  const monthMap = new Map(months.map((m) => [m, { month: m, income: 0, expense: 0 }]));
  monthlyRows.forEach((r) => {
    const m = monthMap.get(r._id.m);
    if (m) m[r._id.type] = r.total;
  });
  const monthly = [...monthMap.values()].map((m) => ({
    month: m.month,
    income: conv(m.income),
    expense: conv(m.expense),
    net: conv(m.income - m.expense),
  }));

  // budgets: actual spend in the budget's category for that budget's calendar month
  let budgets = [];
  if (budgetDocs.length) {
    const spentRows = await Transaction.aggregate([
      {
        $match: {
          userId,
          type: "expense",
          category: { $in: budgetDocs.map((b) => b.category?._id).filter(Boolean) },
          date: {
            $gte: new Date(`${months[0]}-01T00:00:00.000Z`),
            $lt: new Date(Date.UTC(Number(months.at(-1).slice(0, 4)), Number(months.at(-1).slice(5)), 1)),
          },
        },
      },
      {
        $group: {
          _id: { c: "$category", m: { $dateToString: { format: "%Y-%m", date: "$date" } } },
          total: { $sum: "$amount" },
        },
      },
    ]);
    const spent = new Map(spentRows.map((r) => [`${r._id.c}|${r._id.m}`, r.total]));
    budgets = budgetDocs
      .map((b) => {
        const used = spent.get(`${b.category?._id}|${b.month}`) || 0;
        const pct = b.monthlyLimit > 0 ? Math.round((used / b.monthlyLimit) * 100) : 0;
        return {
          month: b.month,
          category: b.category?.name || "Uncategorised",
          limit: conv(b.monthlyLimit),
          spent: conv(used),
          pct,
          status: pct > 100 ? "Over budget" : pct >= 80 ? "Close to limit" : "On track",
        };
      })
      .sort((a, b) => a.month.localeCompare(b.month) || a.category.localeCompare(b.category));
  }

  // goals: where each one stands today (goals keep their own currency)
  const goalDocs = await Goal.find({ userId, status: { $ne: "archived" } }).sort({ targetDate: 1 }).lean();
  const contribs = goalDocs.length
    ? await Contribution.find({ goalId: { $in: goalDocs.map((g) => g._id) } }).lean()
    : [];
  const goals = goalDocs.map((g) => {
    const p = computeProgress(g, contribs.filter((c) => String(c.goalId) === String(g._id)));
    return {
      name: g.name,
      currency: g.currency,
      target: g.targetAmount,
      saved: p.saved,
      percentage: p.percentage,
      targetDate: isoDay(new Date(g.targetDate)),
      status: g.status,
    };
  });

  const topExpenses = await Transaction.find({ userId, type: "expense", date: { $gte: range.start, $lt: range.end } })
    .populate("category", "name")
    .sort({ amount: -1 })
    .limit(5)
    .lean();

  let transactions = [];
  let truncated = false;
  const limit = TX_LIMIT[purpose] ?? 0;
  if (limit) {
    const docs = await Transaction.find({ userId, date: { $gte: range.start, $lt: range.end } })
      .populate("category", "name")
      .sort({ date: -1, createdAt: -1 })
      .limit(limit + 1)
      .lean();
    truncated = docs.length > limit;
    transactions = docs.slice(0, limit).map((t) => ({
      date: isoDay(t.date),
      type: t.type,
      category: t.category?.name || "Uncategorised",
      description: t.description || "",
      amount: conv(t.amount),
    }));
  }

  const change = (now, then) => (then > 0 ? Math.round(((now - then) / then) * 1000) / 10 : null);

  return {
    generatedAt: new Date().toISOString(),
    user: { name: user.name, email: user.email },
    currency,
    period: { from: range.from, to: range.to, days: range.days },
    summary: {
      income: conv(cur.income),
      expense: conv(cur.expense),
      net: conv(net),
      savingsRate: cur.income > 0 ? Math.round((net / cur.income) * 1000) / 10 : null,
      transactionCount: cur.count,
      averageDailySpend: conv(cur.expense / range.days),
    },
    previous: {
      income: conv(before.income),
      expense: conv(before.expense),
      incomeChangePct: change(cur.income, before.income),
      expenseChangePct: change(cur.expense, before.expense),
    },
    monthly,
    expensesByCategory: share(expenseCats, cur.expense),
    incomeByCategory: share(incomeCats, cur.income),
    topExpenses: topExpenses.map((t) => ({
      date: isoDay(t.date),
      category: t.category?.name || "Uncategorised",
      description: t.description || "",
      amount: conv(t.amount),
    })),
    budgets,
    goals,
    transactions,
    transactionsTruncated: truncated,
  };
};

module.exports = { buildReport, TX_LIMIT };
