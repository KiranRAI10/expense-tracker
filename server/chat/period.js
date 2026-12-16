// Understands time phrases in a message: "last month", "october", "last 3 months",
// "this week", "2026", "oct 25", "3 days ago"... Everything is UTC, like the rest of the app.

const { MONTHS } = require("./amount");

const DAY = 86400000;
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const startOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const monthIndexOf = (name) => MONTH_NAMES.indexOf(String(name).slice(0, 3).toLowerCase());
const fmtDay = (d) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const makePeriod = (start, end, label, kind, extra = {}) => ({
  start,
  end,
  label,
  kind,
  key: `${kind}:${start.toISOString().slice(0, 10)}:${end.toISOString().slice(0, 10)}`,
  ...extra,
});

const monthPeriod = (year, monthIdx) => {
  const start = new Date(Date.UTC(year, monthIdx, 1));
  const end = new Date(Date.UTC(year, monthIdx + 1, 1));
  return makePeriod(start, end, `${MONTH_LONG[start.getUTCMonth()]} ${start.getUTCFullYear()}`, "month", {
    month: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`,
  });
};

const yearPeriod = (year) =>
  makePeriod(new Date(Date.UTC(year, 0, 1)), new Date(Date.UTC(year + 1, 0, 1)), String(year), "year", { year });

const dayPeriod = (date, now) => {
  const start = startOfDay(date);
  const today = startOfDay(now);
  const diff = Math.round((start - today) / DAY);
  const label = diff === 0 ? "today" : diff === -1 ? "yesterday" : fmtDay(start);
  return makePeriod(start, addDays(start, 1), label, "day");
};

// Monday-based weeks
const weekPeriod = (now, offset = 0) => {
  const today = startOfDay(now);
  const sinceMonday = (today.getUTCDay() + 6) % 7;
  const start = addDays(today, -sinceMonday + offset * 7);
  const end = addDays(start, 7);
  const label = offset === 0 ? "this week" : offset === -1 ? "last week" : `week of ${fmtDay(start)}`;
  return makePeriod(start, end, label, "week");
};

const currentMonthPeriod = (now = new Date()) => monthPeriod(now.getUTCFullYear(), now.getUTCMonth());

const rangeDays = (n, now) => {
  const today = startOfDay(now);
  return makePeriod(addDays(today, -(n - 1)), addDays(today, 1), `the last ${n} day${n === 1 ? "" : "s"}`, "range", {
    unit: "days",
    count: n,
  });
};

const rangeMonths = (n, now) => {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const start = new Date(Date.UTC(y, m - (n - 1), 1));
  const end = new Date(Date.UTC(y, m + 1, 1));
  return makePeriod(start, end, `the last ${n} month${n === 1 ? "" : "s"}`, "range", { unit: "months", count: n });
};

const monthWithImplicitYear = (monthIdx, explicitYear, now) => {
  if (explicitYear) return monthPeriod(explicitYear, monthIdx);
  // "in October" means the most recent October that is not in the future
  const year = monthIdx > now.getUTCMonth() ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  return monthPeriod(year, monthIdx);
};

// ---- Single date (used when adding a transaction) --------------------------------------

const parseDate = (text, now = new Date()) => {
  const lower = String(text).toLowerCase();
  const today = startOfDay(now);

  let m = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!Number.isNaN(d.getTime()) && +m[2] >= 1 && +m[2] <= 12) return d;
  }
  m = lower.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/); // dd/mm/yyyy
  if (m) {
    const year = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const d = new Date(Date.UTC(year, +m[2] - 1, +m[1]));
    if (!Number.isNaN(d.getTime()) && +m[2] >= 1 && +m[2] <= 12) return d;
  }

  const md = new RegExp(`\\b(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+((?:19|20)\\d{2}))?\\b`, "i");
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS})\\b(?:,?\\s+((?:19|20)\\d{2}))?`, "i");
  let monthIdx;
  let day;
  let year;
  if ((m = lower.match(md))) {
    monthIdx = monthIndexOf(m[1]);
    day = +m[2];
    year = m[3] ? +m[3] : null;
  } else if ((m = lower.match(dm))) {
    day = +m[1];
    monthIdx = monthIndexOf(m[2]);
    year = m[3] ? +m[3] : null;
  }
  if (monthIdx !== undefined && monthIdx >= 0 && day >= 1 && day <= 31) {
    const y = year || now.getUTCFullYear();
    let d = new Date(Date.UTC(y, monthIdx, day));
    if (!year && d > addDays(today, 1)) d = new Date(Date.UTC(y - 1, monthIdx, day));
    if (!Number.isNaN(d.getTime()) && d.getUTCDate() === day) return d;
  }

  if (/\bday before yesterday\b/.test(lower)) return addDays(today, -2);
  if (/\byesterday\b/.test(lower)) return addDays(today, -1);
  if (/\btomorrow\b/.test(lower)) return addDays(today, 1);
  if (/\btoday\b|\btonight\b|\bthis morning\b/.test(lower)) return today;

  m = lower.match(/\b(\d+)\s+days?\s+(?:ago|back|earlier)\b/);
  if (m) return addDays(today, -parseInt(m[1], 10));
  m = lower.match(/\b(\d+)\s+weeks?\s+ago\b/);
  if (m) return addDays(today, -7 * parseInt(m[1], 10));
  if (/\b(?:last week|a week ago)\b/.test(lower)) return addDays(today, -7);

  const wdNames = "sunday|monday|tuesday|wednesday|thursday|friday|saturday";
  const wd = lower.match(new RegExp(`\\b(?:(last|next|this|on)\\s+)?(${wdNames})\\b`));
  const wdShort = lower.match(/\b(last|next|on)\s+(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/);
  const hit = wd ? [wd[0], wd[1], wd[2]] : wdShort ? [wdShort[0], wdShort[1], wdShort[2]] : null;
  if (hit) {
    const qualifier = hit[1];
    const target = WEEKDAYS.findIndex((n) => n.startsWith(hit[2].slice(0, 3)));
    if (target >= 0) {
      const diffBack = (today.getUTCDay() - target + 7) % 7; // 0 = today
      if (qualifier === "next") return addDays(today, (target - today.getUTCDay() + 7) % 7 || 7);
      if (qualifier === "last") return addDays(today, -(diffBack || 7));
      return addDays(today, -diffBack);
    }
  }
  return null;
};

// ---- Periods (used when asking questions) -----------------------------------------------

const RULES = [
  { re: /\btoday\b/, build: (m, now) => dayPeriod(now, now) },
  { re: /\byesterday\b/, build: (m, now) => dayPeriod(addDays(now, -1), now) },
  { re: /\b(?:this|current) week\b/, build: (m, now) => weekPeriod(now, 0) },
  { re: /\b(?:last|previous|prior) week\b/, build: (m, now) => weekPeriod(now, -1) },
  { re: /\bpast week\b/, build: (m, now) => rangeDays(7, now) },
  { re: /\b(?:this|current) month\b/, build: (m, now) => currentMonthPeriod(now) },
  {
    re: /\b(?:last|previous|prior) month\b/,
    build: (m, now) => monthPeriod(now.getUTCFullYear(), now.getUTCMonth() - 1),
  },
  { re: /\bpast month\b/, build: (m, now) => rangeDays(30, now) },
  { re: /\b(?:this year|year to date|ytd)\b/, build: (m, now) => yearPeriod(now.getUTCFullYear()) },
  { re: /\b(?:last|previous|prior) year\b/, build: (m, now) => yearPeriod(now.getUTCFullYear() - 1) },
  { re: /\bpast year\b/, build: (m, now) => rangeMonths(12, now) },
  {
    re: /\b(?:last|past|previous)\s+(\d+)\s+(days?|weeks?|months?|years?)\b/,
    build: (m, now) => {
      const n = Math.min(parseInt(m[1], 10), 60);
      if (!n) return null;
      if (m[2].startsWith("day")) return rangeDays(n, now);
      if (m[2].startsWith("week")) return rangeDays(n * 7, now);
      if (m[2].startsWith("month")) return rangeMonths(Math.min(n, 24), now);
      return rangeMonths(Math.min(n, 5) * 12, now);
    },
  },
  {
    re: /\b(\d{4})-(0?[1-9]|1[0-2])\b(?!-)/,
    build: (m) => monthPeriod(+m[1], +m[2] - 1),
  },
];

// month names are special: "may" is also a verb, and "oct 25" is a day, not a month
const MONTH_RE = new RegExp(`\\b(${MONTHS})\\b\\.?(?:\\s+(?:of\\s+)?((?:19|20)\\d{2}))?`, "gi");

const scanMonthNames = (lower, now) => {
  const out = [];
  let m;
  MONTH_RE.lastIndex = 0;
  while ((m = MONTH_RE.exec(lower)) !== null) {
    const name = m[1].toLowerCase();
    const after = lower.slice(m.index + m[0].length);
    const before = lower.slice(0, m.index);
    if (name === "may" && !m[2] && !/\b(?:in|during|of|for|since|from|to|last|this|and|vs)\s*$/.test(before)) continue;
    // "oct 25" -> a single day
    const dayMatch = !m[2] && after.match(/^\s*(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:k\b|,\d))/);
    if (dayMatch) {
      const d = parseDate(`${m[1]} ${dayMatch[1]}`, now);
      if (d) out.push({ index: m.index, end: m.index + m[0].length + dayMatch[0].length, period: dayPeriod(d, now) });
      continue;
    }
    out.push({
      index: m.index,
      end: m.index + m[0].length,
      period: monthWithImplicitYear(monthIndexOf(name), m[2] ? +m[2] : null, now),
    });
  }
  return out;
};

// Every period mentioned in the message, in the order it appears.
const parsePeriods = (text, now = new Date()) => {
  const lower = String(text).toLowerCase();
  const hits = [];
  RULES.forEach((rule) => {
    const re = new RegExp(rule.re.source, "g");
    let m;
    while ((m = re.exec(lower)) !== null) {
      const period = rule.build(m, now);
      if (period) hits.push({ index: m.index, end: m.index + m[0].length, period });
    }
  });
  const named = scanMonthNames(lower, now);
  named.forEach((h) => hits.push(h));

  // bare year: "in 2025", "2025 summary"
  const yearRe =
    /\b(?:in|during|for|throughout|year)\s+((?:19|20)\d{2})\b|\b((?:19|20)\d{2})\s+(?:summary|trend|spending|expenses?|overview|income)\b/g;
  let y;
  while ((y = yearRe.exec(lower)) !== null) {
    const yr = +(y[1] || y[2]);
    const nearMonth = named.some((h) => h.period.start.getUTCFullYear() === yr && Math.abs(h.index - y.index) < 12);
    if (!nearMonth) hits.push({ index: y.index, end: y.index + y[0].length, period: yearPeriod(yr) });
  }

  // drop overlapping hits (e.g. "last 3 months" must not also match "last month")
  hits.sort((a, b) => a.index - b.index || b.end - a.end);
  const result = [];
  let lastEnd = -1;
  hits.forEach((h) => {
    if (h.index >= lastEnd) {
      result.push(h.period);
      lastEnd = h.end;
    }
  });
  return result;
};

const parsePeriod = (text, now = new Date()) => parsePeriods(text, now)[0] || null;

// The window of the same size right before `period`.
const previousPeriod = (period, now = new Date()) => {
  const s = period.start;
  switch (period.kind) {
    case "month":
      return monthPeriod(s.getUTCFullYear(), s.getUTCMonth() - 1);
    case "year":
      return yearPeriod(s.getUTCFullYear() - 1);
    case "week":
      return weekPeriod(addDays(s, -7), 0);
    case "day":
      return dayPeriod(addDays(s, -1), now);
    default: {
      if (period.unit === "months") {
        const n = period.count;
        const start = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - n, 1));
        return makePeriod(start, s, `the ${n} month${n === 1 ? "" : "s"} before that`, "range", {
          unit: "months",
          count: n,
        });
      }
      const n = Math.round((period.end - s) / DAY);
      return makePeriod(addDays(s, -n), s, `the ${n} days before that`, "range", { unit: "days", count: n });
    }
  }
};

