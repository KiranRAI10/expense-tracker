// One handler per intent. Each returns:
//   { text, data?, action?, suggestions?, pending?, used?: { period, category, type, limit } }
// Amounts inside `text` are written as {{amt:123.45}}; the client renders them in the
// user's chosen currency (same as every other page of the app).

const Transaction = require("../models/Transaction");
const Goal = require("../models/Goal");
const Contribution = require("../models/Contribution");
const { computeProgress } = require("../controllers/goalController");
const { round2, tokenize, stem, STOPWORDS, capitalize } = require("./text");
const { extractAmount } = require("./amount");
const {
  parseDate,
  previousPeriod,
  currentMonthPeriod,
  monthPeriod,
  yearPeriod,
  elapsedDays,
  totalDays,
  monthsIn,
  fmtDay,
  startOfDay,
} = require("./period");
const { matchCategory, detectType, cleanDescription } = require("./category");
const q = require("./queries");

const amt = (n) => `{{amt:${round2(n)}}}`;
const pct = (n) => `${Math.round(n)}%`;
const plural = (n, word) =>
  `${n} ${n === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`}`;

// "in December 2026", "this week", "on Oct 25, 2026", "over the last 3 months"
const when = (p) => {
  if (!p) return "";
  const l = p.label;
  if (p.kind === "day") return /^(today|yesterday)$/.test(l) ? l : `on ${l}`;
  if (p.kind === "week") return l;
  if (p.kind === "range") return `over ${l}`;
  return `in ${l}`;
};

const change = (cur, prev, prevLabel) => {
  if (!prev) return "";
  const diff = cur - prev;
  if (Math.abs(diff) < 0.005) return ` — the same as ${prevLabel}`;
  const p = Math.round((Math.abs(diff) / prev) * 100);
  return ` — ${diff > 0 ? "up" : "down"} ${p}% from ${prevLabel}`;
};

const shortLabel = (p) => (p.kind === "month" ? p.label.split(" ")[0] : p.label);

const catRow = (r, total) => ({
  label: r.name,
  amount: r.total,
  color: r.color,
  pct: total > 0 ? Math.round((r.total / total) * 100) : 0,
});

const txRow = (t) => ({
  title: t.description || t.category?.name || "Transaction",
  subtitle: `${fmtDay(new Date(t.date))} · ${t.category?.name || "Uncategorised"}`,
  amount: t.amount,
  tone: t.type === "income" ? "good" : "neutral",
  type: t.type,
});

const defaultPeriod = (c) => c.period || currentMonthPeriod(c.now);

// ---------------------------------------------------------------------------------------

const help = () => ({
  text:
    "I can answer questions about your money and add things for you. Try:\n\n" +
    "• “How much did I spend last month?” — totals for any period\n" +
    "• “How much on groceries in October?” — one category\n" +
    "• “Biggest expenses this month”, “Where do I spend the most?”\n" +
    "• “Compare this month with last month”\n" +
    "• “Average daily spending”, “Will I stay within budget?”\n" +
    "• “What are my recurring payments?”, “Any unusual spending?”\n" +
    "• “Add 25 for lunch yesterday”, “lunch 12, taxi 8”\n" +
    "• “Set the Groceries budget to 300”, “Add 50 to my vacation goal”\n" +
    "• “Undo my last transaction”\n\n" +
    "I only change anything after you confirm.",
  suggestions: [
    "How much did I spend this month?",
    "Biggest expenses this month",
    "Any unusual spending?",
    "Add 25 for lunch",
  ],
});

const greeting = () => ({
  text: "Hi! Ask me about your spending, budgets or goals — or tell me something to add, like “lunch 12”.",
  suggestions: ["How am I doing this month?", "Biggest expenses this month", "Add 25 for lunch"],
});

const thanks = () => ({
  text: "Any time! Want to look at anything else?",
  suggestions: ["Spending by category", "Compare with last month", "What are my recurring payments?"],
});

const categoriesList = (c) => {
  const income = c.categories.filter((x) => x.type === "income").map((x) => x.name);
  const expense = c.categories.filter((x) => x.type === "expense").map((x) => x.name);
  return {
    text: `Expense categories: ${expense.join(", ") || "none"}.\nIncome categories: ${income.join(", ") || "none"}.`,
    suggestions: expense.slice(0, 3).map((n) => `How much did I spend on ${n}?`),
  };
};

// ---- Summary / totals ------------------------------------------------------------------

const summary = async (c) => {
  const period = defaultPeriod(c);
  const prev = previousPeriod(period, c.now);
  const [t, pt] = await Promise.all([q.totalsByType(c.userId, period), q.totalsByType(c.userId, prev)]);
  const used = { period, type: c.type };

  if (!t.incomeCount && !t.expenseCount) {
    return {
      text: `I couldn't find any transactions ${when(period)}.`,
      suggestions: ["How much did I spend last month?", "Show my recent transactions"],
      used,
    };
  }
  const suggestions = ["Spending by category", "Biggest expenses", `Compare with ${prev.label}`, "Budget status"];

  if (c.type === "expense") {
    return {
      text: `You spent ${amt(t.expense)} ${when(period)} across ${plural(t.expenseCount, "transaction")}${change(t.expense, pt.expense, prev.label)}.`,
      data: { type: "kpis", items: [{ label: "Spent", amount: t.expense, tone: "bad" }, { label: "Previous", amount: pt.expense }] },
      suggestions,
      used,
    };
  }
  if (c.type === "income") {
    return {
      text: `You earned ${amt(t.income)} ${when(period)} across ${plural(t.incomeCount, "entry")}${change(t.income, pt.income, prev.label)}.`,
      data: { type: "kpis", items: [{ label: "Income", amount: t.income, tone: "good" }, { label: "Previous", amount: pt.income }] },
      suggestions,
      used,
    };
  }
  return {
    text: `${capitalize(when(period))}: income ${amt(t.income)}, spending ${amt(t.expense)}, balance ${amt(t.balance)}${
      pt.expense ? `. Spending is ${change(t.expense, pt.expense, prev.label).replace(/^ — /, "")}` : ""
    }.`,
    data: {
      type: "kpis",
      items: [
        { label: "Income", amount: t.income, tone: "good" },
        { label: "Spending", amount: t.expense, tone: "bad" },
        { label: "Balance", amount: t.balance, tone: t.balance >= 0 ? "good" : "bad" },
      ],
    },
    suggestions,
    used,
  };
};

