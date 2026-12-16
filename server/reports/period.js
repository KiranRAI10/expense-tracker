// Date-range handling for reports. All dates are UTC calendar days, matching the rest of the app.
const DAY = 86400000;
const MAX_DAYS = 1830; // five years

const isoDay = (d) => d.toISOString().slice(0, 10);

const parseDay = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || isoDay(d) !== s ? null : d;
};

// from/to are inclusive "YYYY-MM-DD" strings. Returns a half-open [start, end) range.
const parseRange = (from, to) => {
  const start = parseDay(from);
  const last = parseDay(to);
  if (!start || !last) {
    const err = new Error("Choose a start and end date (YYYY-MM-DD).");
    err.status = 400;
    throw err;
  }
  if (last < start) {
    const err = new Error("The end date must be on or after the start date.");
    err.status = 400;
    throw err;
  }
  const end = new Date(last.getTime() + DAY);
  const days = Math.round((end - start) / DAY);
  if (days > MAX_DAYS) {
    const err = new Error("Reports can cover at most 5 years. Choose a shorter range.");
    err.status = 400;
    throw err;
  }
  return { start, end, from: isoDay(start), to: isoDay(last), days };
};

// The same-length range immediately before this one, for "vs previous period".
const previousRange = ({ start, days }) => {
  const prevEnd = start;
  const prevStart = new Date(start.getTime() - days * DAY);
  return { start: prevStart, end: prevEnd, days };
};

const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

// Every calendar month touched by the range, oldest first.
const monthsIn = ({ start, end }) => {
  const out = [];
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor < end) {
    out.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
};

module.exports = { parseRange, previousRange, monthsIn, monthKey, isoDay, MAX_DAYS };