// Days of `period` that have already passed (at least 1) – used for averages.
const elapsedDays = (period, now = new Date()) => {
  const end = Math.min(period.end.getTime(), startOfDay(now).getTime() + DAY);
  return Math.max(1, Math.round((end - period.start.getTime()) / DAY));
};

const totalDays = (period) => Math.max(1, Math.round((period.end - period.start) / DAY));

// Calendar months covered by a period (for trend charts), at most 24.
const monthsIn = (period) => {
  const out = [];
  let y = period.start.getUTCFullYear();
  let m = period.start.getUTCMonth();
  while (new Date(Date.UTC(y, m, 1)) < period.end && out.length < 24) {
    out.push(monthPeriod(y, m));
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return out;
};

// Revive a period that travelled through JSON (dates become strings).
const reviveStoredPeriod = (p) => {
  if (!p || !p.start || !p.end) return null;
  const start = new Date(p.start);
  const end = new Date(p.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { ...p, start, end };
};

module.exports = {
  parseDate,
  parsePeriod,
  parsePeriods,
  previousPeriod,
  currentMonthPeriod,
  monthPeriod,
  yearPeriod,
  weekPeriod,
  rangeDays,
  rangeMonths,
  dayPeriod,
  elapsedDays,
  totalDays,
  monthsIn,
  reviveStoredPeriod,
  startOfDay,
  addDays,
  fmtDay,
  MONTH_LONG,
};
