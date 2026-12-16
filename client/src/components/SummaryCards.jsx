import FormattedAmount from "./FormattedAmount";

/**
 * The month as a statement, not three identical tiles.
 * The balance is the headline; income and spending read as the two lines that produce it,
 * with a bar showing how much of the income has been spent.
 */
const SummaryCards = ({ summary, loading }) => {
  const income = summary?.income || 0;
  const expense = summary?.expense || 0;
  const balance = summary?.balance ?? income - expense;
  const spentPct = income > 0 ? Math.min(100, Math.round((expense / income) * 100)) : expense > 0 ? 100 : 0;
  const overspent = income > 0 && expense > income;

  if (loading && !summary) {
    return (
      <div className="card p-6 sm:p-8">
        <div className="skeleton h-4 w-28" />
        <div className="skeleton mt-4 h-10 w-56" />
        <div className="skeleton mt-8 h-2 w-full" />
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.1fr_1fr] lg:items-end">
        <div>
          <p className="text-sm text-slate">{balance >= 0 ? "Left this month" : "Overspent this month"}</p>
          <p
            className={`mt-2 font-display text-5xl font-medium tracking-tight sm:text-6xl ${
              balance >= 0 ? "text-ink" : "text-rust"
            }`}
          >
            <FormattedAmount amount={balance} />
          </p>
        </div>

        <dl className="space-y-3 text-sm">
          <div className="ledger-row">
            <dt className="text-slate">Income</dt>
            <span className="leader" />
            <dd className="font-mono font-medium text-ledger">
              <FormattedAmount amount={income} />
            </dd>
          </div>
          <div className="ledger-row">
            <dt className="text-slate">Expenses</dt>
            <span className="leader" />
            <dd className="font-mono font-medium text-rust">
              <FormattedAmount amount={expense} />
            </dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-ink/10 bg-paper-dim/50 px-6 py-4 sm:px-8">
        <div className="flex items-center justify-between text-xs text-slate">
          <span>{income > 0 || expense > 0 ? `${spentPct}% of income spent` : "No activity yet this month"}</span>
          {overspent && <span className="font-medium text-rust">Spending is above income</span>}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              overspent || spentPct >= 90 ? "bg-rust" : spentPct >= 75 ? "bg-amber" : "bg-ledger"
            }`}
            style={{ width: `${spentPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};

export default SummaryCards;
