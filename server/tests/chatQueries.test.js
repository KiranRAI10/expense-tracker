/**
 * Database-backed checks for the chat queries. They need a throw-away MongoDB:
 *
 *   TEST_MONGO_URI=mongodb://127.0.0.1:27017/expense-chat-test npm test
 *
 * Without TEST_MONGO_URI they are skipped, so `npm test` still passes with no database.
 */
const test = require("node:test");
const assert = require("node:assert");
const mongoose = require("mongoose");

const URI = process.env.TEST_MONGO_URI;
const skip = URI ? false : "set TEST_MONGO_URI to run the database checks";

const Transaction = require("../models/Transaction");
const Category = require("../models/Category");
const { byCategory, totalsByType, detectUnusual, detectRecurring } = require("../chat/queries");
const { handleMessage } = require("../chat/engine");

const NOW = new Date(Date.UTC(2026, 5, 15, 12));
const monthAgo = (n, day = 5) => new Date(Date.UTC(2026, 5 - n, day, 12));
const period = { start: new Date(Date.UTC(2026, 5, 1)), end: new Date(Date.UTC(2026, 6, 1)) };

let userId;
let cats;

const tx = (fields) => ({ userId, type: "expense", description: "", ...fields });
// bypasses schema validation so we can store rows the app would normally prevent (deleted category)
const insertRaw = (rows) => Transaction.collection.insertMany(rows);

test.before(async () => {
  if (!URI) return;
  await mongoose.connect(URI);
  userId = new mongoose.Types.ObjectId();
  const mk = (name, type = "expense") => Category.create({ userId, name, type, color: "#123456" });
  cats = { food: await mk("Groceries"), fun: await mk("Entertainment"), pay: await mk("Salary", "income") };
});

test.beforeEach(async () => {
  if (URI) await Transaction.deleteMany({ userId });
});

test.after(async () => {
  if (!URI) return;
  await Transaction.deleteMany({ userId });
  await Category.deleteMany({ userId });
  await mongoose.disconnect();
});

test("a new user's usual spend is averaged over the months they have, not a fixed 3", { skip }, async () => {
  // one month of history at 100, then 120 this month: that is only 1.2x normal
  await insertRaw([tx({ amount: 100, category: cats.fun._id, date: monthAgo(1) }), tx({ amount: 120, category: cats.fun._id, date: monthAgo(0) })]);
  const { hot } = await detectUnusual(userId, NOW, period);
  assert.deepStrictEqual(hot, []);
});

test("a category far above a full 3-month average is still flagged", { skip }, async () => {
  await insertRaw([
    ...[1, 2, 3].map((n) => tx({ amount: 100, category: cats.fun._id, date: monthAgo(n) })),
    tx({ amount: 200, category: cats.fun._id, date: monthAgo(0) }),
  ]);
  const { hot } = await detectUnusual(userId, NOW, period);
  assert.strictEqual(hot.length, 1);
  assert.strictEqual(hot[0].usual, 100);
});

test("the category breakdown keeps spending whose category was deleted", { skip }, async () => {
  const gone = new mongoose.Types.ObjectId();
  await insertRaw([tx({ amount: 40, category: cats.food._id, date: monthAgo(0) }), tx({ amount: 60, category: gone, date: monthAgo(0) })]);
  const rows = await byCategory(userId, "expense", period);
  const total = rows.reduce((s, r) => s + r.total, 0);
  assert.strictEqual(total, (await totalsByType(userId, period)).expense);
  assert.ok(rows.some((r) => r.name === "Uncategorised" && r.total === 60));
});

test("unrelated uncategorised expenses are not reported as a recurring payment", { skip }, async () => {
  const gone = new mongoose.Types.ObjectId();
  await insertRaw([1, 2, 3].map((n) => tx({ amount: 50, category: gone, description: "", date: monthAgo(n) })));
  assert.deepStrictEqual(await detectRecurring(userId, NOW), []);
});

test("a mixed add message counts expenses and income separately", { skip }, async () => {
  const user = { _id: userId, currency: "GBP", hiddenCategories: [] };
  const r = await handleMessage({ user, message: "groceries 40, salary 2000", context: null, now: NOW });
  const props = r.action?.proposals || [];
  assert.strictEqual(props.length, 2);
  assert.match(r.response, /1 expense totalling \{\{amt:40\}\} and 1 income entry/);
});
