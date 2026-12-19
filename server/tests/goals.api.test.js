const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("goals"); });
test.after(async () => { if (api) await api.stop(); });

const FUTURE = "2099-01-01";
const makeGoal = async (user, extra = {}) =>
  api.call("POST", "/goals", { token: user.token, body: { name: "Fund", targetAmount: 1000, targetDate: FUTURE, ...extra } });
const add = (user, goal, amount, type = "actual") =>
  api.call("POST", `/goals/${goal._id}/contributions`, { token: user.token, body: { amount, type } });

test("F1.1 a goal needs a name, a positive target and a date", { skip }, async () => {
  const u = await api.newUser();
  for (const bad of [{ name: "" }, { targetAmount: 0 }, { targetAmount: "abc" }, { targetDate: "" }]) {
    assert.equal((await makeGoal(u, bad)).status, 400, JSON.stringify(bad));
  }
  const ok = await makeGoal(u);
  assert.equal(ok.status, 201);
  assert.equal(ok.data.currency, "GBP");
});

test("F1.2 goals are private to their owner", { skip }, async () => {
  const [a, b] = [await api.newUser(), await api.newUser()];
  const goal = (await makeGoal(a)).data;
  assert.equal((await api.call("GET", `/goals/${goal._id}`, { token: b.token })).status, 404);
  assert.equal((await add(b, goal, 10)).status, 404);
  assert.equal((await api.call("DELETE", `/goals/${goal._id}`, { token: b.token })).status, 404);
  assert.deepEqual((await api.call("GET", "/goals", { token: b.token })).data, []);
});

test("F1.3-F1.5 contributions update progress and completion status", { skip }, async () => {
  const u = await api.newUser();
  const goal = (await makeGoal(u)).data;
  assert.equal((await add(u, goal, -5)).status, 400);
  assert.equal((await add(u, goal, 5, "gift")).status, 400);

  const first = await add(u, goal, 100);
  assert.equal(first.status, 201);
  assert.equal(first.data.progress.percentage, 10);
  assert.equal(first.data.progress.remaining, 900);

  assert.equal((await add(u, goal, 900)).data.goal.status, "completed");
  const out = await add(u, goal, 200, "withdrawal");
  assert.equal(out.data.goal.status, "active");
  assert.equal(out.data.progress.saved, 800);

  const removed = await api.call("DELETE", `/goals/${goal._id}/contributions/${out.data.contribution._id}`, { token: u.token });
  assert.equal(removed.data.progress.saved, 1000);
});

test("F1 deleting a goal removes it", { skip }, async () => {
  const u = await api.newUser();
  const goal = (await makeGoal(u)).data;
  await add(u, goal, 50);
  assert.equal((await api.call("DELETE", `/goals/${goal._id}`, { token: u.token })).status, 200);
  assert.equal((await api.call("GET", `/goals/${goal._id}/contributions`, { token: u.token })).status, 404);
});

let ioClient = null;
try {
  ioClient = require("../../client/node_modules/socket.io-client").io;
} catch {
  /* client dependencies not installed */
}

test("F1.6 a new goal is pushed to the owner's open session only", { skip: skip || (!ioClient && "socket.io-client not installed") }, async () => {
  const [a, b] = [await api.newUser(), await api.newUser()];
  const open = (user) =>
    new Promise((resolve, reject) => {
      const s = ioClient(`http://127.0.0.1:${api.port}`, { auth: { token: user.token }, transports: ["websocket"] });
      s.on("connect", () => resolve(s));
      s.on("connect_error", reject);
    });
  const [sa, sb] = [await open(a), await open(b)];
  const seen = { a: 0, b: 0 };
  sa.on("goal:created", () => (seen.a += 1));
  sb.on("goal:created", () => (seen.b += 1));
  try {
    await makeGoal(a);
    await eventually(() => seen.a, (v) => v === 1);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(seen, { a: 1, b: 0 });
  } finally {
    sa.close();
    sb.close();
  }
});
