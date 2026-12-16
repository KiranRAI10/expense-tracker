import { useEffect, useState, useCallback } from "react";
import { Plus, Search } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import MonthSwitcher from "../components/MonthSwitcher";
import TransactionList from "../components/TransactionList";
import TransactionForm from "../components/TransactionForm";
import { currentMonthStr } from "../utils/format";
import { Confirm } from "../components/Alert";

const Transactions = () => {
  const [month, setMonth] = useState(currentMonthStr());
  const [type, setType] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadCategories = useCallback(async () => {
    try {
      const { data } = await api.get("/categories");
      setCategories(data);
    } catch {
      // non-critical — form just won't have category options
    }
  }, []);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ month });
      if (type) params.set("type", type);
      if (category) params.set("category", category);
      if (search) params.set("search", search);
      const { data } = await api.get(`/transactions?${params.toString()}`);
      setTransactions(data.transactions);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load transactions.");
      setTransactions([]);
    } finally {
      setLoading(false);
    }
  }, [month, type, category, search]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const timeout = setTimeout(loadTransactions, search ? 300 : 0);
    return () => clearTimeout(timeout);
  }, [loadTransactions, search]);

  const openNew = () => {
    setEditing(null);
    setShowForm(true);
  };

  const handleCreate = async (payload) => {
    await api.post("/transactions", payload);
    await loadTransactions();
  };

  const handleUpdate = async (payload) => {
    await api.put(`/transactions/${editing._id}`, payload);
    await loadTransactions();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/transactions/${deleteTarget}`);
      setDeleteTarget(null);
      await loadTransactions();
    } catch (err) {
      setError(err.response?.data?.message || "Could not delete transaction.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Layout>
      <Confirm
        isOpen={Boolean(deleteTarget)}
        title="Delete transaction"
        message="Are you sure you want to permanently delete this transaction?"
        confirmText="Delete"
        cancelText="Cancel"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Transactions</h1>
          <p className="page-sub">Every entry, grouped by day.</p>
        </div>
        <button onClick={openNew} className="btn-primary shrink-0">
          <Plus size={16} /> Add transaction
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <MonthSwitcher month={month} onChange={setMonth} />

        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="field !w-auto"
        >
          <option value="">All types</option>
          <option value="income">Income</option>
          <option value="expense">Expense</option>
        </select>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="field !w-auto"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search descriptions"
            className="field !pl-9"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg bg-rust/10 px-3 py-2 text-sm text-rust">{error}</div>
      )}

      <div className="mt-5">
        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="skeleton h-16 w-full" />
            <div className="skeleton h-16 w-full" />
            <div className="skeleton h-16 w-full" />
          </div>
        ) : (
          <TransactionList
            transactions={transactions}
            onAdd={openNew}
            onEdit={(t) => {
              setEditing(t);
              setShowForm(true);
            }}
            onDelete={(id) => setDeleteTarget(id)}
          />
        )}
      </div>

      {showForm && (
        <TransactionForm
          categories={categories}
          initialData={editing}
          onSubmit={editing ? handleUpdate : handleCreate}
          onClose={() => setShowForm(false)}
        />
      )}
    </Layout>
  );
};

export default Transactions;
