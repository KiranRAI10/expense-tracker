const test = require("node:test");
const assert = require("node:assert");
const { startApi, eventually, skip, today } = require("./helpers/server");

let api;
test.before(async () => { if (!skip) api = await startApi("currency"); });
test.after(async () => { if (api) await api.stop(); });

test("F2.2 the preferred currency is saved and returned at next login", { skip }, async () => {
  const u = await api.newUser();
  const res = await api.call("PATCH", "/user/currency", { token: u.token, body: { currency: "usd" } });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.currency, "USD");
  const login = await api.call("POST", "/auth/login", { body: { email: u.email, password: "test-pass-123" } });
  assert.equal(login.data.currency, "USD");
});

test("F2.3 conversion multiplies by the rate", { skip }, async () => {
  const u = await api.newUser();
  const same = await api.call("GET", "/currency/convert?from=GBP&to=GBP&amount=12.5", { token: u.token });
  assert.equal(same.data.converted, 12.5);
  // live or fallback rate, so only the arithmetic is checked
  const { data } = await api.call("GET", "/currency/convert?from=GBP&to=NPR&amount=10", { token: u.token });
  assert.ok(data.rate > 1);
  assert.equal(data.converted, 10 * data.rate);
});

test("F2.1 the supported currencies are listed", { skip }, async () => {
  const u = await api.newUser();
  const { data } = await api.call("GET", "/currency/currencies", { token: u.token });
  for (const code of ["GBP", "USD", "EUR", "NPR", "INR", "PKR", "AUD", "CAD", "JPY"]) assert.ok(data[code], code);
});

test("F2.6 incomplete or unauthenticated requests are refused", { skip }, async () => {
  const u = await api.newUser();
  assert.equal((await api.call("GET", "/currency/convert?from=GBP&to=USD", { token: u.token })).status, 400);
  assert.equal((await api.call("GET", "/currency/convert?from=GBP&to=USD&amount=x", { token: u.token })).status, 400);
  assert.equal((await api.call("PATCH", "/user/currency", { token: u.token, body: {} })).status, 400);
  assert.equal((await api.call("GET", "/currency/currencies")).status, 401);
});
