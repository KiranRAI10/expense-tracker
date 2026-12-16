import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Plus, Users, LogIn, ChevronRight } from "lucide-react";
import Layout from "../components/Layout";
import RoleBadge from "../components/household/RoleBadge";
import { householdApi } from "../services/householdApi";

const Households = () => {
  const [households, setHouseholds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setHouseholds(await householdApi.list());
    } catch (err) {
      setError(err.response?.data?.message || "Could not load households.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Give your household a name.");
      return;
    }
    setBusy(true);
    try {
      await householdApi.create(name.trim());
      setName("");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Could not create household.");
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    setError("");
    if (!code.trim()) {
      setError("Enter the invite code you were given.");
      return;
    }
    setBusy(true);
    try {
      await householdApi.join(code.trim());
      setCode("");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Could not join household.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Layout>
      <div className="mb-2">
        <h1 className="font-display text-2xl font-semibold text-ink">Households</h1>
        <p className="mt-1 text-sm text-slate">
          Shared budgets and expenses with the people you live with. Everyone sees the same totals,
          in real time.
        </p>
      </div>

      {error && <p className="mt-3 text-sm text-rust">{error}</p>}

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <form onSubmit={handleCreate} className="rounded-lg border border-ink/10 bg-white p-5">
          <h2 className="font-display text-base font-semibold text-ink">Create a household</h2>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
                Name
              </label>
              <input
                type="text"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 text-sm outline-none focus:border-ledger"
                placeholder="e.g. Flat 4B"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light disabled:opacity-50"
            >
              <Plus size={16} /> Create
            </button>
          </div>
        </form>

        <form onSubmit={handleJoin} className="rounded-lg border border-ink/10 bg-white p-5">
          <h2 className="font-display text-base font-semibold text-ink">Join with an invite code</h2>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate">
                Invite code
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full rounded-md border border-ink/10 bg-white px-3 py-2 font-mono text-sm tracking-widest outline-none focus:border-ledger"
                placeholder="A1B2C3D4"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex items-center gap-1.5 rounded-md bg-ink px-4 py-2 text-sm font-medium text-white transition hover:bg-ink-light disabled:opacity-50"
            >
              <LogIn size={16} /> Join
            </button>
          </div>
        </form>
      </div>

      {loading ? (
        <div className="mt-6 text-sm text-slate">Loading…</div>
      ) : households.length === 0 ? (
        <div className="mt-6 flex h-32 items-center justify-center rounded-lg border border-dashed border-ink/15 text-sm text-slate">
          You are not in a household yet. Create one or join with an invite code.
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {households.map((h) => (
            <Link
              key={h._id}
              to={`/households/${h._id}`}
              className="flex items-center justify-between rounded-lg border border-ink/10 bg-white p-4 transition hover:border-ledger/40"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-ledger/10 text-ledger">
                  <Users size={17} strokeWidth={1.75} />
                </div>
                <div>
                  <p className="text-sm font-medium text-ink">{h.name}</p>
                  <p className="font-mono text-xs text-slate">
                    {h.memberCount} {h.memberCount === 1 ? "member" : "members"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <RoleBadge role={h.myRole} />
                <ChevronRight size={16} className="text-slate" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </Layout>
  );
};

export default Households;
