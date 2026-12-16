import { useEffect, useMemo, useState } from "react";
import { Download, FileText, Table2 } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import { useCurrency } from "../context/CurrencyContext";
import { formatCurrency, monthLabel } from "../utils/format";

const iso = (d) => d.toISOString().slice(0, 10);
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));

// Presets are calendar ranges in UTC, matching how the rest of the app buckets months.
const presets = () => {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  return [
    { id: "this-month", label: "This month", from: iso(utc(y, m, 1)), to: iso(utc(y, m + 1, 0)) },
    { id: "last-month", label: "Last month", from: iso(utc(y, m - 1, 1)), to: iso(utc(y, m, 0)) },
    { id: "last-3", label: "Last 3 months", from: iso(utc(y, m - 2, 1)), to: iso(utc(y, m + 1, 0)) },
    { id: "this-year", label: "This year", from: iso(utc(y, 0, 1)), to: iso(utc(y, 11, 31)) },
    { id: "last-year", label: "Last year", from: iso(utc(y - 1, 0, 1)), to: iso(utc(y - 1, 11, 31)) },
  ];
};

const changeText = (pct, upIsGood) => {
  if (pct === null || pct === undefined) return null;
  if (pct === 0) return { text: "same as before", tone: "text-slate" };
  const good = upIsGood ? pct > 0 : pct < 0;
  return { text: `${pct > 0 ? "up" : "down"} ${Math.abs(pct)}%`, tone: good ? "text-ledger" : "text-rust" };
};

// A blob error body is still JSON; pull the server's message out of it.
const blobMessage = async (err, fallback) => {
  try {
    const body = err.response?.data;
    if (body instanceof Blob) return JSON.parse(await body.text()).message || fallback;
    return err.response?.data?.message || fallback;
  } catch {
    return fallback;
  }
};

