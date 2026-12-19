const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("household"); });
test.after(async () => { if (api) await api.stop(); });

const household = async () => {
  const [owner, member, viewer, outsider] = [await api.newUser(), await api.newUser(), await api.newUser(), await api.newUser()];
  const home = (await api.call("POST", "/households", { token: owner.token, body: { name: "Home" } })).data;
  for (const u of [member, viewer]) {
    await api.call("POST", "/households/join", { token: u.token, body: { inviteCode: home.inviteCode } });
  }
  const url = `/households/${home._id}`;
  await api.call("PATCH", `${url}/members/${viewer._id}`, { token: owner.token, body: { role: "viewer" } });
  const cat = await api.newCategory(owner, "Groceries");
  const add = (u, extra = {}) =>
    api.call("POST", `${url}/expenses`, { token: u.token, body: { amount: 40, type: "expense", category: cat._id, date: today(), ...extra } });
  return { owner, member, viewer, outsider, home, url, cat, add };
};

test("F5.1 create and join by invite code", { skip }, async () => {
  const { owner, member, url } = await household();
  const mine = await api.call("GET", url, { token: owner.token });
  assert.equal(mine.data.members.length, 3);
  assert.equal((await api.call("GET", url, { token: member.token })).data.myRole, "member");
  assert.equal((await api.call("POST", "/households/join", { token: member.token, body: { inviteCode: "NOPE" } })).status, 404);
});

test("F5.2 roles are enforced by the server", { skip }, async () => {
  const { member, viewer, outsider, url, cat, add } = await household();
  assert.equal((await add(viewer)).status, 403);
  assert.equal((await add(member)).status, 201);
  const budget = { category: cat._id, month: today().slice(0, 7), monthlyLimit: 100 };
  assert.equal((await api.call("POST", `${url}/budgets`, { token: member.token, body: budget })).status, 403);
  assert.equal((await api.call("DELETE", url, { token: member.token })).status, 403);
  assert.equal((await api.call("GET", url, { token: outsider.token })).status, 404);
});

test("F5.3 the summary shows totals, member spending and budgets", { skip }, async () => {
  const { owner, member, url, cat, add } = await household();
  const month = today().slice(0, 7);
  await api.call("POST", `${url}/budgets`, { token: owner.token, body: { category: cat._id, month, monthlyLimit: 100 } });
  await add(owner);
  await add(member, { amount: 60 });
  const { data } = await api.call("GET", `${url}/summary?month=${month}`, { token: owner.token });
  assert.equal(data.totals.expense, 100);
  assert.equal(data.members.find((m) => m.user._id === member._id).share, 60);
  assert.equal(data.budgets[0].pct, 100);
});

test("F5.4 an outdated edit or delete is rejected", { skip }, async () => {
  const { owner, member, url, add } = await household();
  const entry = (await add(member)).data;
  const edit = (u, amount) =>
    api.call("PATCH", `${url}/expenses/${entry._id}`, { token: u.token, body: { amount, version: entry.version } });
  assert.equal((await edit(member, 45)).status, 200);
  const stale = await edit(owner, 50);
  assert.equal(stale.status, 409);
  assert.equal(stale.data.current.amount, 45);
  assert.equal((await api.call("DELETE", `${url}/expenses/${entry._id}?version=0`, { token: owner.token })).status, 409);
});

test("F5 the same request sent twice saves one entry", { skip }, async () => {
  const { owner, url, add } = await household();
  const both = await Promise.all([add(owner, { clientRequestId: "abc" }), add(owner, { clientRequestId: "abc" })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
  assert.equal((await api.call("GET", `${url}/expenses`, { token: owner.token })).data.total, 1);
});

test("F5.6 the owner must transfer ownership before leaving", { skip }, async () => {
  const { owner, member, url } = await household();
  const leave = () => api.call("DELETE", `${url}/members/${owner._id}`, { token: owner.token });
  assert.equal((await leave()).status, 400);
  await api.call("POST", `${url}/transfer-ownership`, { token: owner.token, body: { userId: member._id } });
  assert.equal((await leave()).status, 200);
});

test("F5.5 join attempts are limited to 10 a minute", { skip }, async () => {
  const u = await api.newUser();
  const statuses = [];
  for (let i = 0; i < 11; i += 1) {
    statuses.push((await api.call("POST", "/households/join", { token: u.token, body: { inviteCode: "NOPE" } })).status);
  }
  assert.equal(statuses[9], 404);
  assert.equal(statuses[10], 429);
});
