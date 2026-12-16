import { useEffect, useState, useCallback } from "react";
import { Plus, Trash2, Clock, AlertTriangle, CheckCircle2 } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import MonthSwitcher from "../components/MonthSwitcher";
import { currentMonthStr } from "../utils/format";
import FormattedAmount from "../components/FormattedAmount";
import { Confirm } from "../components/Alert";

// tone drives both the badge and the progress bar so they always agree
const STATUS_CONFIG = {
  OK: { label: "On track", tone: "ok", icon: CheckCircle2 },
  WARNING: { label: "Getting close", tone: "warn", icon: AlertTriangle },
  CRITICAL: { label: "Nearly used up", tone: "warn", icon: AlertTriangle },
  OVER: { label: "Over budget", tone: "bad", icon: AlertTriangle },
  AT_RISK: { label: "Likely to go over", tone: "warn", icon: Clock },
};
const TONE = {
  ok: { badge: "bg-ledger/10 text-ledger", bar: "bg-ledger" },
  warn: { badge: "bg-amber/10 text-amber", bar: "bg-amber" },
  bad: { badge: "bg-rust/10 text-rust", bar: "bg-rust" },
};

const Stat = ({ label, children, tone = "text-ink" }) => (
  <div className="card p-4 sm:p-5">
    <p className="text-sm text-slate">{label}</p>
    <p className={`mt-1 font-mono text-xl font-semibold ${tone}`}>{children}</p>
  </div>
);