const categorySpend = async (c) => {
  const period = defaultPeriod(c);
  const cats = c.category ? [c.category] : c.categoryCandidates;
  const names = cats.map((x) => x.name).join(" + ");
  const prev = previousPeriod(period, c.now);
  const sum = async (p) => {
    const rows = await Promise.all(cats.map((x) => q.categoryTotal(c.userId, x._id, p)));
    return { total: round2(rows.reduce((a, r) => a + r.total, 0)), count: rows.reduce((a, r) => a + r.count, 0) };
  };
  const [cur, before] = await Promise.all([sum(period), sum(prev)]);
  const isIncome = cats.every((x) => x.type === "income");
  const used = { period, category: c.category || null, categoryIds: cats.map((x) => String(x._id)), type: c.type };

  if (!cur.count) {
    return {
      text: `No ${isIncome ? "income" : "spending"} on ${names} ${when(period)}.`,
      suggestions: [`How much did I spend on ${cats[0].name} last month?`, "Spending by category"],
      used,
    };
  }
  const totals = await q.totalsByType(c.userId, period);
  const base = isIncome ? totals.income : totals.expense;
  const share = base > 0 ? ` (${pct((cur.total / base) * 100)} of all ${isIncome ? "income" : "spending"})` : "";
  const top = await Promise.all(cats.map((x) => q.topTransactions(c.userId, null, period, 3, x._id)));
  const biggest = top.flat().sort((a, b) => b.amount - a.amount).slice(0, 3);
  return {
    text: `${isIncome ? "You earned" : "You spent"} ${amt(cur.total)} on ${names} ${when(period)} across ${plural(cur.count, "transaction")}${share}${change(cur.total, before.total, prev.label)}.`,
    data: biggest.length ? { type: "list", title: "Largest entries", rows: biggest.map(txRow) } : undefined,
    suggestions: [`Compare ${names} with last month`, "Spending by category", `Biggest ${cats[0].name} expenses`],
    used,
  };
};

const byCategory = async (c) => {
  const period = defaultPeriod(c);
  const type = c.type === "income" ? "income" : "expense";
  const rows = await q.byCategory(c.userId, type, period);
  const used = { period, type };
  if (!rows.length) {
    return { text: `No ${type} found ${when(period)}.`, suggestions: ["How much did I spend this month?"], used };
  }
  const total = round2(rows.reduce((a, r) => a + r.total, 0));
  const top = rows[0];
  return {
    text: `${capitalize(type)} ${when(period)} was ${amt(total)}. ${top.name} is the biggest at ${amt(top.total)} (${pct((top.total / total) * 100)}).`,
    data: { type: "bars", title: `${capitalize(type)} by category`, rows: rows.slice(0, 10).map((r) => catRow(r, total)) },
    suggestions: [`How much did I spend on ${top.name}?`, "Compare with last month", "Biggest expenses"],
    used,
  };
};

const topCategory = async (c) => {
  const r = await byCategory(c);
  if (!r.data) return r;
  const rows = r.data.rows;
  return { ...r, data: { ...r.data, rows: rows.slice(0, 5), title: "Top categories" } };
};

