import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { isConflict } from "../../services/householdApi";

const today = () => new Date().toISOString().slice(0, 10);
const emptyForm = { amount: "", type: "expense", category: "", description: "", date: today() };

const newRequestId = () =>
  globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const fromEntry = (e) => ({
  amount: e.amount,
  type: e.type,
  category: e.category?._id || e.category,
  description: e.description || "",
  date: e.date?.slice(0, 10) || today(),
});

/**
 * Add / edit a shared household entry.
 * - Every edit carries the entry's `version`; if someone else saved first the
 *   server answers 409 with the latest entry, which is loaded into the form so
 *   the user can review and save again.
 * - New entries carry a clientRequestId so a double-click can't add them twice.
 */
const HouseholdExpenseForm = ({ categories, initialData, onSubmit, onClose }) => {
  const [form, setForm] = useState(initialData ? fromEntry(initialData) : emptyForm);
  const [version, setVersion] = useState(initialData?.version);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const requestId = useRef(newRequestId());

  const filteredCategories = categories.filter((c) => c.type === form.type);

  useEffect(() => {
    if (form.category && !filteredCategories.some((c) => c._id === form.category)) {
      setForm((f) => ({ ...f, category: "" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.type]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setNotice("");
    if (!form.amount || Number(form.amount) <= 0) {
      setError("Enter an amount greater than 0.");
      return;
    }
    if (!form.category) {
      setError("Select a category.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = { ...form, amount: Number(form.amount) };
      if (initialData) payload.version = version;
      else payload.clientRequestId = requestId.current;
      await onSubmit(payload);
      onClose();
    } catch (err) {
      if (isConflict(err) && err.response.data.current) {
        const current = err.response.data.current;
        setForm(fromEntry(current));
        setVersion(current.version);
        setNotice(err.response.data.message);
      } else {
        setError(err.response?.data?.message || "Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-4">
      <div className="w-full max-w-md rounded-lg bg-paper p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-ink">
            {initialData ? "Edit shared entry" : "Add shared entry"}
          </h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate hover:bg-ink/5 hover:text-ink"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {notice && (
          <div className="mt-3 rounded-md bg-amber/10 px-3 py-2 text-sm text-amber">{notice}</div>
        )}
        {error && (
          <div className="mt-3 rounded-md bg-rust/10 px-3 py-2 text-sm text-rust">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex rounded-md border border-ink/10 bg-white p-1">
            {["expense", "income"].map((t) => (
              <button
                type="button"
                key={t}
                onClick={() => setForm((f) => ({ ...f, type: t }))}
                className={`flex-1 rounded py-1.5 text-sm font-medium capitalize transition ${
                  form.type === t
                    ? t === "expense"
                      ? "bg-rust text-white"
                      : "bg-ledger text-white"
                    : "text-slate hover:bg-paper-dim"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Amount
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-ledger focus:ring-1 focus:ring-ledger"
              placeholder="0.00"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Category
            </label>
            <select
              required
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger focus:ring-1 focus:ring-ledger"
            >
              <option value="">Select a category</option>
              {filteredCategories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Description
            </label>
            <input
              type="text"
              maxLength={200}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger focus:ring-1 focus:ring-ledger"
              placeholder="Optional note"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Date
            </label>
            <input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-ledger focus:ring-1 focus:ring-ledger"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-ink transition hover:bg-paper-dim"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light disabled:opacity-50"
            >
              {submitting ? "Saving…" : notice ? "Save latest" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default HouseholdExpenseForm;
