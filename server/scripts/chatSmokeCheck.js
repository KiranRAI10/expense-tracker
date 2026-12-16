/**
 * Live check of the chat assistant against a running server.
 *
 *   1. start the server (npm run dev) with a throw-away database, `npm run seed` done once
 *   2. API_URL=http://localhost:5000/api node scripts/chatSmokeCheck.js
 *
 * It registers a throw-away user (zz-chat-…), seeds a few months of realistic data
 * (rent, Netflix, salary, groceries, a budget and a goal) and then holds short
 * conversations, checking what the assistant understood. The test user and its
 * data stay in the database – use a local/dev database, not production.
 */
const API = process.env.API_URL || "http://localhost:5000/api";

const call = async (method, path, token, body) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};

let failures = 0;
const check = (label, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && extra ? `  →  ${extra}` : ""}`);
  if (!ok) failures += 1;
};
const has = (text, n) => String(text).includes(`{{amt:${n}}}`);

(async () => {
  const stamp = Date.now();
  const reg = await call("POST", "/auth/register", null, {
    name: "zz-chat",
    email: `zz-chat-${stamp}@example.com`,
    password: "secret123",
  });
  const token = reg.data.token;
  if (!token) throw new Error("could not register the test user");

  // ---- seed ----
  const cats = (await call("GET", "/categories", token)).data;
  const cat = (name) => cats.find((c) => c.name === name)._id;
  const now = new Date();
  const monthStart = (back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1, 12));
  const post = (back, name, type, amount, description) =>
    call("POST", "/transactions", token, { amount, type, category: cat(name), description, date: monthStart(back).toISOString() });

  const thisMonth = [
    ["Groceries", "expense", 40, "weekly shop"],
    ["Groceries", "expense", 25, "milk and bread"],
    ["Dining Out", "expense", 18, "lunch with team"],
    ["Dining Out", "expense", 12, "lunch"],
    ["Transport", "expense", 15, "uber"],
    ["Shopping", "expense", 300, "new jacket"],
    ["Salary", "income", 2000, "Salary"],
  ];
  const lastMonth = [
    ["Groceries", "expense", 90, "weekly shop"],
    ["Dining Out", "expense", 30, "dinner"],
    ["Rent", "expense", 800, "Rent"],
    ["Subscriptions", "expense", 10, "Netflix"],
    ["Transport", "expense", 20, "uber"],
    ["Shopping", "expense", 30, "t-shirt"],
    ["Salary", "income", 2000, "Salary"],
  ];
  const earlier = (back) => [
    ["Rent", "expense", 800, "Rent"],
    ["Subscriptions", "expense", 10, "Netflix"],
    ["Groceries", "expense", 70, "weekly shop"],
    ["Shopping", "expense", 30, "socks"],
    ["Salary", "income", 2000, "Salary"],
  ].map((r) => [back, ...r]);
  for (const r of thisMonth) await post(0, ...r);
  for (const r of lastMonth) await post(1, ...r);
  for (const back of [2, 3]) for (const [b, ...r] of earlier(back)) await post(b, ...r);
  const budgetMonth = now.toISOString().slice(0, 7);
  await call("POST", "/budgets", token, { category: cat("Groceries"), monthlyLimit: 60, month: budgetMonth });
  await call("POST", "/budgets", token, { category: cat("Dining Out"), monthlyLimit: 100, month: budgetMonth });
  const nextYear = new Date(Date.UTC(now.getUTCFullYear() + 1, 5, 1)).toISOString();
  const goal = (await call("POST", "/goals", token, { name: "Vacation", targetAmount: 1000, targetDate: nextYear })).data;
  await call("POST", `/goals/${goal._id}/contributions`, token, { amount: 100, type: "actual" });

  // ---- conversation helper (keeps the context like the real client) ----
  let context = null;
  const say = async (message, { fresh = false } = {}) => {
    if (fresh) context = null;
    const r = await call("POST", "/chat", token, { message, context });
    context = r.data.context || null;
    return r.data;
  };

  let r;
  r = await say("help", { fresh: true });
  check("help lists examples", r.intent === "help" && r.response.includes("recurring"));

  r = await say("Show my income vs expense trend", { fresh: true });
  check("trend (its own help example) gives a trend chart", r.intent === "trend" && r.data?.type === "trend", r.intent);

  r = await say("Groceries spending in October", { fresh: true });
  check("category + month: 'Groceries spending in October'", r.intent === "category_spend" && /Groceries/.test(r.response), `${r.intent}: ${r.response}`);

  r = await say("How much did I spend on Groceries last month?", { fresh: true });
  check("groceries last month = 90", r.intent === "category_spend" && has(r.response, 90), r.response);

  r = await say("How much did I spend in the last 3 months?", { fresh: true });
  check("'last 3 months' is a question, not an add", r.intent === "summary" && !r.action, `${r.intent}: ${r.response}`);

  r = await say("Add 1,200 for rent", { fresh: true });
  const p0 = r.action?.proposals?.[0];
  check("'1,200' is read as 1200", r.intent === "add" && p0?.amount === 1200 && p0?.categoryName === "Rent", JSON.stringify(p0));

  r = await say("Add 25 for lunch yesterday", { fresh: true });
  const lunch = r.action?.proposals?.[0];
  check("lunch → Dining Out, description 'Lunch', date yesterday", lunch?.categoryName === "Dining Out" && lunch?.description === "Lunch" && new Date(lunch.date) < new Date(), JSON.stringify(lunch));

  r = await say("add 2 coffees for 5 under Dining Out", { fresh: true });
  check("price is 5, not the quantity 2", r.action?.proposals?.[0]?.amount === 5 && r.action.proposals[0].description === "2 coffees", JSON.stringify(r.action?.proposals?.[0]));

  r = await say("lunch 12, taxi 8", { fresh: true });
  check("quick add of two entries", r.action?.proposals?.length === 2 && r.action.proposals[1].categoryName === "Transport", JSON.stringify(r.action?.proposals?.map((x) => x.categoryName)));

  r = await say("got salary 3000 on 2026-01-05", { fresh: true });
  check("income + explicit date", r.action?.proposals?.[0]?.type === "income" && r.action.proposals[0].date.startsWith("2026-01-05"), JSON.stringify(r.action?.proposals?.[0]));

  // category follow-up question
  r = await say("add 30 for gizmos", { fresh: true });
  check("unknown category → asks which one (with chips)", r.context?.pending?.kind === "add" && r.suggestions.length > 0, r.response);
  r = await say("Shopping");
  check("replying with the category completes the proposal", r.action?.proposals?.[0]?.categoryName === "Shopping" && r.action.proposals[0].amount === 30, JSON.stringify(r.action));

  r = await say("food 15", { fresh: true });
  check("ambiguous 'food' offers Dining Out / Groceries", r.suggestions.includes("Dining Out") && r.suggestions.includes("Groceries"), JSON.stringify(r.suggestions));
  r = await say("dining");
  check("short answer 'dining' picks Dining Out", r.action?.proposals?.[0]?.categoryName === "Dining Out", JSON.stringify(r.action));
  r = await say("add 9 for gizmos", { fresh: true });
  r = await say("cancel");
  check("cancel clears the pending question", r.intent === "cancel" && !r.context.pending, r.response);

  // follow-ups
  r = await say("How much did I spend on Groceries this month?", { fresh: true });
  check("groceries this month = 65", has(r.response, 65), r.response);
  r = await say("and last month?");
  check("follow-up 'and last month?' keeps the category", r.intent === "category_spend" && has(r.response, 90), `${r.intent}: ${r.response}`);
  r = await say("what about transport?");
  check("follow-up 'what about transport?' changes the category", r.intent === "category_spend" && /Transport/.test(r.response), r.response);

  r = await say("show recent transactions", { fresh: true });
  const n1 = r.data?.rows?.length;
  r = await say("show more");
  check("'show more' returns more rows", r.intent === "recent" && r.data?.rows?.length > n1, `${n1} → ${r.data?.rows?.length}`);

  r = await say("what was my biggest expense this month", { fresh: true });
  check("biggest expense this month = 300", r.intent === "top_expenses" && has(r.response, 300), r.response);
  r = await say("top 3 expenses", { fresh: true });
  check("top 3 expenses returns 3", r.intent === "top_expenses" && r.data?.rows?.length === 3, JSON.stringify(r.data?.rows?.length));

  r = await say("Did I spend more than last month?", { fresh: true });
  check("compare months", r.intent === "compare" && r.data?.type === "kpis", `${r.intent}`);
  r = await say("compare october and november", { fresh: true });
  check("compare two named months", r.intent === "compare" && /October/.test(r.response + JSON.stringify(r.data)), r.response);

  r = await say("Spending by category", { fresh: true });
  check("by category gives bars", r.intent === "by_category" && r.data?.type === "bars" && r.data.rows.length >= 4);
  r = await say("Where do I spend the most?", { fresh: true });
  check("top category = Shopping this month", r.intent === "top_category" && /Shopping/.test(r.response), r.response);

  r = await say("What is my average daily spending?", { fresh: true });
  check("average daily spending", r.intent === "average" && r.data?.items?.length === 3, r.intent);

  r = await say("Am I on budget?", { fresh: true });
  const over = r.data?.rows?.find((x) => x.label === "Groceries");
  check("budget status flags Groceries (65 of 60) as OVER", r.intent === "budget_status" && over?.status === "OVER", JSON.stringify(over));
  r = await say("How much can I still spend per day?", { fresh: true });
  check("budget left per day", r.intent === "budget_left" && r.data?.items?.some((i) => i.label === "Per day"), `${r.intent}: ${r.response}`);
  r = await say("Will I stay within budget this month?", { fresh: true });
  check("projection", r.intent === "projection" && r.data?.items?.some((i) => i.label === "Projected"), `${r.intent}`);

  r = await say("What are my recurring payments?", { fresh: true });
  const titles = (r.data?.rows || []).map((x) => x.title).join("|");
  check("recurring finds Rent and Netflix", r.intent === "recurring" && /Rent/.test(titles) && /Netflix/.test(titles), titles);
  r = await say("Any unusual spending?", { fresh: true });
  check("insights mention the 300 jacket and the Groceries budget", r.intent === "insights" && /Groceries/.test(JSON.stringify(r.data)) && /Shopping|jacket/.test(JSON.stringify(r.data)), JSON.stringify(r.data));

  r = await say("how are my savings goals", { fresh: true });
  check("savings goals shown with 10%", r.intent === "savings" && r.data?.rows?.[0]?.pct === 10, JSON.stringify(r.data?.rows));

  // actions
  r = await say("Set the Groceries budget to 300", { fresh: true });
  check("set budget proposal (replaces 60)", r.action?.type === "set_budget" && r.action.proposed.monthlyLimit === 300 && r.action.proposed.current === 60, JSON.stringify(r.action));
  r = await say("budget for dining", { fresh: true });
  r = await say("set budget", { fresh: true });
  check("'set budget' alone asks for the category", r.context?.pending?.kind === "set_budget", r.response);
  r = await say("Transport 120");
  check("…and one reply 'Transport 120' finishes it", r.action?.type === "set_budget" && r.action.proposed.categoryName === "Transport" && r.action.proposed.monthlyLimit === 120, JSON.stringify(r.action));

  r = await say("Add 50 to my vacation goal", { fresh: true });
  check("goal contribution proposal", r.action?.type === "add_contribution" && r.action.proposed.amount === 50 && r.action.proposed.goalName === "Vacation", JSON.stringify(r.action));
  r = await say("undo my last transaction", { fresh: true });
  check("undo proposes deleting the newest entry", r.action?.type === "delete_transaction" && !!r.action.transaction.id, JSON.stringify(r.action));

  // small talk and fallbacks
  r = await say("thanks!", { fresh: true });
  check("thanks", r.intent === "thanks");
  r = await say("blah blah blah", { fresh: true });
  check("gibberish gets helpful suggestions", r.intent === "unknown" && r.suggestions.length > 0);
  r = await say("how much did I spend lorem ipsum 🍕 (.*", { fresh: true });
  check("odd characters don't crash it", typeof r.response === "string");

  // endpoints and safety
  const digest = await call("GET", "/chat/digest", token);
  check("digest returns items", digest.status === 200 && Array.isArray(digest.data.items) && digest.data.items.length > 0, JSON.stringify(digest.data));
  const tampered = await call("POST", "/chat", token, { message: "summary", context: { pending: { kind: "add", proposal: "x" }, period: { start: "nope" }, lastIntent: "__proto__" } });
  check("tampered context is ignored, not a crash", tampered.status === 200);
  check("empty message → 400", (await call("POST", "/chat", token, { message: "  " })).status === 400);
  check("no token → 401", (await call("POST", "/chat", null, { message: "hi" })).status === 401);
  const longMsg = await call("POST", "/chat", token, { message: "spent ".repeat(2000) });
  check("very long message is handled", longMsg.status === 200);

  console.log(failures ? `\n${failures} FAILED` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