const Budgets = () => {
  const [month, setMonth] = useState(currentMonthStr());
  const [data, setData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [monitorRes, categoriesRes] = await Promise.all([
        api.get(`/budget-monitor/monitor?month=${month}`),
        api.get("/categories"),
      ]);
      setData(monitorRes.data);
      setCategories(categoriesRes.data.filter((c) => c.type === "expense"));
    } catch (err) {
      setError(err.response?.data?.message || "Could not load budgets.");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");
    if (!category || !limit || Number(limit) <= 0) {
      setError("Choose a category and a limit greater than 0.");
      return;
    }
    try {
      await api.post("/budgets", { category, monthlyLimit: Number(limit), month });
      setCategory("");
      setLimit("");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Could not save budget.");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/budgets/${deleteTarget}`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Could not delete budget.");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <Layout>
        <div className="space-y-4" aria-busy="true">
          <div className="skeleton h-9 w-48" />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
          </div>
          <div className="skeleton h-32" />
          <div className="skeleton h-40" />
        </div>
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout>
        <div role="alert" className="rounded-lg bg-rust/10 px-4 py-3 text-sm text-rust">
          {error || "Could not load budgets."}
        </div>
      </Layout>
    );
  }

  const { budgets, summary, previousMonth, monthLabel } = data;

  // Only count spending in categories that have a budget, so "remaining" means something.
  const totalLimit = budgets.reduce((sum, b) => sum + b.monthlyLimit, 0);
  const budgetedSpent = budgets.reduce((sum, b) => sum + b.spent, 0);
  const remaining = totalLimit - budgetedSpent;
  const overallPct = totalLimit > 0 ? Math.round((budgetedSpent / totalLimit) * 100) : 0;
  const overallTone = overallPct > 100 ? "bad" : overallPct >= 75 ? "warn" : "ok";

  return (
    <Layout>
      <Confirm
        isOpen={Boolean(deleteTarget)}
        title="Delete budget"
        message="Delete this category budget? Your transactions are not affected."
        confirmText="Delete"
        cancelText="Cancel"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Budgets</h1>
          <p className="page-sub">Monthly limits, with a forecast of where each one is heading.</p>
        </div>
        <MonthSwitcher month={month} onChange={setMonth} />
      </div>

      {budgets.length > 0 && summary && (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Stat label="Budgeted">
              <FormattedAmount amount={totalLimit} />
            </Stat>
            <Stat label="Spent against budgets">
              <FormattedAmount amount={budgetedSpent} />
            </Stat>
            <Stat label={remaining >= 0 ? "Left to spend" : "Over by"} tone={remaining >= 0 ? "text-ink" : "text-rust"}>
              <FormattedAmount amount={Math.abs(remaining)} />
            </Stat>
          </div>

          <div className="card mt-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="section-title">{overallPct}% of your budgets used</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[overallTone].badge}`}>
                {overallTone === "ok" ? "On track" : overallTone === "warn" ? "Getting close" : "Over budget"}
              </span>
            </div>
            {previousMonth && previousMonth.total !== 0 && (
              <p className="mt-1 text-xs text-slate">
                Total spending is {previousMonth.trend} by{" "}
                <FormattedAmount amount={Math.abs(previousMonth.difference)} /> compared with{" "}
                {previousMonth.monthLabel}.
              </p>
            )}
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-ink/10">
              <div
                className={`h-full rounded-full transition-all duration-500 ${TONE[overallTone].bar}`}
                style={{ width: `${Math.min(100, overallPct)}%` }}
              />
            </div>
          </div>
        </>
      )}

      <form onSubmit={handleCreate} className="card mt-6 p-5">
        <h2 className="section-title">Set a budget</h2>
        <p className="text-xs text-slate">
          Setting one for a category that already has a budget replaces its limit.
        </p>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-rust/10 px-3 py-2 text-sm text-rust">
            {error}
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <div>
            <label htmlFor="budget-category" className="field-label">
              Category
            </label>
            <select
              id="budget-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="field"
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="budget-limit" className="field-label">
              Monthly limit
            </label>
            <input
              id="budget-limit"
              type="number"
              min="1"
              step="1"
              inputMode="decimal"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className="field font-mono"
              placeholder="0.00"
            />
          </div>
          <button type="submit" className="btn-primary">
            <Plus size={16} /> Save budget
          </button>
        </div>
      </form>

      {budgets.length === 0 ? (
        <div className="card mt-6 flex flex-col items-center gap-1 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">No budgets for {monthLabel} yet</p>
          <p className="text-sm text-slate">Pick a category above and set a limit to start tracking it.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {budgets.map((b) => {
            const cfg = STATUS_CONFIG[b.status] || STATUS_CONFIG.OK;
            const tone = TONE[cfg.tone];
            const Icon = cfg.icon;
            return (
              <div key={b._id} className="card p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: b.category?.color }}
                    />
                    <span className="truncate font-medium text-ink">{b.category?.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${tone.badge}`}>
                      <Icon size={12} strokeWidth={2} /> {cfg.label}
                    </span>
                    <button
                      onClick={() => setDeleteTarget(b._id)}
                      className="rounded-md p-2 text-slate hover:bg-rust/10 hover:text-rust"
                      aria-label={`Delete ${b.category?.name} budget`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-3 text-sm">
                  <p>
                    <FormattedAmount amount={b.spent} className="font-mono font-semibold text-ink" />
                    <span className="text-slate">
                      {" "}of <FormattedAmount amount={b.monthlyLimit} className="font-mono" />
                    </span>
                  </p>
                  <p className={`text-xs ${b.remaining < 0 ? "font-medium text-rust" : "text-slate"}`}>
                    {b.remaining < 0 ? (
                      <>
                        <FormattedAmount amount={Math.abs(b.remaining)} className="font-mono" /> over
                      </>
                    ) : (
                      <>
                        <FormattedAmount amount={b.remaining} className="font-mono" /> left · {b.pct}% used
                      </>
                    )}
                  </p>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-ink/10">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${tone.bar}`}
                    style={{ width: `${Math.min(100, b.pct)}%` }}
                  />
                </div>

                <dl className="mt-4 grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <dt className="text-slate">Forecast for month end</dt>
                    <dd className={`mt-0.5 font-mono text-sm ${b.forecastOverLimit ? "font-semibold text-rust" : "text-ink"}`}>
                      <FormattedAmount amount={b.forecast} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate">Safe per day</dt>
                    <dd className="mt-0.5 font-mono text-sm text-ink">
                      <FormattedAmount amount={Math.max(0, b.safeDailyPace)} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate">Days left</dt>
                    <dd className="mt-0.5 font-mono text-sm text-ink">{b.daysRemaining}</dd>
                  </div>
                </dl>
                {b.recommendation && <p className="mt-3 text-xs text-slate">{b.recommendation}</p>}
              </div>
            );
          })}
        </div>
      )}
    </Layout>
  );
};

export default Budgets;
