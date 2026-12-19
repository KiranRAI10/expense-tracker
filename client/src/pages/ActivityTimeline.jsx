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

  // Group entries by calendar day so a long history is easy to scan
  const groups = [];
  for (const log of logs) {
    const key = new Date(log.createdAt).toDateString();
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, date: new Date(log.createdAt), items: [] };
      groups.push(g);
    }
    g.items.push(log);
  }
  const dayHeading = (d) => {
    const today = new Date();
    const yesterday = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  };

  return (
    <Layout>
      <h1 className="page-title">Activity</h1>
      <p className="page-sub">
        A permanent record of changes to your transactions, budgets, goals and categories, and to households you belong to. Entries can't be edited or removed.
      </p>

      <div className="relative mt-6 max-w-md">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search activity"
          aria-label="Search activity"
          className="field !pl-9"
        />
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg bg-rust/10 px-3 py-2 text-sm text-rust">
          {error}
        </div>
      )}

      <div className="mt-6">
        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="skeleton h-14" />
            <div className="skeleton h-14" />
            <div className="skeleton h-14" />
          </div>
        ) : logs.length === 0 && !error ? (
          <div className="card px-6 py-12 text-center">
            <p className="text-sm font-medium text-ink">
              {debouncedSearch ? "No matching activity" : "No activity yet"}
            </p>
            <p className="mt-1 text-sm text-slate">
              {debouncedSearch
                ? "Try a different word."
                : "Changes you make from now on will be recorded here."}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.key}>
                <h2 className="mb-1.5 px-1 text-sm font-medium text-ink">{dayHeading(g.date)}</h2>
                <ul className="card divide-y divide-ink/5 overflow-hidden">
                  {g.items.map((log) => {
                    const style = ACTION_STYLES[log.action] || ACTION_STYLES.UPDATE;
                    const Icon = style.icon;
                    return (
                      <li key={log._id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                        <div
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${style.cls}`}
                          title={style.label}
                        >
                          <Icon size={14} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-ink">{log.description}</p>
                          <p className="mt-0.5 text-xs text-slate">
                            {style.label} {log.entityType.toLowerCase()} ·{" "}
                            {log.household && `${log.household} · by ${log.actor} · `}
                            {new Date(log.createdAt).toLocaleTimeString(undefined, {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </p>
                          <ChangeSummary changes={log.changes} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between gap-3 text-sm text-slate">
          <span>
            Page {page} of {totalPages} · {total} entries
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              className="btn-secondary !px-3 !py-1.5"
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary !px-3 !py-1.5"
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
