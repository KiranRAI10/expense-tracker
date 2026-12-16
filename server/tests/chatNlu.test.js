// Table-driven tests for the chat assistant's language understanding.
// No database needed: `npm test`.
//
// To teach the bot a new phrase, add a row to the matching table.

const test = require("node:test");
const assert = require("node:assert");

const { extractAmount, extractLimit } = require("../chat/amount");
const { parsePeriods, parseDate, previousPeriod } = require("../chat/period");
const { matchCategory, detectType, cleanDescription, buildLearned } = require("../chat/category");
const { classify } = require("../chat/intents");

// Wednesday 16 December 2026
const NOW = new Date(Date.UTC(2026, 11, 16, 10, 0, 0));
const day = (d) => (d ? d.toISOString().slice(0, 10) : null);

const CATS = [
  ["Salary", "income"], ["Freelance", "income"], ["Investments", "income"], ["Other Income", "income"],
  ["Groceries", "expense"], ["Rent", "expense"], ["Utilities", "expense"], ["Transport", "expense"],
  ["Dining Out", "expense"], ["Entertainment", "expense"], ["Health", "expense"], ["Shopping", "expense"],
  ["Subscriptions", "expense"], ["Other Expense", "expense"],
].map(([name, type], i) => ({ _id: `c${i}`, name, type }));

// Same steps the engine takes before classifying.
const understand = (text) => {
  const type = detectType(text);
  const match = matchCategory(text, CATS, { type: type === "income" ? "income" : null });
  const periods = parsePeriods(text, NOW);
  const cls = classify(text, {
    hasAmount: Boolean(extractAmount(text)),
    hasCategory: Boolean(match.category) || match.candidates.length > 0,
    hasPeriod: periods.length > 0,
    wordCount: text.trim().split(/\s+/).length,
  });
  return { ...cls, match, periods, type };
};

test("amounts: what is the price?", () => {
  const rows = [
    ["Add 25 for lunch", 25],
    ["add 1,200 for rent", 1200],
    ["lunch 12,50", 12.5],
    ["add 1,200.50 for rent", 1200.5],
    ["Add 2 coffees for 5 under Dining Out", 5],
    ["spent 1.5k on shopping", 1500],
    ["paid ₹500 for taxi", 500],
    ["Rs 1200 for rent", 1200],
    ["$12.50 coffee", 12.5],
    ["25 dollars for gas yesterday", 25],
    ["lunch 12", 12],
    ["got 5 lakh bonus", 500000],
    ["salary 3000 on 2026-10-01", 3000],
    ["spent 20 3 days ago", 20],
    ["add 40 on oct 25", 40],
    ["add 2000 for rent in 2026", 2000],
    ["how much did I spend in the last 3 months", null],
    ["spent in the past 2 weeks", null],
    ["what did I spend on oct 25", null],
    ["what did I spend in 2025", null],
  ];
  rows.forEach(([text, expected]) => assert.strictEqual(extractAmount(text)?.value ?? null, expected, text));
});

test("limits: 'top 5', 'last 10 transactions'", () => {
  assert.strictEqual(extractLimit("top 5 expenses"), 5);
  assert.strictEqual(extractLimit("show my last 10 transactions"), 10);
  assert.strictEqual(extractLimit("spent in the last 3 months"), null);
  assert.strictEqual(extractLimit("show recent transactions"), null);
});

