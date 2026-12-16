// CSV export. Spreadsheet apps run text that starts with = + - @ as a formula, so
// descriptions typed by a user (or a shared household member) are neutralised.
const cell = (value) => {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const row = (cols) => cols.map(cell).join(",");

// Transactions as a table: one row per entry, amounts already converted.
const transactionsCsv = (report) => {
  const lines = [row(["Date", "Type", "Category", "Description", `Amount (${report.currency})`])];
  report.transactions.forEach((t) => {
    // numbers are written as numbers (no formula guard) so spreadsheets can total them
    lines.push(
      [cell(t.date), cell(t.type), cell(t.category), cell(t.description), (t.type === "income" ? 1 : -1) * t.amount]
        .map((c) => (typeof c === "number" ? c.toFixed(2) : c))
        .join(",")
    );
  });
  // BOM so Excel reads UTF-8 (accents, symbols) correctly
  return `﻿${lines.join("\r\n")}\r\n`;
};

module.exports = { transactionsCsv, cell };
