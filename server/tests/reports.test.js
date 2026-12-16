const test = require("node:test");
const assert = require("node:assert");
const mongoose = require("mongoose");

const { parseRange, previousRange, monthsIn } = require("../reports/period");
const { transactionsCsv, cell } = require("../reports/csv");
const { money, pdfSafe } = require("../reports/format");
const { renderPdf } = require("../reports/pdf");

// ---------- no database needed ----------

test("date ranges: inclusive end, validation and the previous period", () => {
  const r = parseRange("2026-12-01", "2026-12-31");
  assert.strictEqual(r.days, 31);
  assert.strictEqual(r.end.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.strictEqual(parseRange("2026-12-05", "2026-12-05").days, 1);
  assert.strictEqual(previousRange(r).start.toISOString(), "2026-10-31T00:00:00.000Z");

  for (const [from, to] of [["", "2026-12-01"], ["2026-12-02", "2026-12-01"], ["2026-02-30", "2026-03-01"], ["2020-01-01", "2026-12-31"], ["nope", "2026-12-01"]]) {
    assert.throws(() => parseRange(from, to), (e) => e.status === 400, `${from} to ${to}`);
  }
});

test("months in a range, including partial months", () => {
  assert.deepStrictEqual(monthsIn(parseRange("2026-11-20", "2027-01-05")), ["2026-11", "2026-12", "2027-01"]);
  assert.deepStrictEqual(monthsIn(parseRange("2026-12-01", "2026-12-31")), ["2026-12"]);
});

test("csv: quoting, signed amounts, BOM, and formula injection is neutralised", () => {
  assert.strictEqual(cell('say "hi", ok'), '"say ""hi"", ok"');
  for (const evil of ["=HYPERLINK(\"x\")", "+1+1", "-2+3", "@SUM(A1)"]) {
    assert.ok(cell(evil).replace(/^"/, "").startsWith("'"), evil);
  }
  const csv = transactionsCsv({
    currency: "GBP",
    transactions: [
      { date: "2026-12-01", type: "income", category: "Salary", description: "Pay", amount: 2400 },
      { date: "2026-12-02", type: "expense", category: "Rent", description: "=cmd|' /C calc'!A0", amount: 850.5 },
    ],
  });
  assert.ok(csv.startsWith("﻿Date,Type,Category,Description,Amount (GBP)"));
  const lines = csv.trim().split("\r\n");
  assert.strictEqual(lines[1], "2026-12-01,income,Salary,Pay,2400.00");
  assert.match(lines[2], /,-850\.50$/);
  assert.ok(!/,=cmd/.test(lines[2]), "description must not start with =");
});

test("money formatting: symbols where the PDF font has them, codes otherwise", () => {
  assert.strictEqual(money(1234.5, "GBP"), "£1,234.50");
  assert.strictEqual(money(1234.5, "INR"), "INR 1,234.50");
  assert.strictEqual(pdfSafe("Café ₹ हिन्दी"), "Café ? ??????");
});

const sampleReport = (rows = 3) => ({
  generatedAt: new Date().toISOString(),
  user: { name: "Test User" },
  currency: "GBP",
  period: { from: "2026-12-01", to: "2026-12-31", days: 31 },
  summary: { income: 100, expense: 40, net: 60, savingsRate: 60, transactionCount: rows, averageDailySpend: 1.3 },
  previous: { incomeChangePct: null, expenseChangePct: null },
  monthly: [{ month: "2026-12", income: 100, expense: 40, net: 60 }],
  expensesByCategory: [{ name: "Rent", color: "#8B3A2E", pct: 100, total: 40, count: 1 }],
  incomeByCategory: [],
  topExpenses: [],
  budgets: [],
  goals: [],
  transactions: Array.from({ length: rows }, (_, i) => ({ date: "2026-12-01", type: "expense", category: "Rent", description: `Row ${i} ₹`, amount: 1 })),
  transactionsTruncated: false,
});

const pdfBuffer = (report) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    const doc = renderPdf(report);
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

test("pdf: valid file, multiple pages for long lists, empty report still renders", async () => {
  const small = await pdfBuffer(sampleReport(3));
  assert.strictEqual(small.subarray(0, 5).toString(), "%PDF-");
  const long = await pdfBuffer(sampleReport(250));
  assert.ok(long.length > small.length);
  const empty = sampleReport(0);
  Object.assign(empty.summary, { income: 0, expense: 0, net: 0, savingsRate: null, transactionCount: 0 });
  empty.expensesByCategory = [];
  empty.monthly = [];
  assert.strictEqual((await pdfBuffer(empty)).subarray(0, 5).toString(), "%PDF-");
});

// ---------- needs TEST_MONGO_URI (skipped otherwise) ----------

const URI = process.env.TEST_MONGO_URI;
const skip = URI ? false : "set TEST_MONGO_URI to run the database checks";
const Transaction = require("../models/Transaction");
const Category = require("../models/Category");
const Budget = require("../models/Budget");
const { buildReport } = require("../reports/builder");

let userId;
let cats;
test.before(async () => {
  if (!URI) return;
  await mongoose.connect(URI);
  userId = new mongoose.Types.ObjectId();
  const mk = (name, type = "expense") => Category.create({ userId, name, type, color: "#123456" });
  cats = { rent: await mk("Rent"), food: await mk("Groceries"), pay: await mk("Salary", "income") };
  const d = (day, m = 12) => new Date(Date.UTC(2026, m - 1, day, 23, 30));
  await Transaction.collection.insertMany([
    { userId, type: "income", amount: 2000, category: cats.pay._id, description: "Pay", date: d(1) },
    { userId, type: "expense", amount: 800, category: cats.rent._id, description: "Rent", date: d(2) },
    { userId, type: "expense", amount: 100, category: cats.food._id, description: "Shop", date: d(31) }, // last day, late evening
    { userId, type: "expense", amount: 60, category: new mongoose.Types.ObjectId(), description: "Gone", date: d(10) }, // deleted category
    { userId, type: "expense", amount: 999, category: cats.food._id, description: "Next month", date: d(1, 1 + 12) },
    { userId, type: "expense", amount: 500, category: cats.food._id, description: "Prev", date: d(15, 11) },
  ]);
  await Budget.create({ userId, category: cats.food._id, monthlyLimit: 120, month: "2026-12" });
});
test.after(async () => {
  if (!URI) return;
  await Transaction.deleteMany({ userId });
  await Category.deleteMany({ userId });
  await Budget.deleteMany({ userId });
  await mongoose.disconnect();
});

test("report totals, category shares and range edges", { skip }, async () => {
  const user = { _id: userId, name: "T", email: "t@example.com" };
  const r = await buildReport({ user, range: parseRange("2026-12-01", "2026-12-31"), purpose: "csv" });
  assert.strictEqual(r.summary.income, 2000);
  assert.strictEqual(r.summary.expense, 960); // 800 + 100 + 60, not the 31st-of-next-month or November entries
  assert.strictEqual(r.summary.net, 1040);
  assert.strictEqual(r.summary.savingsRate, 52);
  assert.strictEqual(r.transactions.length, 4);
  assert.ok(r.expensesByCategory.some((c) => c.name === "Uncategorised" && c.total === 60), "deleted category kept");
  assert.strictEqual(r.expensesByCategory.reduce((s, c) => s + c.total, 0), 960);
  assert.strictEqual(r.previous.expense, 500);
  assert.strictEqual(r.previous.expenseChangePct, 92);
});

test("report converts every amount with the given rate and fills budgets", { skip }, async () => {
  const user = { _id: userId, name: "T", email: "t@example.com" };
  const r = await buildReport({ user, range: parseRange("2026-12-01", "2026-12-31"), currency: "USD", rate: 2, purpose: "pdf" });
  assert.strictEqual(r.summary.income, 4000);
  assert.strictEqual(r.transactions.find((t) => t.description === "Rent").amount, 1600);
  assert.deepStrictEqual(
    r.budgets.map((b) => [b.category, b.limit, b.spent, b.status]),
    [["Groceries", 240, 200, "Close to limit"]]
  );
});

test("preview carries no transaction rows", { skip }, async () => {
  const user = { _id: userId, name: "T", email: "t@example.com" };
  const r = await buildReport({ user, range: parseRange("2026-12-01", "2026-12-31"), purpose: "preview" });
  assert.deepStrictEqual(r.transactions, []);
});