const Reports = () => {
  const { baseCurrency } = useCurrency();
  const options = useMemo(presets, []);
  const [preset, setPreset] = useState("this-month");
  const [from, setFrom] = useState(options[0].from);
  const [to, setTo] = useState(options[0].to);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState("");

  const rangeOk = Boolean(from && to && from <= to);

  const choose = (p) => {
    setPreset(p.id);
    setFrom(p.from);
    setTo(p.to);
  };

  // live preview whenever the range or currency changes
  useEffect(() => {
    if (!rangeOk) {
      setReport(null);
      setLoading(false);
      setError(from && to ? "The end date must be on or after the start date." : "");
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const { data } = await api.get("/reports/preview", {
          params: { from, to, currency: baseCurrency },
          signal: controller.signal,
        });
        setReport(data);
      } catch (err) {
        if (err.code !== "ERR_CANCELED") {
          setReport(null);
          setError(err.response?.data?.message || "Could not build the report. Try again.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [from, to, baseCurrency, rangeOk]);

  const download = async (format) => {
    setDownloading(format);
    setError("");
    try {
      const res = await api.get("/reports/download", {
        params: { from, to, currency: baseCurrency, format },
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ledger-report-${from}_to_${to}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(await blobMessage(err, `Could not download the ${format.toUpperCase()}. Try again.`));
    } finally {
      setDownloading("");
    }
  };

  const money = (n) => formatCurrency(n, report?.currency || baseCurrency);
  const s = report?.summary;
  const empty = report && s.transactionCount === 0;
  const incomeChange = report && changeText(report.previous.incomeChangePct, true);
  const expenseChange = report && changeText(report.previous.expenseChangePct, false);

  return (
    <Layout>
      <h1 className="page-title">Reports</h1>
      <p className="page-sub">Pick a period, check the summary, then download it as a PDF or a spreadsheet.</p>

      <div className="card mt-6 p-5">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {options.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => choose(p)}
              aria-pressed={preset === p.id}
              className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                preset === p.id
                  ? "border-ledger bg-ledger text-white"
                  : "border-ink/15 bg-white text-ink hover:bg-paper-dim"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="report-from" className="field-label">
              From
            </label>
            <input
              id="report-from"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                setPreset("custom");
              }}
              className="field !w-auto"
            />
          </div>
          <div>
            <label htmlFor="report-to" className="field-label">
              To
            </label>
            <input
              id="report-to"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setPreset("custom");
              }}
              className="field !w-auto"
            />
          </div>

          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
            <button
              type="button"
              onClick={() => download("pdf")}
              disabled={!rangeOk || Boolean(downloading)}
              className="btn-primary flex-1 sm:flex-none"
            >
              {downloading === "pdf" ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : (
                <FileText size={16} />
              )}
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => download("csv")}
              disabled={!rangeOk || Boolean(downloading)}
              className="btn-secondary flex-1 sm:flex-none"
            >
              {downloading === "csv" ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink border-t-transparent" />
              ) : (
                <Table2 size={16} />
              )}
              Download CSV
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-slate">
          Amounts are shown in {baseCurrency}. Change this from the currency menu at the top of the page. The CSV lists every
          transaction in the period. The PDF adds the summary, categories, budgets and goals.
        </p>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg bg-rust/10 px-3 py-2 text-sm text-rust">
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="mt-6 space-y-4" aria-busy="true">
          <div className="skeleton h-40" />
          <div className="skeleton h-56" />
        </div>
      ) : report ? (
        <div className={`mt-6 space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`} aria-live="polite">
          <div className="card overflow-hidden">
            <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.1fr_1fr] lg:items-end">
              <div>
                <p className="text-sm text-slate">{s.net >= 0 ? "Saved in this period" : "Overspent in this period"}</p>
                <p
                  className={`mt-2 font-display text-5xl font-medium tracking-tight sm:text-6xl ${
                    s.net >= 0 ? "text-ink" : "text-rust"
                  }`}
                >
                  {money(Math.abs(s.net))}
                </p>
                <p className="mt-2 text-sm text-slate">
                  {s.savingsRate === null
                    ? "No income recorded"
                    : s.savingsRate >= 0
                    ? `${s.savingsRate}% of income saved`
                    : `Spent ${Math.round((100 - s.savingsRate) * 10) / 10}% of income`}{" "}
                  ·{" "}
                  {s.transactionCount} transactions · {money(s.averageDailySpend)} spent a day
                </p>
              </div>
              <dl className="space-y-3 text-sm">
                <div className="ledger-row">
                  <dt className="text-slate">Income</dt>
                  <span className="leader" />
                  <dd className="font-mono font-medium text-ledger">{money(s.income)}</dd>
                </div>
                <div className="ledger-row">
                  <dt className="text-slate">Expenses</dt>
                  <span className="leader" />
                  <dd className="font-mono font-medium text-rust">{money(s.expense)}</dd>
                </div>
                {(incomeChange || expenseChange) && (
                  <p className="border-t border-ink/10 pt-3 text-xs text-slate">
                    Against the previous {report.period.days} days:{" "}
                    {incomeChange && (
                      <>
                        income <span className={incomeChange.tone}>{incomeChange.text}</span>
                      </>
                    )}
                    {incomeChange && expenseChange && ", "}
                    {expenseChange && (
                      <>
                        expenses <span className={expenseChange.tone}>{expenseChange.text}</span>
                      </>
                    )}
                  </p>
                )}
              </dl>
            </div>
          </div>

          {empty ? (
            <div className="card flex flex-col items-center gap-1 px-6 py-12 text-center">
              <Download size={20} className="text-slate" />
              <p className="mt-2 text-sm font-medium text-ink">Nothing recorded in this period</p>
              <p className="text-sm text-slate">Pick a different range. A report for an empty period is still available to download.</p>
            </div>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {report.expensesByCategory.length > 0 && (
                <section className="card p-5 sm:p-6">
                  <h2 className="section-title">Where the money went</h2>
                  <ul className="mt-4 space-y-3">
                    {report.expensesByCategory.slice(0, 8).map((c) => (
                      <li key={c.name}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                            <span className="truncate text-ink">{c.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-slate">
                            {c.pct}% · <span className="font-medium text-ink">{money(c.total)}</span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/10">
                          <div className="h-full rounded-full" style={{ width: `${Math.min(100, c.pct)}%`, backgroundColor: c.color }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {report.expensesByCategory.length > 8 && (
                    <p className="mt-3 text-xs text-slate">+ {report.expensesByCategory.length - 8} more in the PDF</p>
                  )}
                </section>
              )}

              {report.monthly.length > 1 && (
                <section className="card p-5 sm:p-6">
                  <h2 className="section-title">Month by month</h2>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[22rem] text-sm">
                      <thead>
                        <tr className="text-left text-xs text-slate">
                          <th className="py-2 font-medium">Month</th>
                          <th className="py-2 text-right font-medium">Income</th>
                          <th className="py-2 text-right font-medium">Expenses</th>
                          <th className="py-2 text-right font-medium">Net</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/5 font-mono text-xs">
                        {report.monthly.map((r) => (
                          <tr key={r.month}>
                            <td className="py-2.5 font-body text-sm text-ink">{monthLabel(r.month)}</td>
                            <td className="py-2.5 text-right text-ledger">{money(r.income)}</td>
                            <td className="py-2.5 text-right text-rust">{money(r.expense)}</td>
                            <td className={`py-2.5 text-right font-semibold ${r.net < 0 ? "text-rust" : "text-ink"}`}>{money(r.net)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {report.budgets.length > 0 && (
                <section className="card p-5 sm:p-6">
                  <h2 className="section-title">Budgets</h2>
                  <ul className="mt-3 divide-y divide-ink/5 text-sm">
                    {report.budgets.slice(0, 8).map((b) => (
                      <li key={`${b.month}-${b.category}`} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0 truncate text-ink">
                          {b.category} <span className="text-xs text-slate">{monthLabel(b.month)}</span>
                        </span>
                        <span className="shrink-0 font-mono text-xs">
                          {money(b.spent)} of {money(b.limit)}{" "}
                          <span className={b.status === "Over budget" ? "text-rust" : b.status === "Close to limit" ? "text-amber" : "text-ledger"}>
                            {b.pct}%
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {report.goals.length > 0 && (
                <section className="card p-5 sm:p-6">
                  <h2 className="section-title">Savings goals today</h2>
                  <ul className="mt-3 space-y-3 text-sm">
                    {report.goals.map((g) => (
                      <li key={g.name + g.targetDate}>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-ink">{g.name}</span>
                          <span className="shrink-0 font-mono text-xs text-slate">
                            {formatCurrency(g.saved, g.currency)} of {formatCurrency(g.target, g.currency)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/10">
                          <div className="h-full rounded-full bg-ledger" style={{ width: `${Math.min(100, g.percentage)}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      ) : null}
    </Layout>
  );
};

export default Reports;
