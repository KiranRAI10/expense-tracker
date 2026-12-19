const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("security"); });
test.after(async () => { if (api) await api.stop(); });

// Access control and input handling.
test("NF11 a transaction cannot use another user's category", { skip }, async () => {
  const [a, b] = [await api.newUser(), await api.newUser()];
  const theirs = await api.newCategory(a);
  const res = await api.call("POST", "/transactions", { token: b.token, body: { amount: 1, type: "expense", category: theirs._id } });
  assert.equal(res.status, 400);

  // nor by editing one of their own
  const own = await api.newCategory(b);
  const tx = (await api.call("POST", "/transactions", { token: b.token, body: { amount: 1, type: "expense", category: own._id } })).data;
  const moved = await api.call("PUT", `/transactions/${tx._id}`, { token: b.token, body: { category: theirs._id } });
  assert.equal(moved.status, 400);
});

test("transaction search treats special characters as text", { skip }, async () => {
  const u = await api.newUser();
  const res = await api.call("GET", `/transactions?search=${encodeURIComponent("(")}`, { token: u.token });
  assert.equal(res.status, 200);

  const cat = await api.newCategory(u);
  for (const description of ["Lunch (team)", "Lunch team"]) {
    await api.call("POST", "/transactions", { token: u.token, body: { amount: 1, type: "expense", category: cat._id, description } });
  }
  const found = await api.call("GET", `/transactions?search=${encodeURIComponent("(team)")}`, { token: u.token });
  assert.equal(found.data.total, 1);
});

test("protected routes reject a missing or invalid token", { skip }, async () => {
  for (const url of ["/goals", "/transactions", "/budgets?month=2030-01", "/households", "/audit"]) {
    assert.equal((await api.call("GET", url)).status, 401, url);
    assert.equal((await api.call("GET", url, { token: "bad" })).status, 401, url);
  }
});
