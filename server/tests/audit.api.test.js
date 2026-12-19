const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("audit"); });
test.after(async () => { if (api) await api.stop(); });

const logs = async (u, query = "") => (await api.call("GET", `/audit${query}`, { token: u.token })).data;

test("F6.1 create, edit and delete of a transaction are recorded", { skip }, async () => {
  const u = await api.newUser();
  const cat = await api.newCategory(u);
  const tx = (await api.call("POST", "/transactions", { token: u.token, body: { amount: 10, type: "expense", category: cat._id } })).data;
  await api.call("PUT", `/transactions/${tx._id}`, { token: u.token, body: { amount: 12 } });
  await api.call("DELETE", `/transactions/${tx._id}`, { token: u.token });
  const data = await eventually(() => logs(u, "?search=Transaction"), (v) => v.logs.length === 3);
  assert.deepEqual(data.logs.map((l) => l.action).sort(), ["CREATE", "DELETE", "UPDATE"]);
  const update = data.logs.find((l) => l.action === "UPDATE");
  assert.deepEqual(update.changes.amount, { from: 10, to: 12 });
});

test("F6.1 budgets, goals and categories are recorded too", { skip }, async () => {
  const u = await api.newUser();
  const cat = await api.newCategory(u);
  await api.call("POST", "/budgets", { token: u.token, body: { category: cat._id, month: "2030-01", monthlyLimit: 5 } });
  await api.call("POST", "/goals", { token: u.token, body: { name: "G", targetAmount: 5, targetDate: "2099-01-01" } });
  const data = await eventually(() => logs(u), (v) => v.logs.length === 3);
  assert.deepEqual(data.logs.map((l) => l.entityType).sort(), ["Budget", "Category", "Goal"]);
});

test("F6.2 the API offers no way to change entries", { skip }, async () => {
  const u = await api.newUser();
  await api.newCategory(u);
  const { logs: [entry] } = await eventually(() => logs(u), (v) => v.logs.length === 1);
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    assert.equal((await api.call(method, `/audit/${entry._id}`, { token: u.token })).status, 404, method);
  }
});

test("F6.3 and F6.4 entries are private, searchable and paged", { skip }, async () => {
  const [a, b] = [await api.newUser(), await api.newUser()];
  for (const name of ["One", "Two", "Three"]) await api.newCategory(a, name);
  await eventually(() => logs(a), (v) => v.logs.length === 3);
  assert.equal((await logs(b)).total, 0);
  assert.equal((await logs(a, "?search=two")).total, 1);
  assert.equal((await logs(a, "?search=(")).total, 0);
  const page = await logs(a, "?limit=2&page=2");
  assert.equal(page.logs.length, 1);
  assert.equal(page.totalPages, 2);
});
