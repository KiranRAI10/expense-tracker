const PDFDocument = require("pdfkit");
const { money, percent, pdfSafe } = require("./format");

const INK = "#14212B";
const SLATE = "#5B6A76";
const GREEN = "#2E6B50";
const RUST = "#B8452F";
const AMBER = "#B7801F";
const RULE = "#D9DEDA";
const TINT = "#F2F4F0";

const MARGIN = 48;
const monthName = (m) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const dayName = (d) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Draws the report into a PDFKit document and returns it (call .pipe() before this, then it ends itself). */
const renderPdf = (report, doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, info: {} })) => {
  const cur = report.currency;
  const m = (n) => money(n, cur);
  const W = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 20;

  doc.info.Title = `Ledger report ${report.period.from} to ${report.period.to}`;
  doc.info.Author = "Ledger";

  const ensure = (h) => {
    if (doc.y + h > bottom()) doc.addPage();
  };

  const heading = (text, hint) => {
    ensure(60);
    doc.moveDown(0.8);
    doc.font("Helvetica-Bold").fontSize(13).fillColor(INK).text(text, MARGIN, doc.y);
    if (hint) doc.font("Helvetica").fontSize(8.5).fillColor(SLATE).text(hint);
    doc.moveDown(0.4);
  };

  // generic table: cols = [{ label, width (fraction), align, get(row), color(row)? }]
  const table = (cols, rows) => {
    const widths = cols.map((c) => c.width * W);
    const drawHeader = () => {
      const y = doc.y;
      doc.rect(MARGIN, y, W, 20).fill(TINT);
      let x = MARGIN;
      cols.forEach((c, i) => {
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor(SLATE).text(c.label, x + 6, y + 6, { width: widths[i] - 12, align: c.align || "left", lineBreak: false });
        x += widths[i];
      });
      doc.y = y + 22;
    };
    ensure(50);
    drawHeader();
    rows.forEach((row) => {
      if (doc.y + 18 > bottom()) {
        doc.addPage();
        drawHeader();
      }
      const y = doc.y;
      let x = MARGIN;
      cols.forEach((c, i) => {
        if (c.draw) {
          c.draw(row, x + 6, y, widths[i] - 12);
          x += widths[i];
          return;
        }
        const value = pdfSafe(c.get(row));
        doc
          .font(c.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(9)
          .fillColor(c.color ? c.color(row) : INK)
          .text(value, x + 6, y + 4, { width: widths[i] - 12, align: c.align || "left", lineBreak: false, ellipsis: true });
        x += widths[i];
      });
      doc.moveTo(MARGIN, y + 17).lineTo(MARGIN + W, y + 17).lineWidth(0.4).strokeColor(RULE).stroke();
      doc.y = y + 18;
    });
  };

  // ---------- title ----------
  doc.rect(0, 0, doc.page.width, 92).fill(INK);
  doc.font("Helvetica-Bold").fontSize(22).fillColor("#FFFFFF").text("Ledger", MARGIN, 28);
  doc.font("Helvetica").fontSize(10).fillColor("#B9C2C9").text("Financial report", MARGIN, 56);
  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor("#FFFFFF")
    .text(`${dayName(report.period.from)} to ${dayName(report.period.to)}`, MARGIN, 30, { width: W, align: "right" });
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor("#B9C2C9")
    .text(`${pdfSafe(report.user.name)}  |  Amounts in ${cur}`, MARGIN, 50, { width: W, align: "right" })
    .text(`Generated ${dayName(report.generatedAt.slice(0, 10))}`, MARGIN, 64, { width: W, align: "right" });
  doc.y = 112;

  // ---------- key figures ----------
  const s = report.summary;
  const boxes = [
    { label: "Income", value: m(s.income), color: GREEN },
    { label: "Expenses", value: m(s.expense), color: RUST },
    { label: s.net >= 0 ? "Saved" : "Overspent", value: m(Math.abs(s.net)), color: s.net >= 0 ? INK : RUST },
    { label: "Savings rate", value: s.savingsRate === null ? "n/a" : percent(s.savingsRate), color: s.savingsRate < 0 ? RUST : INK },
  ];
  const bw = (W - 18) / 4;
  const by = doc.y;
  boxes.forEach((b, i) => {
    const x = MARGIN + i * (bw + 6);
    doc.roundedRect(x, by, bw, 54, 5).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.font("Helvetica").fontSize(8.5).fillColor(SLATE).text(b.label, x + 10, by + 10, { width: bw - 20 });
    doc.font("Helvetica-Bold").fontSize(13).fillColor(b.color).text(b.value, x + 10, by + 27, { width: bw - 20, lineBreak: false, ellipsis: true });
  });
  doc.y = by + 66;

  const p = report.previous;
  const move = (pct) => `${pct > 0 ? "up" : pct < 0 ? "down" : "unchanged"}${pct ? ` ${Math.abs(pct)}%` : ""}`;
  const compare = [];
  if (p.incomeChangePct !== null) compare.push(`income ${move(p.incomeChangePct)}`);
  if (p.expenseChangePct !== null) compare.push(`expenses ${move(p.expenseChangePct)}`);
  doc
    .font("Helvetica")
    .fontSize(9.5)
    .fillColor(SLATE)
    .text(
      `${s.transactionCount} transactions, averaging ${m(s.averageDailySpend)} spent per day. ` +
        (compare.length
          ? `Compared with the previous ${report.period.days} days: ${compare.join(", ")}.`
          : "There was no earlier activity to compare with."),
      MARGIN,
      doc.y,
      { width: W, lineGap: 2 }
    );

  // ---------- month by month ----------
  if (report.monthly.length > 1) {
    heading("Month by month");
    table(
      [
        { label: "Month", width: 0.28, get: (r) => monthName(r.month) },
        { label: "Income", width: 0.24, align: "right", get: (r) => m(r.income), color: () => GREEN },
        { label: "Expenses", width: 0.24, align: "right", get: (r) => m(r.expense), color: () => RUST },
        { label: "Net", width: 0.24, align: "right", get: (r) => m(r.net), color: (r) => (r.net < 0 ? RUST : INK), bold: true },
      ],
      report.monthly
    );
  }

  // ---------- categories (with a share bar) ----------
  const categoryTable = (title, list) => {
    if (!list.length) return;
    heading(title);
    table(
      [
        { label: "Category", width: 0.3, get: (r) => r.name },
        {
          label: "Share",
          width: 0.3,
          get: () => "",
          draw: (r, x, y, w) => {
            doc.rect(x, y + 6, w, 5).fill(TINT);
            doc.rect(x, y + 6, Math.max(1, (w * Math.min(100, r.pct)) / 100), 5).fill(/^#[0-9a-f]{6}$/i.test(r.color || "") ? r.color : GREEN);
          },
        },
        { label: "%", width: 0.1, align: "right", get: (r) => percent(r.pct) },
        { label: "Amount", width: 0.3, align: "right", get: (r) => m(r.total), bold: true },
      ],
      list
    );
  };
  categoryTable("Where the money went", report.expensesByCategory);
  categoryTable("Where income came from", report.incomeByCategory);

  // ---------- biggest expenses ----------
  if (report.topExpenses.length) {
    heading("Largest expenses");
    table(
      [
        { label: "Date", width: 0.18, get: (r) => dayName(r.date) },
        { label: "Description", width: 0.4, get: (r) => r.description || r.category },
        { label: "Category", width: 0.2, get: (r) => r.category },
        { label: "Amount", width: 0.22, align: "right", get: (r) => m(r.amount), bold: true, color: () => RUST },
      ],
      report.topExpenses
    );
  }

  // ---------- budgets ----------
  if (report.budgets.length) {
    heading("Budgets", "Spending in each budgeted category for the budget's month.");
    const statusColor = (r) => (r.status === "Over budget" ? RUST : r.status === "Close to limit" ? AMBER : GREEN);
    table(
      [
        { label: "Month", width: 0.14, get: (r) => monthName(r.month) },
        { label: "Category", width: 0.24, get: (r) => r.category },
        { label: "Limit", width: 0.18, align: "right", get: (r) => m(r.limit) },
        { label: "Spent", width: 0.18, align: "right", get: (r) => m(r.spent), bold: true },
        { label: "Used", width: 0.1, align: "right", get: (r) => `${r.pct}%` },
        { label: "Status", width: 0.16, align: "right", get: (r) => r.status, color: statusColor },
      ],
      report.budgets
    );
  }

  // ---------- goals ----------
  if (report.goals.length) {
    heading("Savings goals", "Where each goal stands on the day this report was generated.");
    table(
      [
        { label: "Goal", width: 0.3, get: (r) => r.name },
        { label: "Saved", width: 0.2, align: "right", get: (r) => money(r.saved, r.currency), bold: true },
        { label: "Target", width: 0.2, align: "right", get: (r) => money(r.target, r.currency) },
        { label: "Done", width: 0.1, align: "right", get: (r) => `${r.percentage}%` },
        { label: "Target date", width: 0.2, align: "right", get: (r) => dayName(r.targetDate) },
      ],
      report.goals
    );
  }

  // ---------- transactions ----------
  if (report.transactions.length) {
    doc.addPage();
    doc.y = MARGIN;
    heading(
      "Transactions",
      report.transactionsTruncated
        ? `The latest ${report.transactions.length} are shown here. Download the CSV for every entry.`
        : `${report.transactions.length} entries, newest first.`
    );
    table(
      [
        { label: "Date", width: 0.15, get: (r) => dayName(r.date) },
        { label: "Description", width: 0.37, get: (r) => r.description || "-" },
        { label: "Category", width: 0.24, get: (r) => r.category },
        { label: "Amount", width: 0.24, align: "right", get: (r) => `${r.type === "income" ? "+" : "-"}${m(r.amount)}`, bold: true, color: (r) => (r.type === "income" ? GREEN : INK) },
      ],
      report.transactions
    );
  }

  // ---------- footer on every page ----------
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    doc.page.margins.bottom = 0; // allow drawing in the bottom margin without adding a page
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(SLATE)
      .text(`Ledger report  |  ${report.period.from} to ${report.period.to}`, MARGIN, doc.page.height - 32, { width: W / 2, lineBreak: false })
      .text(`Page ${i + 1} of ${range.count}`, MARGIN + W / 2, doc.page.height - 32, { width: W / 2, align: "right", lineBreak: false });
  }

  doc.end();
  return doc;
};

module.exports = { renderPdf };