const topExpenses = async (c) => {
  const period = defaultPeriod(c);
  const type = c.type === "income" ? "income" : "expense";
  const limit = c.limit || 5;
  const items = await q.topTransactions(c.userId, type, period, limit, c.category?._id || null);
  const used = { period, type, limit, category: c.category || null };
  if (!items.length) return { text: `No ${type} entries found ${when(period)}.`, suggestions: ["Show my recent transactions"], used };
  const first = items[0];
  return {
    text: `Your ${items.length === 1 ? "largest" : `top ${items.length}`} ${type === "income" ? "income entries" : "expenses"} ${when(period)}${
      c.category ? ` on ${c.category.name}` : ""
    }. The biggest was ${amt(first.amount)}${first.description ? ` (${first.description})` : ""} on ${fmtDay(new Date(first.date))}.`,
    data: { type: "list", rows: items.map(txRow) },
    suggestions: ["Show more", "Spending by category", "Any unusual spending?"],
    used,
  };
};

const recent = async (c) => {
  const limit = c.limit || 5;
  const items = await q.recentTransactions(c.userId, limit);
  const used = { limit };
  if (!items.length) return { text: "You don't have any transactions yet. Try “Add 25 for lunch”.", suggestions: ["Add 25 for lunch"], used };
  return {
    text: `Your last ${plural(items.length, "transaction")}:`,
    data: { type: "list", rows: items.map(txRow) },
    suggestions: limit < 50 ? ["Show more", "Undo my last transaction", "Biggest expenses"] : ["Biggest expenses"],
    used,
  };
};

// ---- Trend / compare / averages ----------------------------------------------------------

const trend = async (c) => {
  let period = c.period;
  if (!period || period.kind === "month" || period.kind === "day" || period.kind === "week") period = yearPeriod(c.now.getUTCFullYear());
  const months = monthsIn(period);
  const series = await q.monthlySeries(c.userId, months);
  const used = { period };
  const active = series.filter((s) => s.income || s.expense);
  if (!active.length) return { text: `No transactions found ${when(period)}.`, suggestions: ["How much did I spend this month?"], used };
  const spendy = [...active].sort((a, b) => b.expense - a.expense);
  const avg = round2(active.reduce((a, s) => a + s.expense, 0) / active.length);
  const net = round2(active.reduce((a, s) => a + s.income - s.expense, 0));
  return {
    text: `${capitalize(when(period))}: you spent most in ${spendy[0].label} (${amt(spendy[0].expense)}) and least in ${spendy[spendy.length - 1].label} (${amt(spendy[spendy.length - 1].expense)}). Average monthly spending is ${amt(avg)}, and you ${net >= 0 ? "saved" : "overspent by"} ${amt(Math.abs(net))} overall.`,
    data: { type: "trend", rows: series.map((s) => ({ label: s.label.split(" ")[0].slice(0, 3), income: s.income, expense: s.expense })) },
    suggestions: ["Spending by category", "Compare with last month", "Average daily spending"],
    used,
  };
};

const resolveComparePeriods = (c) => {
  const found = c.periods || [];
  const cur = currentMonthPeriod(c.now);
  const wantsThan = /\b(than|vs\.?|versus|compared to|compared with)\b/.test(c.lower);
  let a;
  let b;
  if (found.length >= 2) {
    [a, b] = found.slice(0, 2).sort((x, y) => x.start - y.start);
  } else if (found.length === 1) {
    const only = found[0];
    const containsNow = only.start <= c.now && c.now < only.end;
    if (wantsThan && !containsNow) [a, b] = [only, only.kind === "month" ? cur : only.kind === "year" ? yearPeriod(c.now.getUTCFullYear()) : cur];
    else [a, b] = [previousPeriod(only, c.now), only];
  } else if (c.prev?.period) {
    [a, b] = [previousPeriod(c.prev.period, c.now), c.prev.period];
  } else {
    [a, b] = [previousPeriod(cur, c.now), cur];
  }
  return [a, b];
};

