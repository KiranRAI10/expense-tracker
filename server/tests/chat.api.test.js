const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("chat"); });
test.after(async () => { if (api) await api.stop(); });

const say = (u, message, context) => api.call("POST", "/chat", { token: u.token, body: { message, context } });
const txs = async (u) => (await api.call("GET", "/transactions", { token: u.token })).data.total;

test("F4.3 and F4.4 adding by chat proposes a card and saves nothing", { skip }, async () => {
  const u = await api.newUser();
  await api.newCategory(u);
  const { status, data } = await say(u, "Add 25 for lunch under Food");
  assert.equal(status, 200);
  assert.equal(data.action.type, "add_transactions");
  assert.equal(data.action.proposals[0].amount, 25);
  assert.equal(await txs(u), 0);
});

test("F4.6 answers use only the signed-in user's data", { skip }, async () => {
  const [a, b] = [await api.newUser(), await api.newUser()];
  const cat = await api.newCategory(a);
  await api.call("POST", "/transactions", { token: a.token, body: { amount: 987, type: "expense", category: cat._id } });
  const question = "How much did I spend this month?";
  assert.match(JSON.stringify((await say(a, question)).data), /987/);
  assert.doesNotMatch(JSON.stringify((await say(b, question)).data), /987/);
});

test("F4.6 an empty message is rejected and the digest loads", { skip }, async () => {
  const u = await api.newUser();
  assert.equal((await say(u, "   ")).status, 400);
  assert.equal((await api.call("POST", "/chat", { body: { message: "hi" } })).status, 401);
  const digest = await api.call("GET", "/chat/digest", { token: u.token });
  assert.ok(Array.isArray(digest.data.items));
});
