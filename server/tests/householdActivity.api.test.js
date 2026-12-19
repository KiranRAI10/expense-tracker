const test = require("node:test");
const assert = require("node:assert");
const { startApi, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("activity"); });
test.after(async () => { if (api) await api.stop(); });

const logs = async (u, query = "?limit=100") => (await api.call("GET", `/audit${query}`, { token: u.token })).data;
const shared = async (u) => (await logs(u)).logs.filter((l) => l.householdId);
const said = async (u) => (await shared(u)).map((l) => l.description).reverse();

const household = async () => {
  const [owner, member, outsider] = [await api.newUser(), await api.newUser(), await api.newUser()];
  const home = (await api.call("POST", "/households", { token: owner.token, body: { name: "Home" } })).data;
  await api.call("POST", "/households/join", { token: member.token, body: { inviteCode: home.inviteCode } });
  const url = `/households/${home._id}`;
  const cat = await api.newCategory(owner, "Groceries");
  return { owner, member, outsider, home, url, cat };
};

test("F5.7 shared entry changes show who did what", { skip }, async () => {
  const { owner, member, url, cat } = await household();
  const body = { amount: 50, type: "expense", category: cat._id, date: today(), clientRequestId: "once" };
  const entry = (await api.call("POST", `${url}/expenses`, { token: member.token, body })).data;
  await api.call("POST", `${url}/expenses`, { token: member.token, body });
  const patch = { amount: 60, version: entry.version };
  const edited = (await api.call("PATCH", `${url}/expenses/${entry._id}`, { token: owner.token, body: patch })).data;
  await api.call("PATCH", `${url}/expenses/${entry._id}`, { token: owner.token, body: patch }); // stale
  await api.call("DELETE", `${url}/expenses/${entry._id}?version=${edited.version}`, { token: member.token });

  const rows = (await shared(owner)).filter((l) => l.entityType === "Household entry").reverse();
  assert.deepEqual(rows.map((l) => [l.action, l.actor]), [["CREATE", member.name], ["UPDATE", "You"], ["DELETE", member.name]]);
  assert.deepEqual(rows[1].changes, { amount: { from: 50, to: 60 } });
  assert.equal(rows[2].description, "Deleted expense of 60 (Groceries)");
  assert.equal(rows[2].household, "Home");
});

test("F5.7 budget, member and household changes are recorded", { skip }, async () => {
  const { owner, member, url, cat } = await household();
  const month = today().slice(0, 7);
  const budget = { category: cat._id, month, monthlyLimit: 100 };
  const first = (await api.call("POST", `${url}/budgets`, { token: owner.token, body: budget })).data;
  const second = (await api.call("POST", `${url}/budgets`, { token: owner.token, body: { ...budget, monthlyLimit: 150, version: first.version } })).data;
  await api.call("DELETE", `${url}/budgets/${second._id}?version=${second.version}`, { token: owner.token });
  const current = (await api.call("GET", url, { token: owner.token })).data;
  await api.call("PATCH", url, { token: owner.token, body: { name: "Flat", version: current.version } });
  await api.call("POST", `${url}/invite/regenerate`, { token: owner.token });
  await api.call("PATCH", `${url}/members/${member._id}`, { token: owner.token, body: { role: "viewer" } });
  await api.call("POST", `${url}/transfer-ownership`, { token: owner.token, body: { userId: member._id } });
  await api.call("DELETE", `${url}/members/${owner._id}`, { token: member.token });

  assert.deepEqual(await said(member), [
    'Created the household "Home"',
    "Joined the household",
    `Set a ${month} Groceries budget of 100`,
    `Changed the ${month} Groceries budget`,
    `Deleted the ${month} Groceries budget of 150`,
    "Renamed the household",
    "Generated a new invite code",
    `Changed the role of ${member.name}`,
    `Transferred ownership to ${member.name}`,
    `Removed ${owner.name} from the household`,
  ]);
  assert.equal((await logs(member, "?search=role")).total, 1);
});

test("F6.3 household entries are only shown to current members", { skip }, async () => {
  const { owner, member, outsider, url } = await household();
  assert.equal((await shared(outsider)).length, 0);
  assert.equal((await shared(member)).length, 2);
  assert.equal((await logs(outsider, "?search=household")).total, 0);
  await api.call("DELETE", `${url}/members/${member._id}`, { token: member.token });
  assert.equal((await shared(member)).length, 0);
  await api.call("DELETE", url, { token: owner.token });
  assert.equal((await shared(owner)).length, 0);
  assert.equal((await logs(owner, "?search=Deleted+the+household")).total, 1);
});
