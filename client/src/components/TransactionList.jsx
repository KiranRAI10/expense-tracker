import { Pencil, Trash2, Receipt } from "lucide-react";
import FormattedAmount from "./FormattedAmount";

const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const dayLabel = (key) =>
  new Date(`${key}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

const TransactionList = ({ transactions, onEdit, onDelete, onAdd }) => {
  if (!transactions?.length) {
    return (
      <div className="card flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-ledger/10 text-ledger">
          <Receipt size={20} />
        </div>
        <div>
          <p className="text-sm font-medium text-ink">Nothing here yet</p>
          <p className="mt-1 text-sm text-slate">
            No transactions match these filters. Try another month, or add one.
          </p>
        </div>
        {onAdd && (
          <button onClick={onAdd} className="btn-primary mt-1">
            Add transaction
          </button>
        )}
      </div>
    );
  }

  // Group by day (newest first, as the API returns them) with a net figure per day
  const groups = [];
  for (const t of transactions) {
    const key = dayKey(t.date);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, items: [], net: 0 };
      groups.push(g);
    }
    g.items.push(t);
    g.net += t.type === "income" ? t.amount : -t.amount;
  }

  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.key}>
          <div className="mb-1.5 flex items-baseline justify-between px-1">
            <h3 className="text-sm font-medium text-ink">{dayLabel(g.key)}</h3>
            <span
              className={`font-mono text-xs ${g.net >= 0 ? "text-ledger" : "text-slate"}`}
              title="Net for the day"
            >
              {g.net >= 0 ? "+" : "−"}
              <FormattedAmount amount={Math.abs(g.net)} />
            </span>
          </div>

          <div className="card greenbar divide-y divide-ink/5 overflow-hidden">
            {g.items.map((t) => (
              <div key={t._id} className="group flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5">
                <span
                  className="h-8 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: t.category?.color || "#5B6A76" }}
                />

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {t.description || t.category?.name || "Untitled"}
                  </p>
                  <p className="truncate text-xs text-slate">{t.category?.name || "Uncategorised"}</p>
                </div>

                <span
                  className={`shrink-0 font-mono text-sm font-semibold ${
                    t.type === "income" ? "text-ledger" : "text-rust"
                  }`}
                >
                  {t.type === "income" ? "+" : "−"}
                  <FormattedAmount amount={t.amount} />
                </span>

                <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <button
                    onClick={() => onEdit(t)}
                    className="rounded-md p-2 text-slate hover:bg-ink/5 hover:text-ink"
                    aria-label={`Edit ${t.description || "transaction"}`}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => onDelete(t._id)}
                    className="rounded-md p-2 text-slate hover:bg-rust/10 hover:text-rust"
                    aria-label={`Delete ${t.description || "transaction"}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default TransactionList;
