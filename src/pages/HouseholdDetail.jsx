import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Pencil, Trash2, Check, X, ChevronLeft, ChevronRight, AlertTriangle } from "lucide-react";
import Layout from "../components/Layout";
import MonthSwitcher from "../components/MonthSwitcher";
import SummaryCards from "../components/SummaryCards";
import FormattedAmount from "../components/FormattedAmount";
import { Confirm } from "../components/Alert";
import RoleBadge from "../components/household/RoleBadge";
import MembersPanel from "../components/household/MembersPanel";
import HouseholdExpenseForm from "../components/household/HouseholdExpenseForm";
import { householdApi, isConflict } from "../services/householdApi";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import { currentMonthStr } from "../utils/format";

const STATUS_STYLE = {
  OK: { label: "On track", badge: "bg-ledger/10 text-ledger", bar: "#3F7259" },
  WARNING: { label: "Caution", badge: "bg-amber/10 text-amber", bar: "#C98A2C" },
  CRITICAL: { label: "Critical", badge: "bg-amber/10 text-amber", bar: "#C98A2C" },
  OVER: { label: "Over budget", badge: "bg-rust/10 text-rust", bar: "#C1533E" },
};

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const HouseholdDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const socket = useSocket();

  const [month, setMonth] = useState(currentMonthStr());
  const [page, setPage] = useState(1);
  const [household, setHousehold] = useState(null);
  const [summary, setSummary] = useState(null);
  const [expenses, setExpenses] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(""); // shown when someone else's change beat ours
  const [busy, setBusy] = useState(false);

  const [formState, setFormState] = useState({ open: false, entry: null });
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: 'expense'|'budget'|'household', item }
  const [deleting, setDeleting] = useState(false);

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  const [budgetCategory, setBudgetCategory] = useState("");
  const [budgetLimit, setBudgetLimit] = useState("");

  const requestSeq = useRef(0);

  const can = (p) => household?.permissions.includes(p);

  const fetchAll = useCallback(
    async ({ silent = false } = {}) => {
      const seq = ++requestSeq.current;
      if (!silent) setLoading(true);
      try {
        const [h, s, e] = await Promise.all([
          householdApi.get(id),
          householdApi.summary(id, month),
          householdApi.expenses(id, { month, page }),
        ]);
        if (seq !== requestSeq.current) return; // a newer request superseded this one
        setHousehold(h);
        setSummary(s);
        setExpenses(e);
        setError("");
      } catch (err) {
        if (seq !== requestSeq.current) return;
        if (err.response?.status === 404) {
          navigate("/households", { replace: true });
          return;
        }
        setError(err.response?.data?.message || "Could not load this household.");
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [id, month, page, navigate]
  );

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    householdApi.categories(id).then(setCategories).catch(() => {});
  }, [id]);

  // Live updates: another member changed something -> quietly refresh.
  useEffect(() => {
    if (!socket) return undefined;
    let timer;
    const onUpdate = (evt) => {
      if (evt.householdId !== id) return;
      clearTimeout(timer);
      timer = setTimeout(() => fetchAll({ silent: true }), 250);
    };
    socket.on("household:update", onUpdate);
    return () => {
      socket.off("household:update", onUpdate);
      clearTimeout(timer);
    };
  }, [socket, id, fetchAll]);

  // Common handling for failed writes. A 409 means someone else got there first.
  const handleWriteError = (err, fallback) => {
    if (isConflict(err)) {
      setNotice(err.response.data.message);
      fetchAll({ silent: true });
    } else {
      setError(err.response?.data?.message || fallback);
    }
  };

  const changeMonth = (m) => {
    setMonth(m);
    setPage(1);
  };

  /* ---------- entries ---------- */
  const saveEntry = async (payload) => {
    try {
      if (formState.entry) {
        await householdApi.updateExpense(id, formState.entry._id, payload);
      } else {
        await householdApi.createExpense(id, payload);
      }
      setNotice("");
      await fetchAll({ silent: true });
    } catch (err) {
      if (isConflict(err)) fetchAll({ silent: true });
      throw err; // the form shows the message and loads the latest values
    }
  };

  /* ---------- budgets ---------- */
  const saveBudget = async (e) => {
    e.preventDefault();
    setError("");
    if (!budgetCategory || !budgetLimit || Number(budgetLimit) <= 0) {
      setError("Choose a category and a limit greater than 0.");
      return;
    }
    const existing = summary.budgets.find((b) => b.category._id === budgetCategory);
    try {
      await householdApi.saveBudget(id, {
        category: budgetCategory,
        month,
        monthlyLimit: Number(budgetLimit),
        ...(existing ? { version: existing.version } : {}),
      });
      setBudgetCategory("");
      setBudgetLimit("");
      setNotice("");
      await fetchAll({ silent: true });
    } catch (err) {
      handleWriteError(err, "Could not save budget.");
    }
  };

  /* ---------- delete (entry / budget / household) ---------- */
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { kind, item } = deleteTarget;
      if (kind === "expense") await householdApi.deleteExpense(id, item._id, item.version);
      if (kind === "budget") await householdApi.deleteBudget(id, item._id, item.version);
      if (kind === "household") {
        await householdApi.remove(id);
        navigate("/households", { replace: true });
        return;
      }
      setNotice("");
      await fetchAll({ silent: true });
    } catch (err) {
      handleWriteError(err, "Could not delete.");
    } finally {
      setDeleteTarget(null);
      setDeleting(false);
    }
  };

  /* ---------- settings & members ---------- */
  const saveName = async () => {
    const name = nameDraft.trim();
    if (!name || name === household.name) {
      setRenaming(false);
      return;
    }
    try {
      await householdApi.rename(id, name, household.version);
      setRenaming(false);
      await fetchAll({ silent: true });
    } catch (err) {
      setRenaming(false);
      handleWriteError(err, "Could not rename household.");
    }
  };

  const memberAction = (fn, fallback) => async (...args) => {
    setBusy(true);
    setError("");
    try {
      await fn(...args);
      setNotice("");
      await fetchAll({ silent: true });
    } catch (err) {
      handleWriteError(err, fallback);
    } finally {
      setBusy(false);
    }
  };

  const setRole = memberAction((uid, role) => householdApi.setRole(id, uid, role), "Could not change role.");
  const regenerate = memberAction(() => householdApi.regenerateInvite(id), "Could not create a new code.");
  const transfer = memberAction((uid) => householdApi.transferOwnership(id, uid), "Could not transfer ownership.");
  const removeMember = async (uid) => {
    setBusy(true);
    try {
      await householdApi.removeMember(id, uid);
      if (uid === user._id) {
        navigate("/households", { replace: true });
        return;
      }
      await fetchAll({ silent: true });
    } catch (err) {
      handleWriteError(err, "Could not remove member.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !household) {
    return (
      <Layout>
        <div className="mt-6 text-sm text-slate">Loading…</div>
      </Layout>
    );
  }
  if (!household || !summary || !expenses) {
    return (
      <Layout>
        <div className="mt-6 text-sm text-rust">{error || "Error loading household."}</div>
      </Layout>
    );
  }

  const deleteCopy = {
    expense: { title: "Delete entry", message: "Delete this shared entry? Everyone in the household will stop seeing it." },
    budget: { title: "Delete budget", message: "Delete this shared category budget?" },
    household: {
      title: "Delete household",
      message: "This permanently deletes the household with all of its shared entries and budgets for every member.",
    },
  };

  const expenseCategories = categories.filter((c) => c.type === "expense");

  return (
    <Layout>
      <Confirm
        isOpen={Boolean(deleteTarget)}
        title={deleteTarget ? deleteCopy[deleteTarget.kind].title : ""}
        message={deleteTarget ? deleteCopy[deleteTarget.kind].message : ""}
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {formState.open && (
        <HouseholdExpenseForm
          categories={categories}
          initialData={formState.entry}
          onSubmit={saveEntry}
          onClose={() => setFormState({ open: false, entry: null })}
        />
      )}

      <Link to="/households" className="mb-3 inline-flex items-center gap-1 text-xs text-slate transition hover:text-ink">
        <ArrowLeft size={13} /> All households
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            {renaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  autoFocus
                  maxLength={60}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveName();
                    if (e.key === "Escape") setRenaming(false);
                  }}
                  className="rounded-md border border-ink/10 bg-white px-3 py-1.5 font-display text-xl font-semibold text-ink outline-none focus:border-ledger"
                />
                <button onClick={saveName} className="rounded p-1.5 text-ledger hover:bg-ledger/10" aria-label="Save name">
                  <Check size={16} />
                </button>
                <button onClick={() => setRenaming(false)} className="rounded p-1.5 text-slate hover:bg-ink/5" aria-label="Cancel">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <>
                <h1 className="font-display text-2xl font-semibold text-ink">{household.name}</h1>
                <RoleBadge role={household.myRole} />
                {can("household:update") && (
                  <button
                    onClick={() => {
                      setNameDraft(household.name);
                      setRenaming(true);
                    }}
                    className="rounded p-1.5 text-slate transition hover:bg-ink/5 hover:text-ink"
                    aria-label="Rename household"
                  >
                    <Pencil size={14} />
                  </button>
                )}
              </>
            )}
          </div>
          <p className="mt-1 text-sm text-slate">
            Shared totals for {household.members.length} {household.members.length === 1 ? "member" : "members"}, updated live.
          </p>
        </div>
        <MonthSwitcher month={month} onChange={changeMonth} />
      </div>

      {notice && (
        <div className="mt-4 flex items-start gap-2 rounded-md bg-amber/10 px-3 py-2 text-sm text-amber">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice("")} aria-label="Dismiss" className="rounded p-0.5 hover:bg-amber/10">
            <X size={14} />
          </button>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-rust">{error}</p>}

      <div className="mt-4">
        <SummaryCards summary={summary.totals} />
      </div>

      {/* Who paid what */}
      <div className="mt-4 rounded-lg border border-ink/10 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-ink">Who spent what</h2>
        {summary.totals.expense === 0 ? (
          <p className="mt-2 text-sm text-slate">No shared spending this month yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {summary.members.map((m) => (
              <li key={m.user._id}>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink">{m.user.name}</span>
                  <span className="font-mono text-xs text-slate">
                    <FormattedAmount amount={m.spent} /> · {m.share}%
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-paper-dim">
                  <div className="h-full rounded-full bg-ledger transition-all" style={{ width: `${m.share}%` }} />
                </div>
              </li>
            ))}
            {summary.formerMembersSpent > 0 && (
              <li className="text-xs text-slate">
                Former members: <FormattedAmount amount={summary.formerMembersSpent} className="font-mono" />
              </li>
            )}
          </ul>
        )}
      </div>

      {/* Budgets */}
      <div className="mt-6">
        <h2 className="font-display text-base font-semibold text-ink">Shared budgets</h2>

        {can("budget:manage") && (
          <form onSubmit={saveBudget} className="mt-3 rounded-lg border border-ink/10 bg-white p-5">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">Category</label>
                <select
                  value={budgetCategory}
                  onChange={(e) => setBudgetCategory(e.target.value)}
                  className="rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger"
                >
                  <option value="">Select category</option>
                  {expenseCategories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">Monthly limit</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={budgetLimit}
                  onChange={(e) => setBudgetLimit(e.target.value)}
                  className="w-32 rounded-md border border-ink/10 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-ledger"
                  placeholder="0.00"
                />
              </div>
              <button
                type="submit"
                className="flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light"
              >
                <Plus size={16} /> Save budget
              </button>
            </div>
          </form>
        )}

        {summary.budgets.length === 0 ? (
          <div className="mt-3 flex h-24 items-center justify-center rounded-lg border border-dashed border-ink/15 text-sm text-slate">
            No shared budgets set for this month.
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {summary.budgets.map((b) => {
              const cfg = STATUS_STYLE[b.status] || STATUS_STYLE.OK;
              return (
                <div key={b._id} className="rounded-lg border border-ink/10 bg-white p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: b.category.color }} />
                      <span className="text-sm font-medium text-ink">{b.category.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${cfg.badge}`}>
                        {cfg.label}
                      </span>
                      {can("budget:manage") && (
                        <button
                          onClick={() => setDeleteTarget({ kind: "budget", item: b })}
                          className="rounded p-1.5 text-slate hover:bg-rust/10 hover:text-rust"
                          aria-label="Delete budget"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mb-1 flex items-center gap-3 font-mono text-xs text-slate">
                    <span>
                      <FormattedAmount amount={b.spent} /> / <FormattedAmount amount={b.monthlyLimit} />
                    </span>
                    <span>{b.pct}% used</span>
                    <span>
                      <FormattedAmount amount={b.remaining} /> left
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-paper-dim">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, b.pct)}%`, backgroundColor: cfg.bar }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Entries */}
      <div className="mt-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-ink">
            Shared entries <span className="font-mono text-sm text-slate">({expenses.total})</span>
          </h2>
          {can("expense:create") && (
            <button
              onClick={() => setFormState({ open: true, entry: null })}
              className="flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light"
            >
              <Plus size={16} /> Add entry
            </button>
          )}
        </div>

        {expenses.expenses.length === 0 ? (
          <div className="mt-3 flex h-24 items-center justify-center rounded-lg border border-dashed border-ink/15 text-sm text-slate">
            Nothing recorded for this month yet.
          </div>
        ) : (
          <div className="mt-3 divide-y divide-ink/5 rounded-lg border border-ink/10 bg-white">
            {expenses.expenses.map((e) => (
              <div key={e._id} className="flex items-center gap-3 px-4 py-3">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: e.category?.color }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {e.description || e.category?.name}
                  </p>
                  <p className="truncate text-xs text-slate">
                    {e.category?.name} · {e.addedBy?.name || "Former member"} ·{" "}
                    <span className="font-mono">{formatDate(e.date)}</span>
                  </p>
                </div>
                <FormattedAmount
                  amount={e.amount}
                  className={`font-mono text-sm font-semibold ${e.type === "income" ? "text-ledger" : "text-ink"}`}
                />
                <div className="flex w-16 justify-end">
                  {e.canEdit && (
                    <button
                      onClick={() => setFormState({ open: true, entry: e })}
                      className="rounded p-1.5 text-slate hover:bg-ink/5 hover:text-ink"
                      aria-label="Edit entry"
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                  {e.canDelete && (
                    <button
                      onClick={() => setDeleteTarget({ kind: "expense", item: e })}
                      className="rounded p-1.5 text-slate hover:bg-rust/10 hover:text-rust"
                      aria-label="Delete entry"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {expenses.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 font-mono text-xs text-slate">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="rounded p-1.5 hover:bg-paper-dim disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              {page} / {expenses.totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(expenses.totalPages, p + 1))}
              disabled={page >= expenses.totalPages}
              className="rounded p-1.5 hover:bg-paper-dim disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>

      {/* Members */}
      <div className="mt-6">
        <MembersPanel
          household={household}
          currentUserId={user._id}
          busy={busy}
          onSetRole={setRole}
          onRemove={removeMember}
          onTransfer={transfer}
          onRegenerate={regenerate}
        />
      </div>

      {can("household:delete") && (
        <div className="mt-6 flex items-center justify-between rounded-lg border border-rust/20 bg-white p-4">
          <div>
            <p className="text-sm font-medium text-ink">Delete household</p>
            <p className="text-xs text-slate">Removes all shared entries and budgets for every member.</p>
          </div>
          <button
            onClick={() => setDeleteTarget({ kind: "household" })}
            className="rounded-md border border-rust/30 px-3 py-1.5 text-sm font-medium text-rust transition hover:bg-rust/10"
          >
            Delete
          </button>
        </div>
      )}
    </Layout>
  );
};

export default HouseholdDetail;