const compare = async (c) => {
  const [a, b] = resolveComparePeriods(c);
  const cats = c.category ? [c.category] : c.categoryCandidates;
  const used = { period: b, category: c.category || null, type: c.type };

  if (cats.length) {
    const sum = async (p) => {
      const rows = await Promise.all(cats.map((x) => q.categoryTotal(c.userId, x._id, p)));
      return round2(rows.reduce((s, r) => s + r.total, 0));
    };
    const [ta, tb] = await Promise.all([sum(a), sum(b)]);
    const name = cats.map((x) => x.name).join(" + ");
    return {
      text: `${name}: ${amt(tb)} ${when(b)} vs ${amt(ta)} ${when(a)}${diffPhrase(tb, ta)}.`,
      data: { type: "kpis", items: [{ label: a.label, amount: ta }, { label: b.label, amount: tb }] },
      suggestions: [`Biggest ${cats[0].name} expenses`, "Compare all spending", "Spending by category"],
      used,
    };
  }

  const [ta, tb, ca, cb] = await Promise.all([
    q.totalsByType(c.userId, a),
    q.totalsByType(c.userId, b),
    q.byCategory(c.userId, "expense", a),
    q.byCategory(c.userId, "expense", b),
  ]);
  const incomeOnly = c.type === "income";
  const va = incomeOnly ? ta.income : ta.expense;
  const vb = incomeOnly ? tb.income : tb.expense;
  const noun = incomeOnly ? "earned" : "spent";

  const names = new Set([...ca.map((r) => r.name), ...cb.map((r) => r.name)]);
  const deltas = [...names]
    .map((n) => {
      const from = ca.find((r) => r.name === n)?.total || 0;
      const to = cb.find((r) => r.name === n)?.total || 0;
      return { label: n, from, to, delta: round2(to - from) };
    })
    .filter((d) => Math.abs(d.delta) >= 0.01)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
    .slice(0, 4);

  const driver = !incomeOnly && deltas[0] ? ` Biggest change: ${deltas[0].label} (${deltas[0].delta > 0 ? "+" : "−"}${amt(Math.abs(deltas[0].delta))}).` : "";
  return {
    text: `You ${noun} ${amt(vb)} ${when(b)} vs ${amt(va)} ${when(a)}${diffPhrase(vb, va)}.${driver}`,
    data: {
      type: "kpis",
      items: [
        { label: a.label, amount: va },
        { label: b.label, amount: vb },
        { label: "Difference", amount: round2(vb - va), tone: (vb - va) * (incomeOnly ? -1 : 1) > 0 ? "bad" : "good", signed: true },
      ],
      extra: !incomeOnly && deltas.length ? { type: "delta", title: "What changed", rows: deltas } : undefined,
    },
    suggestions: ["Spending by category", "Biggest expenses", "Any unusual spending?"],
    used,
  };
};

const diffPhrase = (cur, prev) => {
  const diff = cur - prev;
  if (Math.abs(diff) < 0.005) return " — no change";
  const p = prev > 0 ? ` (${diff > 0 ? "+" : "−"}${Math.round((Math.abs(diff) / prev) * 100)}%)` : "";
  return ` — ${diff > 0 ? "up" : "down"} ${amt(Math.abs(diff))}${p}`;
};

const average = async (c) => {
  const period = c.period && c.period.kind !== "day" ? c.period : currentMonthPeriod(c.now);
  const prev = previousPeriod(period, c.now);
  const [t, pt] = await Promise.all([q.totalsByType(c.userId, period), q.totalsByType(c.userId, prev)]);
  const used = { period };
  if (!t.expenseCount) return { text: `No spending found ${when(period)}.`, suggestions: ["How much did I spend this month?"], used };
  const days = elapsedDays(period, c.now);
  const daily = round2(t.expense / days);
  const prevDaily = pt.expense ? round2(pt.expense / totalDays(prev)) : 0;
  const perTx = round2(t.expense / t.expenseCount);
  const bits = [
    `${amt(daily)} per day (${amt(daily * 7)} per week)`,
    `${amt(perTx)} per transaction`,
  ];
  if (["year", "range"].includes(period.kind) && period.unit !== "days") {
    const months = Math.max(1, monthsIn(period).filter((m) => m.start <= c.now).length);
    bits.push(`${amt(t.expense / months)} per month`);
  }
  return {
    text: `${capitalize(when(period))} you averaged ${bits.join(", ")}.${
      prevDaily ? ` ${capitalize(prev.label)} averaged ${amt(prevDaily)} per day.` : ""
    }`,
    data: {
      type: "kpis",
      items: [
        { label: "Per day", amount: daily },
        { label: "Per week", amount: round2(daily * 7) },
        { label: "Per transaction", amount: perTx },
      ],
    },
    suggestions: ["Compare with last month", "Will I stay within budget?", "Spending by category"],
    used,
  };
};

// ---- Budgets / forecast ------------------------------------------------------------------

const budgetMonth = (c) => (c.period?.kind === "month" ? c.period : currentMonthPeriod(c.now));

const statusLabel = { OK: "on track", WARNING: "getting close", CRITICAL: "almost used up", OVER: "over budget" };

const budgetStatus = async (c) => {
  const period = budgetMonth(c);
  let rows = await q.budgetsWithSpend(c.userId, period.month);
  const used = { period };
  if (c.category) rows = rows.filter((r) => String(r.categoryId) === String(c.category._id));
  if (!rows.length) {
    return {
      text: c.category
        ? `You haven't set a ${c.category.name} budget for ${period.label}. Say “Set the ${c.category.name} budget to 300” and I'll do it.`
        : `No budgets are set for ${period.label}. Say “Set the Groceries budget to 300” to create one.`,
      suggestions: ["Set the Groceries budget to 300", "Spending by category"],
      used,
    };
  }
  const over = rows.filter((r) => r.status === "OVER");
  const warn = rows.filter((r) => r.status === "WARNING" || r.status === "CRITICAL");
  const parts = [];
  if (over.length) parts.push(`${over.map((r) => `${r.label} (over by ${amt(-r.remaining)})`).join(", ")} ${over.length === 1 ? "is" : "are"} over budget`);
  if (warn.length) parts.push(`${warn.map((r) => `${r.label} (${r.pct}%)`).join(", ")} ${warn.length === 1 ? "is" : "are"} close to the limit`);
  const ok = rows.length - over.length - warn.length;
  if (ok) parts.push(`${plural(ok, "budget")} on track`);
  return {
    text: `Budgets for ${period.label}: ${parts.join("; ")}.`,
    data: { type: "budgets", rows },
    suggestions: ["How much can I still spend per day?", "Will I stay within budget?", "Spending by category"],
    used,
  };
};

