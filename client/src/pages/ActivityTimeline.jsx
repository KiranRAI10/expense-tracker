import { useEffect, useState } from "react";
import { Search, ChevronLeft, ChevronRight, Plus, Pencil, Trash2 } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";

const PAGE_SIZE = 15;

const ACTION_STYLES = {
  CREATE: { icon: Plus, label: "Created", cls: "bg-ledger/10 text-ledger" },
  UPDATE: { icon: Pencil, label: "Updated", cls: "bg-amber/10 text-amber" },
  DELETE: { icon: Trash2, label: "Deleted", cls: "bg-rust/10 text-rust" },
};

const formatValue = (v) => (v === null || v === undefined || v === "" ? "—" : String(v));

const ChangeSummary = ({ changes }) => {
  const rows = Object.entries(changes || {}).filter(
    ([, v]) => v && typeof v === "object" && "from" in v && "to" in v
  );
  if (rows.length === 0) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-xs text-slate">
      {rows.map(([field, { from, to }]) => (
        <li key={field}>
          <span className="font-medium text-ink">{field}</span>: {formatValue(from)} →{" "}
          {formatValue(to)}
        </li>
      ))}
    </ul>
  );
};

const ActivityTimeline = () => {
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Wait for the user to stop typing before searching, and go back to page 1.
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const { data } = await api.get("/audit", {
          params: { search: debouncedSearch || undefined, page, limit: PAGE_SIZE },
          signal: controller.signal,
        });
        setLogs(data.logs);
        setTotalPages(Math.max(data.totalPages, 1));
        setTotal(data.total);
      } catch (err) {
        if (err.code !== "ERR_CANCELED") {
          setError(err.response?.data?.message || "Unable to load activity history.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [debouncedSearch, page]);

  return (
    <Layout>
      <h1 className="font-display text-2xl font-semibold text-ink">Activity</h1>
      <p className="mt-1 text-sm text-slate">
        A permanent record of changes to your transactions, budgets, goals and categories.
      </p>

      <div className="relative mt-6 max-w-md">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search activity…"
          className="w-full rounded-md border border-ink/10 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-ledger"
        />
      </div>

      {error && (
        <div className="mt-4 rounded-md bg-rust/10 px-3 py-2 text-sm text-rust">{error}</div>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <div className="flex h-40 items-center justify-center text-sm text-slate">Loading…</div>
        ) : logs.length === 0 && !error ? (
          <div className="rounded-lg border border-ink/10 bg-white px-4 py-10 text-center text-sm text-slate">
            No activity found.
          </div>
        ) : (
          logs.map((log) => {
            const style = ACTION_STYLES[log.action] || ACTION_STYLES.UPDATE;
            const Icon = style.icon;
            return (
              <div
                key={log._id}
                className="flex items-start gap-3 rounded-lg border border-ink/10 bg-white p-4"
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${style.cls}`}
                >
                  <Icon size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{log.description}</p>
                  <p className="mt-0.5 text-xs text-slate">
                    {style.label} · {log.entityType} · {new Date(log.createdAt).toLocaleString()}
                  </p>
                  <ChangeSummary changes={log.changes} />
                </div>
              </div>
            );
          })
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between text-sm text-slate">
          <span>
            Page {page} of {totalPages} · {total} entries
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              className="flex items-center gap-1 rounded-md border border-ink/10 bg-white px-3 py-1.5 text-ink disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="flex items-center gap-1 rounded-md border border-ink/10 bg-white px-3 py-1.5 text-ink disabled:opacity-40"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </Layout>
  );
};

export default ActivityTimeline;