test("periods: which time window is meant?", () => {
  const rows = [
    ["how much did I spend last month", "November 2026"],
    ["groceries in October", "October 2026"],
    ["budget in march", "March 2026"], // most recent March that is not in the future
    ["spending in may 2025", "May 2025"],
    ["2026-10 summary", "October 2026"],
    ["this month", "December 2026"],
    ["spent in the last 3 months", "the last 3 months"],
    ["last 30 days", "the last 30 days"],
    ["this week", "this week"],
    ["last week", "last week"],
    ["yesterday", "yesterday"],
    ["what did I spend on oct 25", "Oct 25, 2026"],
    ["in 2025 summary", "2025"],
    ["this year", "2026"],
    ["last year", "2025"],
  ];
  rows.forEach(([text, label]) => assert.strictEqual(parsePeriods(text, NOW)[0]?.label, label, text));

  assert.deepStrictEqual(parsePeriods("compare october and november", NOW).map((p) => p.label), ["October 2026", "November 2026"]);
  assert.deepStrictEqual(parsePeriods("this month vs last month", NOW).map((p) => p.label), ["December 2026", "November 2026"]);
  assert.strictEqual(parsePeriods("may I add something", NOW).length, 0, "'may' the verb is not a month");
  assert.strictEqual(parsePeriods("what is my balance", NOW).length, 0);
  assert.strictEqual(previousPeriod(parsePeriods("october", NOW)[0], NOW).label, "September 2026");
  assert.strictEqual(previousPeriod(parsePeriods("this year", NOW)[0], NOW).label, "2025");
});

test("dates for new transactions", () => {
  const rows = [
    ["yesterday", "2026-12-15"],
    ["3 days ago", "2026-12-13"],
    ["on friday", "2026-12-11"],
    ["last friday", "2026-12-11"],
    ["next monday", "2026-12-21"],
    ["oct 25", "2026-10-25"],
    ["25th october", "2026-10-25"],
    ["12/10/2026", "2026-10-12"],
    ["2026-11-03", "2026-11-03"],
    ["today", "2026-12-16"],
    ["no date here", null],
  ];
  rows.forEach(([text, expected]) => assert.strictEqual(day(parseDate(text, NOW)), expected, text));
});

test("categories: name, plural, typo, synonym, ambiguity", () => {
  const name = (text, type) => matchCategory(text, CATS, { type }).category?.name ?? null;
  const rows = [
    ["groceries 30", "Groceries"],
    ["grocery run", "Groceries"],
    ["groceris 30", "Groceries"], // typo
    ["add 5 for entertainmnt", "Entertainment"],
    ["subscription 9", "Subscriptions"],
    ["lunch", "Dining Out"],
    ["uber 12", "Transport"],
    ["spent 20 on netflix", "Subscriptions"],
    ["25 for the dentist", "Health"],
    ["dining", "Dining Out"],
    ["paid rent", "Rent"],
    ["gizmos", null],
  ];
  rows.forEach(([text, expected]) => assert.strictEqual(name(text), expected, text));

  assert.strictEqual(name("salary", "income"), "Salary");
  const food = matchCategory("food 15", CATS);
  assert.strictEqual(food.category, null);
  assert.deepStrictEqual(food.candidates.map((c) => c.name).sort(), ["Dining Out", "Groceries"]);
});

test("categories learn from the user's own history", () => {
  const learned = buildLearned([
    { description: "weekly shop at tesco", category: "c4" },
    { description: "tesco shop", category: "c4" },
  ]);
  assert.strictEqual(matchCategory("shop 40", CATS, { learned }).category?.name, "Groceries");
  assert.strictEqual(matchCategory("shop 40", CATS, { learned }).via, "history");
});

test("money direction", () => {
  assert.strictEqual(detectType("got salary 3000"), "income");
  assert.strictEqual(detectType("I earned 500"), "income");
  assert.strictEqual(detectType("spent 20 on lunch"), "expense");
  assert.strictEqual(detectType("lunch 12"), null);
});

test("descriptions are short and readable", () => {
  const d = (text, category) => cleanDescription(text, { amountRaw: extractAmount(text)?.raw, category });
  assert.strictEqual(d("Add 25 for lunch"), "Lunch");
  assert.strictEqual(d("Add 25 for lunch yesterday"), "Lunch");
  assert.strictEqual(d("spent 20 on netflix"), "Netflix");
  assert.strictEqual(d("25 for the dentist"), "Dentist");
  assert.strictEqual(d("add 2 coffees for 5 under Dining Out", CATS[8]), "2 coffees");
});

