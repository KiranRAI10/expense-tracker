// Scores every intent against the message and picks the best one, instead of
// "first keyword wins". Each rule adds weight; gates (amount present, question vs
// command) add or remove weight. Deterministic and easy to test.

const { normalize } = require("./text");

const QUESTION_START =
  /^(how|what|whats|what's|which|where|when|why|who|did|do|does|am|is|are|was|were|can|could|should|will|would|show|tell|give|list|display|compare|any|have|has)\b/;
const ADD_VERBS = /\b(add|log|record|enter|put|save|create|insert|track)\b/;
const PAST_VERBS = /\b(spent|paid|bought|got|received|earned|made|deposited|sold|splurged|ordered|booked)\b/;

const MIN_SCORE = 5;

// One short example per intent: used for "did you mean ...?" and suggestion chips.
const EXAMPLES = {
  summary: "How much did I spend this month?",
  category_spend: "How much did I spend on groceries last month?",
  by_category: "Spending by category last month",
  top_category: "Where do I spend the most?",
  top_expenses: "What were my biggest expenses this month?",
  recent: "Show my recent transactions",
  trend: "Show my income vs expense trend",
  compare: "Compare this month with last month",
  average: "What is my average daily spending?",
  budget_status: "How are my budgets doing?",
  budget_left: "How much can I still spend per day?",
  projection: "Will I stay within budget this month?",
  savings: "How are my savings goals going?",
  recurring: "What are my recurring payments?",
  insights: "Any unusual spending?",
  categories_list: "What are my categories?",
  add: "Add 25 for lunch",
  set_budget: "Set the Groceries budget to 300",
  add_contribution: "Add 50 to my vacation goal",
  undo: "Undo my last transaction",
  help: "What can you do?",
};

// weight, regex (tested against the lower-cased message)
const RULES = {
  help: [[10, /\b(help|what can you do|what do you do|commands?|how do i use|how does this work|options|examples?)\b/]],
  greeting: [[9, /^(hi|hello|hey|yo|hiya|good (morning|afternoon|evening)|sup)\b/]],
  thanks: [[9, /^(thanks?|thank you|thx|ty|cheers|great|cool|nice|awesome|perfect|ok(ay)?|got it|wonderful)\b/]],
  cancel: [[9, /^(cancel|never ?mind|nvm|stop|forget it|no thanks|no)\b/]],
  undo: [[10, /\b(undo|revert|delete (?:my |the )?(?:last|latest|previous)|remove (?:my |the )?(?:last|latest|previous))\b/]],
  categories_list: [[10, /\b(my categories|list (?:my |all )?categories|what categories|which categories|categories list|show (?:my )?categories)\b/]],
  top_expenses: [
    [10, /\b(biggest|largest|highest|priciest|most expensive|costliest|top)\b.*\b(expenses?|purchases?|transactions?|payments?|spends?|buys?)\b/],
    [8, /\bwhat was my (?:biggest|largest|highest)\b/],
  ],
  top_category: [
    [10, /\b(where|what|which)\b.*\b(most|biggest|top|highest|largest)\b.*\b(money|spend|spent|spending|category|categories|expenses?)\b/],
    [9, /\b(top|biggest|main|highest)\s+(spending\s+)?categor(?:y|ies)\b/],
    [9, /\b(where|what|which)\b.*\b(spend|spent|spending)\b.*\b(most|biggest|highest)\b/],
    [8, /\bmost (?:of my )?(?:money|spending)\b/],
  ],
  by_category: [
    [9, /\b(by category|per category|breakdown|break down|split|categor(?:y|ies) (?:spending|breakdown|wise)|where did (?:my|the) money (?:go|went))\b/],
  ],
  trend: [
    [9, /\b(trend|over time|month by month|month over month|each month|per month|monthly (?:trend|totals|summary))\b/],
    [6, /\b(yearly|annual|year)\b/],
    [4, /\bincome (?:vs|versus|and) expenses?\b|\bexpenses? (?:vs|versus) income\b/],
  ],
  recent: [
    [9, /\b(recent|latest|last (?:\d+ )?(?:transactions?|entries|purchases?)|last few|previous transactions|what did i (?:just )?(?:buy|spend|add))\b/],
    [8, /\bshow (?:me )?(?:my )?transactions\b|\blist (?:my )?transactions\b/],
  ],
  budget_status: [
    [7, /\b(budgets?|over budget|within budget|on budget|under budget|budgeted)\b/],
    [3, /\bam i (?:over|under|within)\b/],
  ],
  budget_left: [
    [6, /\b(left|remaining|still spend|can i (?:still )?spend|allowance|safe to spend|per day|daily|each day)\b/],
    [3, /\bbudget\b/],
    [3, /\b(how much|what)\b.*\b(can|could)\b.*\bspend\b/],
  ],
  projection: [
    [10, /\b(forecast|project(?:ion|ed)?|predict|prediction|end of (?:the )?month|month[- ]end|on pace|pace)\b/],
    [9, /\bwill i (?:overspend|go over|exceed|run out|stay within|stay under)\b/],
    [8, /\bon track to\b|\bhow much will i (?:spend|have spent)\b/],
  ],
  compare: [
    [9, /\b(compare|compared|comparison|versus|vs\.?|difference between)\b/],
    [8, /\b(more|less|higher|lower)\b.*\bthan\b/],
    [7, /\bthan (?:last|previous|prior)\b/],
    [4, /\bdid i (?:spend|earn)\b.*\b(more|less)\b/],
  ],
  average: [[9, /\b(average|avg|on average|typical|mean|per day on average|daily average)\b/]],
  savings: [
    [6, /\b(savings?|goals?|target|vacation|holiday|trip|fund|emergency fund)\b/],
    [4, /\bon track\b|\bprogress\b/],
  ],
  recurring: [
    [10, /\b(recurring|repeating|regular (?:payments?|expenses?|bills?)|standing orders?|direct debits?|auto[- ]?pay)\b/],
    [9, /\b(what|which|list|show|find|detect)\b.*\bsubscriptions?\b/],
    [5, /\bevery month\b|\bmonthly (?:payments?|bills?|charges?)\b/],
  ],
  insights: [
    [10, /\b(unusual|odd|strange|weird|anomal(?:y|ies)|suspicious|insights?|tips?|advice|suggestions?|alerts?|red flags?)\b/],
    [9, /\bwhere can i (?:save|cut)\b|\bcut (?:down|back)\b|\bsave (?:more )?money\b|\bhow (?:can|do) i save\b/],
    [8, /\bhow am i doing\b|\bany(?:thing)? (?:to know|wrong|new)\b|\banything i should know\b/],
  ],
  summary: [
    [6, /\b(summary|overview|balance|net|total|totals|how am i doing)\b/],
    [6, /\bhow much\b.*\b(spend|spent|spending|earn|earned|made|income|expenses?|cost)\b/],
    [5, /\b(income|expenses?|spending|spent|earned)\b/],
    [3, /\bhow much\b/],
  ],
  category_spend: [[0, /^$/]], // scored by the engine (needs to know a category was found)
  set_budget: [
    [10, /\b(set|change|update|make|raise|lower|increase|decrease|adjust)\b.*\bbudgets?\b/],
    [9, /\bbudgets?\b.*\b(?:to|of|at)\b\s*[$£€₹]?\d/],
  ],
  add_contribution: [
    [9, /\b(add|put|contribute|deposit|transfer|move|save)\b.*\b(goal|savings?|fund|vacation|holiday|trip)\b/],
    [8, /\bcontribut(?:e|ion)\b/],
  ],
  add: [[0, /^$/]], // scored by the engine (needs amount / question gates)
};

const sumRules = (lower, rules) =>
  rules.reduce((sum, [weight, re]) => (re.test(lower) ? Math.max(sum, weight) + (sum ? 1 : 0) : sum), 0);

/**
 * @param {string} text
 * @param {{hasAmount:boolean, hasCategory:boolean, hasPeriod:boolean, wordCount:number}} f
 * @returns {{ intent:string, score:number, ranking: Array<[string, number]> }}
 */
const classify = (text, f) => {
  const lower = normalize(text);
  const isQuestion = /\?\s*$/.test(lower) || QUESTION_START.test(lower);
  const hasAddVerb = ADD_VERBS.test(lower);
  const hasPastVerb = PAST_VERBS.test(lower);
  const polite = /^(?:please |can you |could you |would you |i want to |i'd like to |i would like to )/.test(lower);

  const scores = {};
  Object.entries(RULES).forEach(([intent, rules]) => {
    scores[intent] = sumRules(lower, rules);
  });

  // Short chit-chat only counts when the message really is short.
  ["greeting", "thanks", "cancel"].forEach((k) => {
    if (f.wordCount > 4) scores[k] = 0;
  });

  // ---- add a transaction ----
  let add = 0;
  if (f.hasAmount) {
    if (hasAddVerb) add = 9;
    else if (hasPastVerb) add = 7;
    else if (f.hasCategory && f.wordCount <= 8) add = 6; // "lunch 12", "uber 8.5"
  }
  if (add && isQuestion && !hasAddVerb && !polite) add -= 8;
  if (add && /\bhow much\b/.test(lower)) add -= 8;
  // "set budget to 300", "add 50 to my vacation goal" are different commands
  if (scores.set_budget >= 9 || scores.add_contribution >= 8) add -= 6;
  scores.add = Math.max(add, 0);

  // ---- spending on one category ("how much did I spend on groceries") ----
  if (f.hasCategory) {
    let cs = 0;
    if (/\b(spend|spent|spending|cost|paid|pay|earn|earned|income|expenses?|total|how much)\b/.test(lower)) cs = 10;
    else if (isQuestion) cs = 7;
    if (scores.add >= 6) cs = 0;
    scores.category_spend = cs;
    // a category word makes "by category"/"top category" phrases less specific
    if (cs >= 10 && scores.by_category < 10) scores.by_category = Math.max(0, scores.by_category - 3);
  }

  // "subscriptions" is both a category and a recurring-payment topic
  if (f.hasCategory && scores.recurring && scores.recurring < 10 && /\b(how much|spend|spent|spending|total)\b/.test(lower)) {
    scores.recurring = 0;
  }

  // "how much can I spend per day" is the allowance question, not a summary
  if (scores.budget_left >= 9) scores.summary = Math.max(0, scores.summary - 4);
  if (/\bbudget\b/.test(lower) && /\b(left|remaining|still|per day|daily|allowance)\b/.test(lower)) {
    scores.budget_left = Math.max(scores.budget_left, 9);
    scores.budget_status = Math.max(0, scores.budget_status - 3);
  }
  // "income vs expenses" compares two kinds of money, not two time periods
  if (/\bincome (?:vs\.?|versus|and|against) expenses?\b|\bexpenses? (?:vs\.?|versus|against) income\b/.test(lower) && !/\bcompare\b/.test(lower)) {
    scores.compare = 0;
    if (/\b(year|yearly|annual|over time|monthly|each month|month by month|trend)\b/.test(lower)) scores.trend = Math.max(scores.trend, 9);
    else scores.summary = Math.max(scores.summary, 8);
  }
  // comparison words beat the plain summary
  if (scores.compare >= 7) scores.summary = Math.max(0, scores.summary - 4);
  // "average" questions are not plain summaries either
  if (scores.average >= 9) scores.summary = Math.max(0, scores.summary - 4);
  // "biggest expense" is not a trend even if "year/month" shows up
  if (scores.top_expenses >= 8) scores.trend = Math.max(0, scores.trend - 5);

  const ranking = Object.entries(scores)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1]);
  const [intent, score] = ranking[0] || ["unknown", 0];
  if (score < MIN_SCORE) return { intent: "unknown", score, ranking };
  return { intent, score, ranking };
};

module.exports = { classify, EXAMPLES, MIN_SCORE, QUESTION_START };
