import { useEffect, useState, useCallback, useRef } from "react";
import { Plus, Trash2, Edit, Target } from "lucide-react";
import api from "../services/api";
import Layout from "../components/Layout";
import GoalForm from "../components/GoalForm";
import ContributionForm from "../components/ContributionForm";
import { Alert, Confirm } from "../components/Alert";
import { useSocket } from "../context/SocketContext";
import { formatCurrency, monthLabel } from "../utils/format";

const STATUS_LABEL = { active: "Active", paused: "Paused", completed: "Completed", archived: "Archived" };

const statusPill = (s) =>
  s === "completed"
    ? "bg-ledger/10 text-ledger"
    : s === "paused"
    ? "bg-amber/10 text-amber"
    : s === "archived"
    ? "bg-ink/5 text-slate"
    : "bg-ink/5 text-ink";

const Savings = () => {
  const socket = useSocket();
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedGoal, setSelectedGoal] = useState(null);
  const [contributions, setContributions] = useState([]);
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [showContributionForm, setShowContributionForm] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertMessage, setAlertMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState("");
  const confirmResolve = useRef(null);
  const selectedGoalId = useRef(null);

  useEffect(() => {
    selectedGoalId.current = selectedGoal?._id ?? null;
  }, [selectedGoal?._id]);

  useEffect(() => {
    if (!socket) return;

    socket.on("goal:created", (goal) => {
      setGoals((prev) =>
        prev.some((g) => g._id === goal._id) ? prev : [...prev, goal]
      );
    });

    socket.on("goal:updated", (goal) => {
      setGoals((prev) =>
        prev.map((g) => (g._id === goal._id ? { ...g, ...goal } : g))
      );
      setSelectedGoal((prev) =>
        prev?._id === goal._id ? { ...prev, ...goal } : prev
      );
    });

    socket.on("goal:deleted", ({ _id }) => {
      setGoals((prev) => prev.filter((g) => g._id !== _id));
      setSelectedGoal((prev) => (prev?._id === _id ? null : prev));
      if (selectedGoalId.current === _id) {
        selectedGoalId.current = null;
        setContributions([]);
      }
    });

    socket.on("contribution:created", ({ goalId, contribution, progress }) => {
      if (selectedGoalId.current === goalId) {
        setContributions((prev) => [
          contribution,
          ...prev.filter((c) => c._id !== contribution._id),
        ]);
        setSelectedGoal((prev) => (prev ? { ...prev, progress } : prev));
      }
      setGoals((prev) =>
        prev.map((g) => (g._id === goalId ? { ...g, progress } : g))
      );
    });

    socket.on("contribution:deleted", ({ contributionId, goalId, progress }) => {
      if (selectedGoalId.current === goalId) {
        setContributions((prev) => prev.filter((c) => c._id !== contributionId));
        setSelectedGoal((prev) => (prev ? { ...prev, progress } : prev));
      }
      setGoals((prev) =>
        prev.map((g) => (g._id === goalId ? { ...g, progress } : g))
      );
    });

    return () => {
      socket.off("goal:created");
      socket.off("goal:updated");
      socket.off("goal:deleted");
      socket.off("contribution:created");
      socket.off("contribution:deleted");
    };
  }, [socket]);

  const loadGoals = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/goals");
      setGoals(data);
    } catch (err) {
      console.error(err);
      setAlertMessage("Failed to load goals.");
      setAlertOpen(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  const openGoal = async (goal) => {
    selectedGoalId.current = goal._id;
    setSelectedGoal(goal);
    setContributions([]);
    try {
      const { data } = await api.get(`/goals/${goal._id}/contributions`);
      if (selectedGoalId.current === goal._id) setContributions(data);
    } catch (err) {
      console.error(err);
      setAlertMessage("Failed to load contributions.");
      setAlertOpen(true);
    }
  };

  const handleCreateGoal = async (payload) => {
    await api.post("/goals", payload);
    setShowGoalForm(false);
    await loadGoals();
  };

  const handleUpdateGoal = async (payload) => {
    await api.put(`/goals/${editingGoal._id}`, payload);
    setShowGoalForm(false);
    setEditingGoal(null);
    await loadGoals();
  };

  const handleArchiveGoal = (id) => {
    setConfirmMessage("Archive this goal? You can still see it, but it stops counting as active.");
    confirmResolve.current = async (confirmed) => {
      setConfirmOpen(false);
      if (!confirmed) return;
      try {
        await api.put(`/goals/${id}`, { status: "archived" });
        await loadGoals();
        if (selectedGoalId.current === id) {
          selectedGoalId.current = null;
          setSelectedGoal(null);
          setContributions([]);
        }
      } catch {
        setAlertMessage("Could not archive goal.");
        setAlertOpen(true);
      }
    };
    setConfirmOpen(true);
  };

  const handleAddContribution = async (payload) => {
    if (!selectedGoal) return;
    const goalId = selectedGoal._id;
    const { data } = await api.post(
      `/goals/${goalId}/contributions`,
      payload
    );
    if (selectedGoalId.current === goalId) {
      setContributions((prev) => [
        data.contribution,
        ...prev.filter((c) => c._id !== data.contribution._id),
      ]);
      setSelectedGoal((prev) =>
        prev ? { ...prev, ...data.goal, progress: data.progress } : prev
      );
    }
    setGoals((prev) =>
      prev.map((g) =>
        g._id === goalId
          ? { ...g, ...data.goal, progress: data.progress }
          : g
      )
    );
    setShowContributionForm(false);
  };

  const handleDeleteContribution = (id) => {
    const goalId = selectedGoal?._id;
    if (!goalId) return;
    setConfirmMessage("Remove this contribution?");
    confirmResolve.current = async (confirmed) => {
      setConfirmOpen(false);
      if (!confirmed) return;
      try {
        const { data } = await api.delete(
          `/goals/${goalId}/contributions/${id}`
        );
        if (selectedGoalId.current === goalId) {
          setContributions((prev) => prev.filter((c) => c._id !== id));
          setSelectedGoal((prev) =>
            prev ? { ...prev, ...data.goal, progress: data.progress } : prev
          );
        }
        setGoals((prev) =>
          prev.map((g) =>
            g._id === goalId
              ? { ...g, ...data.goal, progress: data.progress }
              : g
          )
        );
      } catch {
        setAlertMessage("Could not delete contribution.");
        setAlertOpen(true);
      }
    };
    setConfirmOpen(true);
  };

  const handleConfirm = (confirmed) => {
    if (confirmResolve.current) confirmResolve.current(confirmed);
    confirmResolve.current = null;
  };

  if (loading) {
    return (
      <Layout>
        <div className="space-y-4" aria-busy="true">
          <div className="skeleton h-9 w-48" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="skeleton h-52" />
            <div className="skeleton h-52" />
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <Alert isOpen={alertOpen} message={alertMessage} onClose={() => setAlertOpen(false)} />
      <Confirm
        isOpen={confirmOpen}
        message={confirmMessage}
        onConfirm={() => handleConfirm(true)}
        onCancel={() => handleConfirm(false)}
      />

      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Savings goals</h1>
          <p className="page-sub">Set a target, then see what to put aside each month to reach it.</p>
        </div>
        <button
          onClick={() => {
            setEditingGoal(null);
            setShowGoalForm(true);
          }}
          className="btn-primary shrink-0"
        >
          <Plus size={16} /> Add goal
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {goals.length === 0 ? (
          <div className="card col-span-full flex flex-col items-center gap-2 px-6 py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-ledger/10 text-ledger">
              <Target size={20} />
            </div>
            <p className="text-sm font-medium text-ink">No savings goals yet</p>
            <p className="text-sm text-slate">A holiday, a deposit, a rainy-day fund. Start with one.</p>
            <button
              onClick={() => {
                setEditingGoal(null);
                setShowGoalForm(true);
              }}
              className="btn-primary mt-2"
            >
              Add your first goal
            </button>
          </div>
        ) : (
          goals.map((g) => {
            const p = g.progress || { saved: 0, remaining: g.targetAmount, percentage: 0, daysRemaining: 0, weeklyNeeded: 0, monthlyNeeded: 0, reached: false };
            return (
              <button
                key={g._id}
                type="button"
                className={`card p-5 text-left transition hover:border-ledger/40 hover:shadow-sm ${
                  selectedGoal?._id === g._id ? "border-ledger ring-1 ring-ledger/30" : ""
                }`}
                onClick={() => openGoal(g)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-lg font-medium text-ink">{g.name}</h3>
                    {g.description && <p className="mt-0.5 truncate text-xs text-slate">{g.description}</p>}
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${statusPill(g.status)}`}>
                    {STATUS_LABEL[g.status]}
                  </span>
                </div>

                <p className="mt-4 font-mono text-2xl font-semibold text-ink">
                  {formatCurrency(p.saved, g.currency)}
                  <span className="ml-1.5 text-sm font-normal text-slate">
                    of {formatCurrency(g.targetAmount, g.currency)}
                  </span>
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-ink/10">
                  <div
                    className="h-full rounded-full bg-ledger transition-all duration-500"
                    style={{ width: `${Math.min(100, p.percentage)}%` }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-xs text-slate">
                  <span>{p.percentage}% saved</span>
                  <span>{g.targetDate ? `by ${monthLabel(g.targetDate.slice(0, 7))}` : "No target date"}</span>
                </div>

                {!p.reached && g.status === "active" && (
                  <p className="mt-4 border-t border-ink/10 pt-3 text-xs text-slate">
                    Put aside{" "}
                    <span className="font-mono font-medium text-ink">{formatCurrency(p.monthlyNeeded, g.currency)}</span> a
                    month · {p.daysRemaining} days left
                  </p>
                )}
              </button>
            );
          })
        )}
      </div>

      {selectedGoal && (
        <div className="card mt-8 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="section-title">{selectedGoal.name}</h2>
              <p className="text-sm text-slate">
                {selectedGoal.currency} · {STATUS_LABEL[selectedGoal.status]}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setEditingGoal(selectedGoal);
                  setShowGoalForm(true);
                }}
                className="rounded-md p-2 text-slate hover:bg-ink/5 hover:text-ink"
                aria-label="Edit goal"
              >
                <Edit size={16} />
              </button>
              <button
                onClick={() => handleArchiveGoal(selectedGoal._id)}
                className="rounded-md p-2 text-slate hover:bg-rust/10 hover:text-rust"
                aria-label="Archive goal"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
            <div className="card p-4">
              <p className="text-xs text-slate">Saved</p>
              <p className="font-mono text-lg font-semibold text-ink">
                {formatCurrency(selectedGoal.progress?.saved || 0, selectedGoal.currency)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate">Remaining</p>
              <p className="font-mono text-lg font-semibold text-ink">
                {formatCurrency(selectedGoal.progress?.remaining ?? selectedGoal.targetAmount, selectedGoal.currency)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate">Complete</p>
              <p className="font-mono text-lg font-semibold text-ledger">
                {selectedGoal.progress?.percentage || 0}%
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate">Days left</p>
              <p className="font-mono text-lg font-semibold text-ink">
                {selectedGoal.progress?.daysRemaining || 0}
              </p>
            </div>
          </div>

          {!selectedGoal.progress?.reached && selectedGoal.status === "active" && (
            <div className="card p-4 mb-6">
              <p className="mb-2 text-sm font-medium text-ink">Suggested contribution</p>
              <div className="flex gap-3">
                <span className="font-mono text-sm text-ink">
                  {formatCurrency(selectedGoal.progress?.monthlyNeeded || 0, selectedGoal.currency)} / month
                </span>
                <span className="font-mono text-sm text-slate">
                  or {formatCurrency(selectedGoal.progress?.weeklyNeeded || 0, selectedGoal.currency)} / week
                </span>
              </div>
              <p className="mt-1 text-xs text-slate">
                Based on your target date and remaining amount.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between mb-3">
            <h3 className="section-title">Contributions</h3>
            <button
              onClick={() => setShowContributionForm(true)}
              className="btn-primary !px-3 !py-1.5 !text-xs"
            >
              <Plus size={14} /> Add contribution
            </button>
          </div>

          {contributions.length === 0 ? (
            <p className="text-sm text-slate">Nothing saved toward this goal yet. Record your first contribution.</p>
          ) : (
            <div className="divide-y divide-ink/8 card">
              {contributions.map((c) => (
                <div key={c._id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div className="flex items-center gap-3">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        c.type === "withdrawal" || c.type === "correction" ? "bg-rust" : "bg-ledger"
                      }`}
                    />
                    <div>
                      <p className="font-medium text-ink">
                        {c.type.charAt(0).toUpperCase() + c.type.slice(1)}
                      </p>
                      <p className="text-xs text-slate">
                        {new Date(c.date).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <span
                      className={`font-mono font-semibold ${
                        c.type === "withdrawal" || c.type === "correction" ? "text-rust" : "text-ledger"
                      }`}
                    >
                      {(c.type === "withdrawal" || c.type === "correction" ? "−" : "+")}
                      {formatCurrency(c.amount, selectedGoal.currency)}
                    </span>
                    {c.description && (
                      <span className="text-xs text-slate truncate max-w-xs">{c.description}</span>
                    )}
                    <button
                      onClick={() => handleDeleteContribution(c._id)}
                      className="rounded-md p-2 text-slate/60 hover:bg-rust/10 hover:text-rust"
                      aria-label="Delete contribution"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showGoalForm && (
        <GoalForm
          initialData={editingGoal}
          onSubmit={editingGoal ? handleUpdateGoal : handleCreateGoal}
          onClose={() => {
            setShowGoalForm(false);
            setEditingGoal(null);
          }}
        />
      )}
      {showContributionForm && selectedGoal && (
        <ContributionForm
          goal={selectedGoal}
          onSubmit={handleAddContribution}
          onClose={() => setShowContributionForm(false)}
        />
      )}
    </Layout>
  );
};

export default Savings;