const budgetLeft = async (c) => {
  const period = currentMonthPeriod(c.now);
  const rows = await q.budgetsWithSpend(c.userId, period.month);
  const used = { period };
  const elapsed = elapsedDays(period, c.now);
  const daysLeft = Math.max(1, totalDays(period) - elapsed + 1);
  if (!rows.length) {
    const t = await q.totalsByType(c.userId, period);
    return {
      text: `You haven't set budgets for ${period.label}, so I can't say what's left. So far you've spent ${amt(t.expense)}, about ${amt(t.expense / elapsed)} per day. Say “Set the Groceries budget to 300” to start.`,
      suggestions: ["Set the Groceries budget to 300", "Average daily spending"],
      used,
    };
  }
  const limit = rows.reduce((s, r) => s + r.limit, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);
  const remaining = round2(limit - spent);
  const perDay = round2(Math.max(remaining, 0) / daysLeft);
  const tight = rows.filter((r) => r.remaining < r.limit * 0.15).slice(0, 3);
  return {
    text:
      remaining >= 0
        ? `You have ${amt(remaining)} left across your budgets with ${plural(daysLeft, "day")} to go — about ${amt(perDay)} per day.${
            tight.length ? ` Tightest: ${tight.map((r) => `${r.label} (${amt(Math.max(r.remaining, 0))} left)`).join(", ")}.` : ""
          }`
        : `You're ${amt(-remaining)} over your total budget for ${period.label}.`,
    data: {
      type: "kpis",
      items: [
        { label: "Budgeted", amount: limit },
        { label: "Spent", amount: spent, tone: "bad" },
        { label: "Left", amount: remaining, tone: remaining >= 0 ? "good" : "bad" },
        { label: "Per day", amount: perDay },
      ],
    },
    suggestions: ["How are my budgets doing?", "Will I stay within budget?"],
    used,
  };
};

const projection = async (c) => {
  const period = currentMonthPeriod(c.now);
  const used = { period };
  const elapsed = elapsedDays(period, c.now);
  const total = totalDays(period);
  const [t, last, rows] = await Promise.all([
    q.totalsByType(c.userId, period),
    q.totalsByType(c.userId, previousPeriod(period, c.now)),
    q.budgetsWithSpend(c.userId, period.month),
  ]);
  if (!t.expenseCount) return { text: `No spending yet in ${period.label}, so there's nothing to project.`, suggestions: ["Add 25 for lunch"], used };
  const projected = round2((t.expense / elapsed) * total);
  const caveat = elapsed < 5 ? " It's early in the month, so treat this as a rough guess." : "";
  const lines = [`At your current pace (${amt(t.expense / elapsed)} per day) you'll spend about ${amt(projected)} by the end of ${period.label}${change(projected, last.expense, "last month")}.${caveat}`];
  const items = [
    { label: "Spent so far", amount: t.expense },
    { label: "Projected", amount: projected, tone: "bad" },
  ];
  if (rows.length) {
    const limit = rows.reduce((s, r) => s + r.limit, 0);
    items.push({ label: "Budgeted", amount: limit });
    const risky = rows
      .map((r) => ({ ...r, projected: round2((r.spent / elapsed) * total) }))
      .filter((r) => r.projected > r.limit)
      .sort((a, b) => b.projected - b.limit - (a.projected - a.limit));
    if (projected <= limit && !risky.length) lines.push(`That's within your total budget of ${amt(limit)}.`);
    else if (risky.length) lines.push(`Watch out: ${risky.slice(0, 3).map((r) => `${r.label} may end ${amt(r.projected - r.limit)} over`).join(", ")}.`);
    else lines.push(`That's ${amt(projected - limit)} over your total budget of ${amt(limit)}.`);
  }
  return {
    text: lines.join(" "),
    data: { type: "kpis", items },
    suggestions: ["How much can I still spend per day?", "How are my budgets doing?", "Any unusual spending?"],
    used,
  };
};

// ---- Goals -------------------------------------------------------------------------------

const matchGoal = (text, goals) => {
  const stems = tokenize(text).map(stem);
  let best = null;
  let bestScore = 0;
  goals.forEach((g) => {
    const words = tokenize(g.name).map(stem).filter((w) => w.length > 2 && !STOPWORDS.has(w));
    const score = words.filter((w) => stems.includes(w)).length;
    if (score > bestScore) {
      best = g;
      bestScore = score;
    }
  });
  return best;
};

