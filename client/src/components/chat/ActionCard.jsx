import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, X } from "lucide-react";
import api from "../../services/api";
import FormattedAmount from "../FormattedAmount";

const inputCls =
  "w-full rounded-md border border-ink/10 bg-white px-2 py-1.5 text-xs text-ink outline-none focus:border-ledger";

const toRows = (proposals) =>
  proposals.map((p) => ({
    amount: String(p.amount),
    type: p.type,
    category: p.category || "",
    description: p.description || "",
    date: String(p.date).slice(0, 10),
  }));

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;

// A card shown under the assistant's message. Nothing is saved until Confirm.
// `signal` increases when the user types "yes" instead of clicking Confirm.
const ActionCard = ({ action, categories, status, signal, onResolve, onCancel }) => {
  const [rows, setRows] = useState(() => (action.type === "add_transactions" ? toRows(action.proposals) : []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastSignal = useRef(signal);

  const catById = (id) => categories.find((c) => c._id === id);
  const updateRow = (i, patch) => setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const pickCategory = (i, id) => {
    const cat = catById(id);
    updateRow(i, { category: id, type: cat ? cat.type : rows[i].type });
  };

  const rowsValid =
    rows.length > 0 && rows.every((r) => Number(r.amount) > 0 && r.category && r.date && catById(r.category));

  const confirm = async () => {
    if (busy || status !== "pending") return;
    setError("");
    setBusy(true);
    try {
      if (action.type === "add_transactions") {
        if (!rowsValid) throw new Error("Choose a category and an amount for every entry first.");
        const ids = [];
        for (const r of rows) {
          const { data } = await api.post("/transactions", {
            amount: Number(r.amount),
            type: r.type,
            category: r.category,
            description: r.description || catById(r.category)?.name || "Added via chat",
            date: r.date,
          });
          ids.push(data._id);
        }
        const total = rows.reduce((s, r) => s + (r.type === "income" ? 0 : Number(r.amount)), 0);
        onResolve("done", {
          text:
            rows.length === 1
              ? `Done — added {{amt:${Number(rows[0].amount)}}} ${rows[0].type === "income" ? "income" : "spent"} on ${catById(rows[0].category)?.name}.`
              : `Done — added ${rows.length} entries${total ? ` ({{amt:${total}}} of spending)` : ""}.`,
          undoIds: ids,
        });
      } else if (action.type === "delete_transaction") {
        await api.delete(`/transactions/${action.transaction.id}`);
        onResolve("done", { text: "Deleted. Your most recent transaction is gone." });
      } else if (action.type === "set_budget") {
        const p = action.proposed;
        await api.post("/budgets", { category: p.category, monthlyLimit: p.monthlyLimit, month: p.month });
        onResolve("done", { text: `Done — the ${p.categoryName} budget for ${p.month} is now {{amt:${p.monthlyLimit}}}.` });
      } else if (action.type === "add_contribution") {
        const p = action.proposed;
        await api.post(`/goals/${p.goalId}/contributions`, { amount: p.amount, type: p.kind, date: p.date.slice(0, 10) });
        onResolve("done", {
          text: `Done — ${p.kind === "withdrawal" ? "withdrew" : "added"} {{amt:${p.amount}}} ${p.kind === "withdrawal" ? "from" : "to"} “${p.goalName}”.`,
        });
      }
    } catch (err) {
      setError(errorMessage(err, err.message || "That didn't work. Please try again from the page itself."));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (signal !== lastSignal.current) {
      lastSignal.current = signal;
      confirm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal]);

  if (status !== "pending") {
    const label = { done: "Confirmed", cancelled: "Cancelled", expired: "Expired — ask me again" }[status] || status;
    return (
      <p className="mt-2 flex items-center gap-1 text-[11px] text-slate">
        {status === "done" ? <Check size={12} /> : <X size={12} />} {label}
      </p>
    );
  }

  const title = {
    add_transactions: rows.length > 1 ? `Add ${rows.length} entries` : "Add transaction",
    delete_transaction: "Delete transaction",
    set_budget: "Set budget",
    add_contribution: "Goal contribution",
  }[action.type];

  return (
    <div className="mt-3 rounded-lg border border-amber/30 bg-amber/5 p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-ink">
        <AlertCircle size={14} className="text-amber" /> {title} — review, then confirm
      </div>

      {action.type === "add_transactions" && (
        <div className="mt-2 space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-md bg-white p-2 sm:grid-cols-12">
              <label className="col-span-1 sm:col-span-2">
                <span className="mb-0.5 block text-[10px] uppercase text-slate">Amount</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={r.amount}
                  onChange={(e) => updateRow(i, { amount: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <label className="col-span-1 sm:col-span-4">
                <span className="mb-0.5 block text-[10px] uppercase text-slate">Category</span>
                <select
                  value={r.category}
                  onChange={(e) => pickCategory(i, e.target.value)}
                  className={`${inputCls} ${r.category ? "" : "border-rust"}`}
                >
                  <option value="">Choose…</option>
                  {["expense", "income"].map((t) => (
                    <optgroup key={t} label={t === "expense" ? "Expenses" : "Income"}>
                      {categories.filter((c) => c.type === t).map((c) => (
                        <option key={c._id} value={c._id}>{c.name}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="col-span-1 sm:col-span-3">
                <span className="mb-0.5 block text-[10px] uppercase text-slate">Date</span>
                <input type="date" value={r.date} onChange={(e) => updateRow(i, { date: e.target.value })} className={inputCls} />
              </label>
              <label className="col-span-1 sm:col-span-3">
                <span className="mb-0.5 block text-[10px] uppercase text-slate">Note</span>
                <input
                  type="text"
                  maxLength={80}
                  value={r.description}
                  onChange={(e) => updateRow(i, { description: e.target.value })}
                  className={inputCls}
                />
              </label>
            </div>
          ))}
        </div>
      )}

      {action.type === "delete_transaction" && (
        <p className="mt-2 text-xs text-ink">
          <FormattedAmount amount={action.transaction.amount} className="font-mono font-semibold" />{" "}
          {action.transaction.type === "income" ? "income" : "expense"} · {action.transaction.categoryName}
          {action.transaction.description ? ` · ${action.transaction.description}` : ""}
        </p>
      )}

      {action.type === "set_budget" && (
        <p className="mt-2 text-xs text-ink">
          {action.proposed.categoryName} · {action.proposed.month} ·{" "}
          {action.proposed.current !== null && (
            <>
              <FormattedAmount amount={action.proposed.current} className="font-mono text-slate line-through" /> →{" "}
            </>
          )}
          <FormattedAmount amount={action.proposed.monthlyLimit} className="font-mono font-semibold" />
        </p>
      )}

      {action.type === "add_contribution" && (
        <p className="mt-2 text-xs text-ink">
          {action.proposed.goalName} · <FormattedAmount amount={action.proposed.amount} className="font-mono font-semibold" /> ·{" "}
          {action.proposed.kind === "withdrawal" ? "withdrawal" : "contribution"}
        </p>
      )}

      {error && <p className="mt-2 rounded bg-rust/10 px-2 py-1 text-xs text-rust">{error}</p>}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={confirm}
          disabled={busy || (action.type === "add_transactions" && !rowsValid)}
          className="flex-1 rounded-md bg-ledger px-3 py-1.5 text-xs font-medium text-white hover:bg-ledger/90 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Confirm"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="flex-1 rounded-md border border-ink/10 bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-ink/5 disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default ActionCard;