// What does the bot think the message is?  [message, expected intent]
const INTENTS = [
  // the bot's own help examples used to be misrouted
  ["Show my income vs expense trend", "trend"],
  ["Groceries spending in October", "category_spend"],
  ["Did I spend more than last month?", "compare"],
  ["Am I over budget on dining?", "budget_status"],
  ["Am I on track for my vacation goal?", "savings"],
  ["What are my categories?", "categories_list"],
  ["Add 25 for lunch under Food", "add"],
  ["Add 20 for dinner yesterday", "add"],
  // questions that used to be mistaken for "add"
  ["How much did I spend in the last 3 months?", "summary"],
  ["how much have I spent in the past 2 weeks", "summary"],
  // money questions
  ["How much did I spend last month?", "summary"],
  ["how much did I earn in November", "summary"],
  ["what is my balance", "summary"],
  ["give me an overview of this month", "summary"],
  ["How much did I spend on Dining Out last month?", "category_spend"],
  ["how much on subscriptions", "category_spend"],
  ["how much did I spend on transport this week", "category_spend"],
  ["Spending by category", "by_category"],
  ["breakdown of my expenses last month", "by_category"],
  ["Where do I spend the most?", "top_category"],
  ["what do I spend the most on", "top_category"],
  ["what was my biggest expense this month", "top_expenses"],
  ["top 5 expenses", "top_expenses"],
  ["largest purchases in october", "top_expenses"],
  ["show recent transactions", "recent"],
  ["last 10 transactions", "recent"],
  ["compare october and november", "compare"],
  ["this month vs last month", "compare"],
  ["spending compared to last month", "compare"],
  ["What is my average daily spending?", "average"],
  ["avg spend per week", "average"],
  ["income vs expenses over the year", "trend"],
  ["monthly trend", "trend"],
  // budgets and forecast
  ["Am I on budget?", "budget_status"],
  ["how are my budgets doing", "budget_status"],
  ["How much can I still spend per day?", "budget_left"],
  ["how much budget do I have left", "budget_left"],
  ["Will I stay within budget this month?", "projection"],
  ["forecast my spending", "projection"],
  ["how much will I spend by the end of the month", "projection"],
  // insight
  ["What are my recurring payments?", "recurring"],
  ["what subscriptions do I have", "recurring"],
  ["Any unusual spending?", "insights"],
  ["where can I save money", "insights"],
  ["how am I doing", "insights"],
  ["how are my savings goals", "savings"],
  // actions
  ["Add 1,200 for rent", "add"],
  ["add 2 coffees for 5 under Dining Out", "add"],
  ["spent 20 on netflix", "add"],
  ["paid 40 for taxi last friday", "add"],
  ["lunch 12", "add"],
  ["uber 8.5", "add"],
  ["got salary 3000", "add"],
  ["can you add 25 for lunch", "add"],
  ["Set the Groceries budget to 300", "set_budget"],
  ["change my rent budget to 900", "set_budget"],
  ["Add 50 to my vacation goal", "add_contribution"],
  ["contribute 100 to emergency fund", "add_contribution"],
  ["undo my last transaction", "undo"],
  ["delete the last one", "undo"],
  // small talk
  ["help", "help"],
  ["what can you do?", "help"],
  ["hello", "greeting"],
  ["thanks!", "thanks"],
  ["blah blah blah", "unknown"],
  ["asdfgh", "unknown"],
];

test("intents: what is the user asking for?", () => {
  const wrong = INTENTS.filter(([text, expected]) => understand(text).intent !== expected).map(
    ([text, expected]) => `${JSON.stringify(text)} → ${understand(text).intent} (expected ${expected})`
  );
  assert.deepStrictEqual(wrong, [], `${wrong.length} of ${INTENTS.length} misunderstood`);
});

test("a decimal comma stays in one entry, separate entries still split", () => {
  const { splitEntries } = require("../chat/handlers");
  assert.deepStrictEqual(splitEntries("lunch 12,50"), ["lunch 12,50"]);
  assert.deepStrictEqual(splitEntries("lunch 12,50, taxi 8"), ["lunch 12,50", "taxi 8"]);
  assert.deepStrictEqual(splitEntries("lunch 12,taxi 8"), ["lunch 12", "taxi 8"]);
  assert.deepStrictEqual(splitEntries("rent 1,200 and coffee 3"), ["rent 1,200", "coffee 3"]);
});