const goalRows = async (userId, goals) =>
  Promise.all(
    goals.map(async (g) => {
      const contribs = await Contribution.find({ goalId: g._id, userId }).lean();
      const p = computeProgress(g, contribs);
      return { goal: g, p };
    })
  );

const savings = async (c) => {
  const goals = await Goal.find({ userId: c.userId, status: "active" }).lean();
  if (!goals.length) {
    return { text: "You don't have any active savings goals. Create one on the Savings page.", suggestions: ["How much did I spend this month?"] };
  }
  const named = matchGoal(c.text, goals);
  const list = await goalRows(c.userId, named ? [named] : goals);
  const lines = list.map(({ goal, p }) => {
    if (p.reached) return `${goal.name}: target reached 🎉`;
    return `${goal.name}: ${p.percentage}% there — ${amt(p.remaining)} to go, about ${amt(p.monthlyNeeded)}/month for ${plural(p.daysRemaining, "more day")}`;
  });
  return {
    text: `${named ? "" : "Your savings goals:\n"}${lines.join("\n")}`,
    data: {
      type: "goals",
      rows: list.map(({ goal, p }) => ({
        label: goal.name,
        saved: p.saved,
        target: goal.targetAmount,
        pct: p.percentage,
        monthlyNeeded: p.monthlyNeeded,
        daysRemaining: p.daysRemaining,
        reached: p.reached,
      })),
    },
    suggestions: goals.slice(0, 2).map((g) => `Add 50 to my ${g.name} goal`).concat(["How much can I still spend per day?"]),
  };
};

// ---- Recurring / insights ----------------------------------------------------------------

const recurring = async (c) => {
  const list = await q.detectRecurring(c.userId, c.now);
  if (!list.length) {
    return {
      text: "I couldn't find payments that repeat monthly yet. I look for the same description (or category and amount) showing up in at least 3 different months.",
      suggestions: ["Spending by category", "Biggest expenses"],
    };
  }
  const monthly = round2(list.reduce((s, r) => s + r.amount, 0));
  return {
    text: `I found ${plural(list.length, "recurring payment")} costing about ${amt(monthly)} a month (${amt(monthly * 12)} a year).`,
    data: {
      type: "list",
      rows: list.slice(0, 10).map((r) => ({
        title: r.title,
        subtitle: `${r.category} · seen in ${r.months} months · last ${fmtDay(new Date(r.last))}`,
        amount: r.amount,
        tone: "neutral",
      })),
    },
    suggestions: ["Any unusual spending?", "Where can I save money?"],
  };
};

// Shared by the "insights" question and the daily digest.
const buildInsights = async (userId, now) => {
  const period = currentMonthPeriod(now);
  const prev = previousPeriod(period, now);
  const elapsed = elapsedDays(period, now);
  const total = totalDays(period);
  const [t, last, rows, unusual, cats] = await Promise.all([
    q.totalsByType(userId, period),
    q.totalsByType(userId, prev),
    q.budgetsWithSpend(userId, period.month),
    q.detectUnusual(userId, now, period),
    q.byCategory(userId, "expense", period, 5),
  ]);
  const items = [];

  rows.filter((r) => r.status === "OVER").forEach((r) => items.push({ tone: "bad", text: `${r.label} is over budget by ${amt(-r.remaining)} (${r.pct}%).` }));
  rows
    .filter((r) => r.status === "WARNING" || r.status === "CRITICAL")
    .forEach((r) => items.push({ tone: "warn", text: `${r.label} has used ${r.pct}% of its budget — ${amt(Math.max(r.remaining, 0))} left.` }));

  if (elapsed >= 5 && last.expense > 0) {
    const projected = round2((t.expense / elapsed) * total);
    if (projected > last.expense * 1.15) items.push({ tone: "warn", text: `You're on pace for about ${amt(projected)} this month, ${pct(((projected - last.expense) / last.expense) * 100)} more than last month.` });
    else if (projected < last.expense * 0.85 && t.expense > 0) items.push({ tone: "good", text: `You're on pace to spend about ${amt(projected)}, noticeably less than last month (${amt(last.expense)}).` });
  }
  unusual.large.forEach(({ transaction, typical }) =>
    items.push({
      tone: "warn",
      text: `${amt(transaction.amount)} on ${transaction.description || transaction.category?.name} (${fmtDay(new Date(transaction.date))}) is much bigger than your usual ${amt(typical)} for ${transaction.category?.name}.`,
    })
  );
  unusual.hot.forEach((h) => items.push({ tone: "warn", text: `${h.name} is ${amt(h.total)} so far, well above your usual ${amt(h.usual)} a month.` }));

  if (cats[0] && t.expense > 0 && cats[0].total / t.expense >= 0.4) {
    items.push({ tone: "info", text: `${cats[0].name} takes ${pct((cats[0].total / t.expense) * 100)} of your spending this month.` });
  }
  if (t.income > 0 && elapsed >= 5) {
    const rate = ((t.income - t.expense) / t.income) * 100;
    if (rate >= 20) items.push({ tone: "good", text: `You're saving ${pct(rate)} of your income this month. Nice.` });
    else if (rate < 5) items.push({ tone: "warn", text: `You've kept only ${pct(Math.max(rate, 0))} of your income this month.` });
  }
  return items;
};

