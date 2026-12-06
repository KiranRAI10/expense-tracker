import { useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw, AlertTriangle } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import { Alert, Confirm } from "../components/Alert";

const swatches = [
  "#3F7259", "#6B9E7F", "#C1533E", "#D9885A", "#C98A2C",
  "#4E7EA6", "#9C5B8C", "#A65D6E", "#7A6A9E", "#7A7A7A",
];

const Categories = () => {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [type, setType] = useState("expense");
  const [color, setColor] = useState(swatches[0]);
  const [error, setError] = useState("");

  // Alert and confirmation state
  const [alertState, setAlertState] = useState({ isOpen: false, title: "", message: "", type: "error" });
  const [confirmState, setConfirmState] = useState({ isOpen: false, category: null, loading: false });
  const [cascadeState, setCascadeState] = useState({ isOpen: false, category: null, count: 0, loading: false });

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/categories");
      setCategories(data);
    } catch (err) {
      setAlertState({
        isOpen: true,
        title: "Load Error",
        message: err.response?.data?.message || "Failed to load categories.",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Category name is required.");
      return;
    }
    try {
      await api.post("/categories", { name: name.trim(), type, color });
      setName("");
      await load();
      setAlertState({
        isOpen: true,
        title: "Category Created",
        message: `Successfully created "${name.trim()}".`,
        type: "success",
      });
    } catch (err) {
      setError(err.response?.data?.message || "Could not create category.");
    }
  };

  // Trigger initial confirmation dialog
  const promptDelete = (category) => {
    setConfirmState({
      isOpen: true,
      category,
      loading: false,
    });
  };

  // Perform deletion
  const executeDelete = async (category, cascadeMode = null) => {
    const query = cascadeMode ? `?cascade=${cascadeMode}` : "";
    try {
      if (cascadeMode) {
        setCascadeState((prev) => ({ ...prev, loading: true }));
      } else {
        setConfirmState((prev) => ({ ...prev, loading: true }));
      }

      const { data } = await api.delete(`/categories/${category._id}${query}`);
      
      setConfirmState({ isOpen: false, category: null, loading: false });
      setCascadeState({ isOpen: false, category: null, count: 0, loading: false });
      await load();

      setAlertState({
        isOpen: true,
        title: "Category Removed",
        message: data.message || `"${category.name}" has been removed.`,
        type: "success",
      });
    } catch (err) {
      setConfirmState({ isOpen: false, category: null, loading: false });
      setCascadeState((prev) => ({ ...prev, loading: false }));

      const resData = err.response?.data;
      // If transactions exist and need a choice
      if (resData?.hasTransactions) {
        setCascadeState({
          isOpen: true,
          category,
          count: resData.transactionCount || 1,
          loading: false,
        });
        return;
      }

      setAlertState({
        isOpen: true,
        title: "Delete Failed",
        message: resData?.message || "Could not delete this category.",
        type: "error",
      });
    }
  };

  const handleRestoreDefaults = async () => {
    try {
      await api.post("/categories/restore-defaults");
      await load();
      setAlertState({
        isOpen: true,
        title: "Defaults Restored",
        message: "All default categories have been restored to your list.",
        type: "success",
      });
    } catch (err) {
      setAlertState({
        isOpen: true,
        title: "Restore Failed",
        message: err.response?.data?.message || "Could not restore default categories.",
        type: "error",
      });
    }
  };

  const grouped = {
    income: categories.filter((c) => c.type === "income"),
    expense: categories.filter((c) => c.type === "expense"),
  };

  return (
    <Layout>
      {/* Custom Alert Modal */}
      <Alert
        isOpen={alertState.isOpen}
        title={alertState.title}
        message={alertState.message}
        type={alertState.type}
        onClose={() => setAlertState((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Custom Confirm Modal */}
      <Confirm
        isOpen={confirmState.isOpen}
        title={`Delete "${confirmState.category?.name}"?`}
        message={
          confirmState.category?.userId
            ? "Are you sure you want to delete this custom category?"
            : "This is a default category. Removing it will hide it from your category list."
        }
        confirmText={confirmState.category?.userId ? "Delete" : "Remove"}
        cancelText="Keep"
        loading={confirmState.loading}
        onConfirm={() => executeDelete(confirmState.category)}
        onCancel={() => setConfirmState({ isOpen: false, category: null, loading: false })}
      />

      {/* Custom Cascade/In-Use Resolution Modal */}
      {cascadeState.isOpen && cascadeState.category && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="relative w-full max-w-lg rounded-2xl border border-ink/10 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber/10 text-amber">
                <AlertTriangle size={24} strokeWidth={2} />
              </div>

              <div className="flex-1 min-w-0">
                <h3 className="font-display text-base font-semibold text-ink">
                  Category Is In Use
                </h3>
                <p className="mt-1 text-sm text-slate">
                  <span className="font-semibold text-ink">"{cascadeState.category.name}"</span> is
                  currently assigned to{" "}
                  <span className="font-semibold text-ink">{cascadeState.count}</span> transaction(s).
                  How would you like to handle them?
                </p>

                <div className="mt-4 space-y-2.5">
                  <button
                    type="button"
                    disabled={cascadeState.loading}
                    onClick={() => executeDelete(cascadeState.category, "reassign")}
                    className="w-full text-left rounded-xl border border-ink/10 bg-paper-dim/40 p-3.5 hover:border-ledger hover:bg-ledger/5 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-ink group-hover:text-ledger">
                        Reassign Transactions (Recommended)
                      </span>
                      <span className="text-xs bg-ledger/10 text-ledger font-semibold px-2 py-0.5 rounded-full">
                        Safe
                      </span>
                    </div>
                    <p className="text-xs text-slate mt-1">
                      Moves transactions to "Other {cascadeState.category.type === "income" ? "Income" : "Expense"}" so your ledger balance stays accurate.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={cascadeState.loading}
                    onClick={() => executeDelete(cascadeState.category, "delete")}
                    className="w-full text-left rounded-xl border border-ink/10 bg-paper-dim/40 p-3.5 hover:border-rust hover:bg-rust/5 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-ink group-hover:text-rust">
                        Delete Transactions Along With Category
                      </span>
                      <span className="text-xs bg-rust/10 text-rust font-semibold px-2 py-0.5 rounded-full">
                        Permanent
                      </span>
                    </div>
                    <p className="text-xs text-slate mt-1">
                      Permanently removes the {cascadeState.count} transaction(s) and their budget entries.
                    </p>
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                disabled={cascadeState.loading}
                onClick={() => setCascadeState({ isOpen: false, category: null, count: 0, loading: false })}
                className="rounded-lg border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-slate hover:bg-paper-dim hover:text-ink transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Categories</h1>
          <p className="mt-1 text-sm text-slate">
            Manage both standard default categories and your personal custom categories.
          </p>
        </div>

        <button
          onClick={handleRestoreDefaults}
          className="self-start sm:self-auto flex items-center gap-1.5 rounded-lg border border-ink/10 bg-white px-3 py-1.5 text-xs font-medium text-slate hover:bg-paper-dim hover:text-ink transition-colors shadow-sm"
          title="Restore any hidden system categories"
        >
          <RefreshCw size={13} strokeWidth={1.8} />
          Restore Defaults
        </button>
      </div>

      {/* New Category Form */}
      <form onSubmit={handleCreate} className="mt-6 rounded-xl border border-ink/10 bg-white p-5 shadow-sm">
        <h2 className="font-display text-base font-semibold text-ink flex items-center gap-2">
          <Plus size={18} className="text-ledger" /> New category
        </h2>
        {error && <p className="mt-2 text-sm text-rust">{error}</p>}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger"
              placeholder="e.g. Pet care, Freelance"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
              Color
            </label>
            <div className="flex gap-1.5">
              {swatches.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => setColor(s)}
                  className={`h-7 w-7 rounded-full ring-offset-2 transition ${
                    color === s ? "ring-2 ring-ink" : ""
                  }`}
                  style={{ backgroundColor: s }}
                  aria-label={`Choose color ${s}`}
                />
              ))}
            </div>
          </div>
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light"
          >
            <Plus size={16} /> Add category
          </button>
        </div>
      </form>

      {/* Category Lists */}
      {loading ? (
        <div className="mt-12 flex items-center justify-center text-sm text-slate">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-ledger border-t-transparent mr-2" />
          Loading categories…
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
          {["income", "expense"].map((t) => (
            <div key={t} className="rounded-xl border border-ink/10 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-ink/8">
                <h2 className="font-display text-base font-semibold capitalize text-ink flex items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${t === "income" ? "bg-ledger" : "bg-rust"}`}
                  />
                  {t} categories
                </h2>
                <span className="text-xs font-mono text-slate bg-paper-dim px-2 py-0.5 rounded-md">
                  {grouped[t].length} total
                </span>
              </div>

              <div className="mt-3 space-y-1">
                {grouped[t].length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate">No categories found.</p>
                ) : (
                  grouped[t].map((c) => (
                    <div
                      key={c._id}
                      className="group flex items-center justify-between rounded-lg px-2.5 py-2 hover:bg-paper-dim/60 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: c.color }}
                        />
                        <span className="text-sm font-medium text-ink truncate">{c.name}</span>
                        {!c.userId && (
                          <span className="shrink-0 text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-paper-dim text-slate/70">
                            Default
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => promptDelete(c)}
                          className="rounded-md p-1.5 text-slate hover:bg-rust/10 hover:text-rust transition-colors"
                          aria-label={`Delete ${c.name}`}
                          title={c.userId ? "Delete custom category" : "Hide default category"}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Layout>
  );
};

export default Categories;
