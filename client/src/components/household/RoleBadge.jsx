const STYLES = {
  owner: "bg-ledger/10 text-ledger",
  admin: "bg-amber/10 text-amber",
  member: "bg-ink/5 text-ink",
  viewer: "bg-paper-dim text-slate",
};

const RoleBadge = ({ role }) => (
  <span
    className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium capitalize ${
      STYLES[role] || STYLES.viewer
    }`}
  >
    {role}
  </span>
);

export default RoleBadge;