const insights = async (c) => {
  const items = await buildInsights(c.userId, c.now);
  if (!items.length) {
    return {
      text: "Nothing unusual this month — your spending looks steady and your budgets are fine.",
      suggestions: ["Spending by category", "What are my recurring payments?", "Compare with last month"],
    };
  }
  return {
    text: `Here's what stands out this month:`,
    data: { type: "insights", rows: items.slice(0, 6) },
    suggestions: ["How are my budgets doing?", "Biggest expenses", "What are my recurring payments?"],
  };
};

// ---- Actions (always confirmed in the UI before anything is written) ----------------------

const loadLearned = async (c) => {
  if (c._learned) return c._learned;
  const txs = await Transaction.find({ userId: c.userId, description: { $ne: "" } })
    .select("description category")
    .sort({ date: -1 })
    .limit(400)
    .lean();
  const { buildLearned } = require("./category");
  c._learned = buildLearned(txs);
  return c._learned;
};

// a comma between two digits ("1,200" or "12,50") is part of a number, not a separator
const SPLIT = /\s*(?:(?<!\d),|,(?!\d)|;|\n|&|\+|\band\b)\s*/i;

const splitEntries = (text) => {
  const parts = text.split(SPLIT).filter((p) => p && p.trim());
  if (parts.length < 2) return [text];
  const withAmounts = parts.filter((p) => extractAmount(p));
  return withAmounts.length === parts.length ? parts : [text];
};

const proposalFor = async (c, segment, fallbackDate) => {
  const amountMatch = extractAmount(segment);
  if (!amountMatch) return null;
  const learned = await loadLearned(c);
  // the entry's own words win, then the matched category, then a hint from elsewhere in the message
  // ("groceries 40, salary 2000": "salary" must not turn the groceries into income)
  const ownType = detectType(segment);
  const firstType = ownType || detectType(c.text);
  let match = matchCategory(segment, c.categories, { type: firstType, learned });
  if (!match.category && !match.candidates.length && firstType) {
    // maybe the user wrote an income word but the category is an expense one
    match = matchCategory(segment, c.categories, { learned });
  }
  const type = ownType || match.category?.type || match.candidates[0]?.type || firstType || "expense";
  const date = parseDate(segment, c.now) || fallbackDate || startOfDay(c.now);
  const description = cleanDescription(segment, { amountRaw: amountMatch.raw, category: match.category }) || match.category?.name || "";
  return {
    amount: amountMatch.value,
    type,
    category: match.category ? String(match.category._id) : null,
    categoryName: match.category?.name || null,
    candidates: match.candidates.map((x) => ({ id: String(x._id), name: x.name })),
    via: match.via,
    description,
    date: date.toISOString(),
  };
};

const explainGuess = (p) => {
  if (!p.categoryName || !["synonym", "fuzzy", "history"].includes(p.via)) return "";
  const word = p.description ? ` because of “${p.description}”` : "";
  return ` I picked ${p.categoryName}${word} — you can change it below.`;
};

const add = async (c) => {
  const parts = splitEntries(c.text);
  const wholeDate = parseDate(c.text, c.now);
  const proposals = [];
  for (const part of parts) {
    const p = await proposalFor(c, part, wholeDate);
    if (p) proposals.push(p);
  }
  if (!proposals.length) return unknown(c);

  const used = {};
  if (proposals.length === 1) {
    const p = proposals[0];
    if (!p.category) {
      const options = p.candidates.length ? p.candidates.map((x) => x.name) : c.categories.filter((x) => x.type === p.type).map((x) => x.name).slice(0, 6);
      return {
        text: `Got it: ${amt(p.amount)}${p.description ? ` for “${p.description}”` : ""}. Which category should it go under?`,
        suggestions: options,
        pending: { kind: "add", proposal: p },
        used,
      };
    }
    return {
      text: `Should I log ${amt(p.amount)} as ${p.type === "income" ? "income" : "spent"} on ${p.categoryName} on ${fmtDay(new Date(p.date))}?${explainGuess(p)}`,
      action: { type: "add_transactions", proposals },
      used,
    };
  }
  const missing = proposals.filter((p) => !p.category).length;
  const expenses = proposals.filter((p) => p.type !== "income");
  const incomes = proposals.length - expenses.length;
  const spent = amt(expenses.reduce((s, p) => s + p.amount, 0));
  const summary = incomes
    ? `${plural(expenses.length, "expense")} totalling ${spent} and ${plural(incomes, "income entry")}`
    : `${plural(expenses.length, "entry")} totalling ${spent} in spending`;
  return {
    text: `I found ${summary}.${
      missing ? ` ${plural(missing, "entry")} still need${missing === 1 ? "s" : ""} a category — pick it below.` : " Check them below, edit anything, then confirm."
    }`,
    action: { type: "add_transactions", proposals },
    used,
  };
};

