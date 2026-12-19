const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("budgets"); });
test.after(async () => { if (api) await api.stop(); });

const month = today().slice(0, 7);
const setup = async (limit) => {
  const u = await api.newUser();
  const cat = await api.newCategory(u);
  await api.call("POST", "/budgets", { token: u.token, body: { category: cat._id, month, monthlyLimit: limit } });
  const spend = (amount) =>
    api.call("POST", "/transactions", { token: u.token, body: { amount, type: "expense", category: cat._id, date: today() } });
  const monitor = async () => (await api.call("GET", `/budget-monitor/monitor?month=${month}`, { token: u.token })).data;
  const notes = async () => (await api.call("GET", "/budget-monitor/notifications", { token: u.token })).data;
  return { u, cat, spend, monitor, notes };
};

test("F3.1 there is one budget per category and month", { skip }, async () => {
  const { u, cat } = await setup(100);
  await api.call("POST", "/budgets", { token: u.token, body: { category: cat._id, month, monthlyLimit: 300 } });
  const { data } = await api.call("GET", `/budgets?month=${month}`, { token: u.token });
  assert.equal(data.length, 1);
  assert.equal(data[0].monthlyLimit, 300);
});

test("F3.2-F3.4 the monitor reports spending, forecast and status", { skip }, async () => {
  const { spend, monitor } = await setup(200);
  await spend(250);
  const [entry] = (await monitor()).budgets;
  assert.equal(entry.spent, 250);
  assert.equal(entry.pct, 125);
  assert.equal(entry.status, "OVER");
  assert.ok(entry.forecast >= 250);
  assert.match(entry.recommendation, /exhausted/i);
});

test("F3.5 and F3.7 each threshold alerts once and can be marked read", { skip }, async () => {
  const { u, spend, monitor, notes } = await setup(200);
  await spend(150);
  let n = await eventually(notes, (v) => v.notifications.length === 1 && v.unreadCount === 1);
  assert.deepEqual(n.notifications.map((x) => x.threshold), [75]);
  await monitor();
  await monitor();
  assert.equal((await notes()).unreadCount, 1);

  await spend(50);
  n = await eventually(notes, (v) => v.notifications.length === 3 && v.unreadCount === 3);
  assert.deepEqual(n.notifications.map((x) => x.threshold).sort((a, b) => a - b), [75, 90, 100]);

  await api.call("PATCH", "/budget-monitor/notifications/read-all", { token: u.token });
  assert.equal((await notes()).unreadCount, 0);
});

test("F3.6 spending is compared with the previous month", { skip }, async () => {
  const { spend, monitor } = await setup(500);
  await spend(40);
  const { previousMonth } = await monitor();
  assert.equal(previousMonth.difference, 40);
  assert.equal(previousMonth.trend, "up");
});

test("NF11 a budget cannot use another user's category", { skip }, async () => {
  const { u, cat } = await setup(100);
  const other = await api.newUser();
  const res = await api.call("POST", "/budgets", { token: other.token, body: { category: cat._id, month, monthlyLimit: 5 } });
  assert.equal(res.status, 400);
  const { data } = await api.call("GET", `/budgets?month=${month}`, { token: other.token });
  assert.deepEqual(data, []);
  assert.equal((await api.call("GET", `/budgets?month=${month}`, { token: u.token })).data[0].monthlyLimit, 100);
});

test("F3 another user cannot delete the budget", { skip }, async () => {
  const { u } = await setup(100);
  const other = await api.newUser();
  const { data } = await api.call("GET", `/budgets?month=${month}`, { token: u.token });
  assert.equal((await api.call("DELETE", `/budgets/${data[0]._id}`, { token: other.token })).status, 403);
});
