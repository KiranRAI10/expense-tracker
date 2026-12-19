const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("reportsRoutes"); });
test.after(async () => { if (api) await api.stop(); });

const range = "from=2030-01-01&to=2030-01-31";
const setup = async () => {
  const u = await api.newUser();
  const cat = await api.newCategory(u);
  await api.call("POST", "/transactions", { token: u.token, body: { amount: 30, type: "expense", category: cat._id, date: "2030-01-10", description: "=1+1" } });
  return u;
};

test("F7 preview returns totals for the signed-in user only", { skip }, async () => {
  const u = await setup();
  const other = await api.newUser();
  const mine = await api.call("GET", `/reports/preview?${range}`, { token: u.token });
  assert.equal(mine.data.summary.expense, 30);
  assert.equal((await api.call("GET", `/reports/preview?${range}`, { token: other.token })).data.summary.expense, 0);
});

test("F7.2, F7.3 and F7.5 PDF and CSV downloads", { skip }, async () => {
  const u = await setup();
  const pdf = await api.call("GET", `/reports/download?format=pdf&${range}`, { token: u.token });
  assert.equal(pdf.type, "application/pdf");
  assert.equal(pdf.data.subarray(0, 4).toString(), "%PDF");
  const csv = await api.call("GET", `/reports/download?format=csv&${range}`, { token: u.token });
  assert.match(csv.type, /text\/csv/);
  assert.match(csv.data.toString(), /'=1\+1/);
});

test("F7.1 bad periods and formats are refused", { skip }, async () => {
  const u = await api.newUser();
  for (const q of ["from=2030-02-01&to=2030-01-01", "from=2000-01-01&to=2030-01-01", "from=x&to=y"]) {
    assert.equal((await api.call("GET", `/reports/preview?${q}`, { token: u.token })).status, 400, q);
  }
  assert.equal((await api.call("GET", `/reports/download?format=xml&${range}`, { token: u.token })).status, 400);
  assert.equal((await api.call("GET", `/reports/preview?${range}`)).status, 401);
});

test("F7.6 downloads are limited to 20 a minute", { skip }, async () => {
  const u = await api.newUser();
  let last;
  for (let i = 0; i < 21; i += 1) last = await api.call("GET", `/reports/download?format=csv&${range}`, { token: u.token });
  assert.equal(last.status, 429);
});
