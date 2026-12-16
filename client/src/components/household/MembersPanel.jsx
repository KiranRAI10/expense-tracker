import { useState } from "react";
import { Copy, Check, Crown, RefreshCw, UserMinus, LogOut } from "lucide-react";
import RoleBadge from "./RoleBadge";
import { Confirm } from "../Alert";

// UI hint only – the server enforces the same rules.
const assignableRoles = (myRole, targetRole) => {
  if (targetRole === "owner") return [];
  if (myRole === "owner") return ["admin", "member", "viewer"];
  if (myRole === "admin" && (targetRole === "member" || targetRole === "viewer")) {
    return ["member", "viewer"];
  }
  return [];
};
const canRemove = (myRole, targetRole) =>
  targetRole !== "owner" &&
  (myRole === "owner" || (myRole === "admin" && (targetRole === "member" || targetRole === "viewer")));

const MembersPanel = ({ household, currentUserId, onSetRole, onRemove, onTransfer, onRegenerate, busy }) => {
  const [confirm, setConfirm] = useState(null); // { kind, member }
  const [copied, setCopied] = useState(false);
  const can = (p) => household.permissions.includes(p);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(household.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable – the code is visible anyway */
    }
  };

  const runConfirm = async () => {
    const { kind, member } = confirm;
    if (kind === "remove") await onRemove(member.user._id);
    if (kind === "transfer") await onTransfer(member.user._id);
    setConfirm(null);
  };

  const confirmCopy = {
    remove: {
      title: "Remove member",
      message: (m) =>
        m.user._id === currentUserId
          ? "Leave this household? You will lose access to its shared budgets and entries."
          : `Remove ${m.user.name} from this household? Entries they added will stay.`,
      confirmText: "Remove",
    },
    transfer: {
      title: "Transfer ownership",
      message: (m) =>
        `Make ${m.user.name} the owner? You will become an admin and only they can delete the household.`,
      confirmText: "Transfer",
    },
  };

  return (
    <div className="rounded-lg border border-ink/10 bg-white p-5">
      <Confirm
        isOpen={Boolean(confirm)}
        title={confirm ? confirmCopy[confirm.kind].title : ""}
        message={confirm ? confirmCopy[confirm.kind].message(confirm.member) : ""}
        confirmText={confirm ? confirmCopy[confirm.kind].confirmText : ""}
        tone={confirm?.kind === "remove" ? "danger" : "neutral"}
        loading={busy}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />

      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-semibold text-ink">
          Members <span className="font-mono text-sm text-slate">({household.members.length})</span>
        </h2>
      </div>

      {can("invite:manage") && household.inviteCode && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-paper-dim px-3 py-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate">Invite code</span>
          <span className="font-mono text-sm font-semibold tracking-widest text-ink">
            {household.inviteCode}
          </span>
          <button
            onClick={copyCode}
            className="rounded p-1.5 text-slate transition hover:bg-white hover:text-ink"
            aria-label="Copy invite code"
          >
            {copied ? <Check size={14} className="text-ledger" /> : <Copy size={14} />}
          </button>
          <button
            onClick={onRegenerate}
            disabled={busy}
            className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-xs text-slate transition hover:bg-white hover:text-ink disabled:opacity-50"
            title="Old code stops working"
          >
            <RefreshCw size={12} /> New code
          </button>
        </div>
      )}

      <ul className="mt-3 divide-y divide-ink/5">
        {household.members.map((m) => {
          const isMe = m.user._id === currentUserId;
          const roles = assignableRoles(household.myRole, m.role);
          return (
            <li key={m.user._id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-ledger/10 font-display text-xs font-bold text-ledger ring-1 ring-ledger/20">
                {m.user.name?.charAt(0)?.toUpperCase() || "U"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {m.user.name} {isMe && <span className="text-xs font-normal text-slate">(you)</span>}
                </p>
                <p className="truncate text-xs text-slate">{m.user.email}</p>
              </div>

              {!isMe && roles.length > 0 && can("member:manage") ? (
                <select
                  value={m.role}
                  disabled={busy}
                  onChange={(e) => onSetRole(m.user._id, e.target.value)}
                  className="rounded-md border border-ink/10 bg-white px-2 py-1 text-xs capitalize outline-none focus:border-ledger"
                  aria-label={`Role for ${m.user.name}`}
                >
                  {[m.role, ...roles.filter((r) => r !== m.role)].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <RoleBadge role={m.role} />
              )}

              {household.myRole === "owner" && !isMe && (
                <button
                  onClick={() => setConfirm({ kind: "transfer", member: m })}
                  className="rounded p-1.5 text-slate transition hover:bg-amber/10 hover:text-amber"
                  aria-label={`Make ${m.user.name} the owner`}
                  title="Make owner"
                >
                  <Crown size={14} />
                </button>
              )}
              {!isMe && canRemove(household.myRole, m.role) && (
                <button
                  onClick={() => setConfirm({ kind: "remove", member: m })}
                  className="rounded p-1.5 text-slate transition hover:bg-rust/10 hover:text-rust"
                  aria-label={`Remove ${m.user.name}`}
                >
                  <UserMinus size={14} />
                </button>
              )}
              {isMe && m.role !== "owner" && (
                <button
                  onClick={() => setConfirm({ kind: "remove", member: m })}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-slate transition hover:bg-rust/10 hover:text-rust"
                >
                  <LogOut size={13} /> Leave
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default MembersPanel;