const undo = async (c) => {
  const last = await Transaction.findOne({ userId: c.userId }).sort({ createdAt: -1 }).populate("category", "name").lean();
  if (!last) return { text: "There's nothing to undo — you have no transactions." };
  return {
    text: `Delete your most recently added transaction: ${amt(last.amount)} ${last.type === "income" ? "income" : "spent"} on ${last.category?.name || "Uncategorised"}${last.description ? ` (${last.description})` : ""}?`,
    action: {
      type: "delete_transaction",
      transaction: {
        id: String(last._id),
        amount: last.amount,
        type: last.type,
        categoryName: last.category?.name || "Uncategorised",
        description: last.description || "",
        date: last.date,
      },
    },
  };
};

const setBudget = async (c, slots = {}) => {
  const period = budgetMonth(c);
  const category = c.category || slots.category;
  const amountMatch = slots.amount ?? extractAmount(c.text)?.value ?? null;
  const used = { period };
  if (!category) {
    const exp = c.categories.filter((x) => x.type === "expense");
    return {
      text: "Which category is the budget for?",
      suggestions: exp.slice(0, 6).map((x) => x.name),
      pending: { kind: "set_budget", slots: { amount: amountMatch } },
      used,
    };
  }
  if (amountMatch === null) {
    return {
      text: `What monthly limit should the ${category.name} budget have for ${period.label}?`,
      pending: { kind: "set_budget", slots: { categoryId: String(category._id) } },
      used,
    };
  }
  const existing = await q.budgetsWithSpend(c.userId, period.month);
  const current = existing.find((r) => String(r.categoryId) === String(category._id));
  return {
    text: current
      ? `Change the ${category.name} budget for ${period.label} from ${amt(current.limit)} to ${amt(amountMatch)}?`
      : `Set a ${category.name} budget of ${amt(amountMatch)} for ${period.label}?`,
    action: {
      type: "set_budget",
      proposed: { category: String(category._id), categoryName: category.name, month: period.month, monthlyLimit: amountMatch, current: current?.limit ?? null },
    },
    used,
  };
};

const addContribution = async (c, slots = {}) => {
  const goals = await Goal.find({ userId: c.userId, status: "active" }).lean();
  if (!goals.length) return { text: "You don't have an active savings goal yet. Create one on the Savings page first." };
  const amountVal = slots.amount ?? extractAmount(c.text)?.value ?? null;
  const goal = slots.goalId ? goals.find((g) => String(g._id) === slots.goalId) : matchGoal(c.text, goals) || (goals.length === 1 ? goals[0] : null);
  if (!goal) {
    return {
      text: "Which goal should that go to?",
      suggestions: goals.slice(0, 6).map((g) => g.name),
      pending: { kind: "contribution", slots: { amount: amountVal } },
    };
  }
  if (amountVal === null) {
    return { text: `How much should I add to “${goal.name}”?`, pending: { kind: "contribution", slots: { goalId: String(goal._id) } } };
  }
  const withdrawal = /\b(withdraw|take out|remove)\b/.test(c.lower);
  return {
    text: `${withdrawal ? "Withdraw" : "Add"} ${amt(amountVal)} ${withdrawal ? "from" : "to"} your “${goal.name}” goal?`,
    action: {
      type: "add_contribution",
      proposed: {
        goalId: String(goal._id),
        goalName: goal.name,
        amount: amountVal,
        kind: withdrawal ? "withdrawal" : "actual",
        date: (parseDate(c.text, c.now) || startOfDay(c.now)).toISOString(),
      },
    },
  };
};

const unknown = (c) => {
  const { EXAMPLES } = require("./intents");
  const guesses = (c.ranking || []).filter(([i]) => EXAMPLES[i]).slice(0, 2).map(([i]) => EXAMPLES[i]);
  return {
    text: guesses.length
      ? "I'm not sure I got that. Did you mean one of these?"
      : "I didn't catch that. I can answer questions about your spending, budgets and goals, or add transactions for you.",
    suggestions: guesses.length ? guesses : ["What can you do?", "How much did I spend this month?", "Add 25 for lunch"],
  };
};

module.exports = {
  splitEntries,
  help,
  greeting,
  thanks,
  categories_list: categoriesList,
  summary,
  category_spend: categorySpend,
  by_category: byCategory,
  top_category: topCategory,
  top_expenses: topExpenses,
  recent,
  trend,
  compare,
  average,
  budget_status: budgetStatus,
  budget_left: budgetLeft,
  projection,
  savings,
  recurring,
  insights,
  add,
  undo,
  set_budget: setBudget,
  add_contribution: addContribution,
  unknown,
  buildInsights,
  matchGoal,
  proposalFor,
  shortLabel,
  monthPeriod,
};
