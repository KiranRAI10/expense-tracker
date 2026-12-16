/**
 * Live concurrency check for the household API.
 *
 *   1. start the server (npm run dev)
 *   2. node scripts/householdConcurrencyCheck.js          (API_URL defaults to http://localhost:5000/api)
 *
 * It registers two throw-away users (names start with "zz-concurrency-"),
 * creates a household and fires simultaneous requests, then checks that exactly
 * one of several competing edits wins and the rest receive 409. The household
 * (and its entries) are deleted at the end; the two test users remain – delete
 * them from your database if you care.
 */
const API = process.env.API_URL || "http://localhost:5000/api";

const call = async (method, path, token, body) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
};

let failures = 0;
const check = (label, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? `  (${extra})` : ""}`);
  if (!ok) failures += 1;
};

(async () => {
  const stamp = Date.now();
  const mk = async (n) => {
    const r = await call("POST", "/auth/register", null, {
      name: `zz-concurrency-${n}`,
      email: `zz-concurrency-${n}-${stamp}@example.com`,
      password: "test-password-123",
    });
    if (r.status !== 201) throw new Error(`register failed: ${JSON.stringify(r.data)}`);
    return r.data;
  };
  const alice = await mk("a");
  const bob = await mk("b");

  const created = await call("POST", "/households", alice.token, { name: "Concurrency test" });
  const hid = created.data._id;
  const code = created.data.inviteCode;

  // 1. Same user joins 8 times at once -> exactly one membership.
  const joins = await Promise.all(Array.from({ length: 8 }, () => call("POST", "/households/join", bob.token, { inviteCode: code })));
  const afterJoin = await call("GET", `/households/${hid}`, alice.token);
  check("simultaneous joins add the user once", afterJoin.data.members.length === 2, `members=${afterJoin.data.members.length}`);
  check("all join requests succeeded", joins.every((j) => [200, 201].includes(j.status)));

  // 2. Pick a category and add an expense.
  const cats = await call("GET", `/households/${hid}/categories`, alice.token);
  const cat = cats.data.find((c) => c.type === "expense");
  if (!cat) throw new Error("No expense categories found – run `npm run seed` first");
  const exp = await call("POST", `/households/${hid}/expenses`, alice.token, {
    amount: 10, category: cat._id, description: "start", clientRequestId: `req-${stamp}`,
  });

  // 3. Idempotent create
  const dup = await call("POST", `/households/${hid}/expenses`, alice.token, {
    amount: 10, category: cat._id, description: "start", clientRequestId: `req-${stamp}`,
  });
  check("repeated clientRequestId returns original entry", dup.status === 200 && dup.data._id === exp.data._id);

  // 4. Ten simultaneous edits quoting the same version -> exactly one wins.
  const edits = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      call("PATCH", `/households/${hid}/expenses/${exp.data._id}`, alice.token, {
        version: exp.data.version, amount: 20 + i,
      })
    )
  );
  const wins = edits.filter((e) => e.status === 200).length;
  const conflicts = edits.filter((e) => e.status === 409).length;
  check("exactly one of 10 competing edits wins", wins === 1 && conflicts === 9, `wins=${wins} conflicts=${conflicts}`);
  check("conflict responses include the current entry", edits.filter((e) => e.status === 409).every((e) => e.data.current?._id));

  // 5. Shared totals stay consistent with the stored entries.
  const month = new Date().toISOString().slice(0, 7);
  const [summary, list] = await Promise.all([
    call("GET", `/households/${hid}/summary?month=${month}`, bob.token),
    call("GET", `/households/${hid}/expenses?month=${month}`, bob.token),
  ]);
  const listTotal = list.data.expenses.filter((e) => e.type === "expense").reduce((s, e) => s + e.amount, 0);
  check("summary total equals sum of entries", Math.abs(summary.data.totals.expense - listTotal) < 0.001, `summary=${summary.data.totals.expense} list=${listTotal}`);

  // 6. Role enforcement
  const viewerAdd = await call("POST", `/households/${hid}/expenses`, bob.token, { amount: 1, category: cat._id });
  check("member can add entries", viewerAdd.status === 201);
  await call("PATCH", `/households/${hid}/members/${bob._id}`, alice.token, { role: "viewer" });
  const blocked = await call("POST", `/households/${hid}/expenses`, bob.token, { amount: 1, category: cat._id });
  check("viewer cannot add entries", blocked.status === 403);
  const bobBudget = await call("POST", `/households/${hid}/budgets`, bob.token, { category: cat._id, month, monthlyLimit: 50 });
  check("viewer cannot set budgets", bobBudget.status === 403);

  // 7. Competing first-time budget creation -> one 201, rest 409.
  const budgets = await Promise.all(
    Array.from({ length: 6 }, () => call("POST", `/households/${hid}/budgets`, alice.token, { category: cat._id, month, monthlyLimit: 100 }))
  );
  check("only one simultaneous budget create succeeds",
    budgets.filter((b) => b.status === 201).length === 1 && budgets.filter((b) => b.status === 409).length === 5,
    budgets.map((b) => b.status).join(","));

  // Clean up
  await call("DELETE", `/households/${hid}`, alice.token);
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
