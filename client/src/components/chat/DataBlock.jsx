import { AlertTriangle, CheckCircle2, Info, TrendingUp, TrendingDown } from "lucide-react";
import FormattedAmount from "../FormattedAmount";
import AmountText from "./AmountText";

const TONE = {
  good: "text-ledger",
  bad: "text-rust",
  warn: "text-amber",
  info: "text-slate",
  neutral: "text-ink",
};

const STATUS_BAR = { OK: "bg-ledger", WARNING: "bg-amber", CRITICAL: "bg-amber", OVER: "bg-rust" };

const Title = ({ children }) =>
  children ? <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-slate">{children}</p> : null;

const Bar = ({ pct, className = "bg-ledger", color }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
    <div
      className={`h-full rounded-full ${color ? "" : className}`}
      style={{ width: `${Math.min(Math.max(pct, 2), 100)}%`, backgroundColor: color }}
    />
  </div>
);

const Kpis = ({ items }) => (
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    {items.map((item) => (
      <div key={item.label} className="rounded-md border border-ink/10 bg-white px-3 py-2">
        <p className="text-[11px] uppercase tracking-wide text-slate">{item.label}</p>
        <p className={`mt-0.5 font-mono text-sm font-semibold ${TONE[item.tone] || "text-ink"}`}>
          {item.signed && item.amount > 0 ? "+" : ""}
          <FormattedAmount amount={item.amount} />
        </p>
      </div>
    ))}
  </div>
);

const Bars = ({ title, rows }) => (
  <div>
    <Title>{title}</Title>
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex items-baseline justify-between text-xs">
            <span className="truncate text-ink">{r.label}</span>
            <span className="ml-2 shrink-0 font-mono text-ink">
              <FormattedAmount amount={r.amount} /> <span className="text-slate">· {r.pct}%</span>
            </span>
          </div>
          <Bar pct={r.pct} color={r.color} />
        </div>
      ))}
    </div>
  </div>
);

const Budgets = ({ rows }) => (
  <div className="space-y-2.5">
    {rows.map((r) => (
      <div key={r.label}>
        <div className="mb-1 flex items-baseline justify-between text-xs">
          <span className="text-ink">{r.label}</span>
          <span className="font-mono text-ink">
            <FormattedAmount amount={r.spent} /> / <FormattedAmount amount={r.limit} />{" "}
            <span className={r.status === "OVER" ? "text-rust" : "text-slate"}>· {r.pct}%</span>
          </span>
        </div>
        <Bar pct={r.pct} className={STATUS_BAR[r.status] || "bg-ledger"} />
      </div>
    ))}
  </div>
);

const List = ({ title, rows }) => (
  <div>
    <Title>{title}</Title>
    <ul className="divide-y divide-ink/5 rounded-md border border-ink/10 bg-white">
      {rows.map((r, i) => (
        <li key={`${r.title}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-ink">{r.title}</p>
            <p className="truncate text-[11px] text-slate">{r.subtitle}</p>
          </div>
          <span className={`shrink-0 font-mono text-xs font-semibold ${r.type === "income" ? "text-ledger" : "text-ink"}`}>
            {r.type === "income" ? "+" : ""}
            <FormattedAmount amount={r.amount} />
          </span>
        </li>
      ))}
    </ul>
  </div>
);

const Trend = ({ rows }) => {
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, r.expense]));
  return (
    <div>
      <div className="mb-2 flex items-center gap-3 text-[11px] text-slate">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-ledger" /> Income</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rust" /> Spending</span>
      </div>
      <div className="flex h-28 items-end gap-1.5">
        {rows.map((r) => (
          <div key={r.label} className="flex h-full flex-1 flex-col justify-end" title={`${r.label}: income ${r.income}, spending ${r.expense}`}>
            <div className="flex flex-1 items-end justify-center gap-0.5">
              <div className="w-2 rounded-t bg-ledger" style={{ height: `${(r.income / max) * 100}%`, minHeight: r.income ? 2 : 0 }} />
              <div className="w-2 rounded-t bg-rust" style={{ height: `${(r.expense / max) * 100}%`, minHeight: r.expense ? 2 : 0 }} />
            </div>
            <span className="mt-1 text-center text-[10px] text-slate">{r.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const Goals = ({ rows }) => (
  <div className="space-y-3">
    {rows.map((g) => (
      <div key={g.label}>
        <div className="mb-1 flex items-baseline justify-between text-xs">
          <span className="font-medium text-ink">{g.label}</span>
          <span className="font-mono text-ink">
            <FormattedAmount amount={g.saved} /> / <FormattedAmount amount={g.target} />{" "}
            <span className="text-slate">· {g.pct}%</span>
          </span>
        </div>
        <Bar pct={g.pct} className={g.reached ? "bg-ledger" : "bg-ledger-light"} />
        {!g.reached && g.monthlyNeeded > 0 && (
          <p className="mt-1 text-[11px] text-slate">
            Needs about <FormattedAmount amount={g.monthlyNeeded} /> a month · {g.daysRemaining} days left
          </p>
        )}
      </div>
    ))}
  </div>
);

const ICONS = { bad: AlertTriangle, warn: AlertTriangle, good: CheckCircle2, info: Info };

const Insights = ({ rows }) => (
  <ul className="space-y-1.5">
    {rows.map((r, i) => {
      const Icon = ICONS[r.tone] || Info;
      return (
        <li key={i} className="flex items-start gap-2 rounded-md border border-ink/10 bg-white px-3 py-2 text-xs text-ink">
          <Icon size={14} className={`mt-0.5 shrink-0 ${TONE[r.tone] || "text-slate"}`} />
          <span><AmountText text={r.text} /></span>
        </li>
      );
    })}
  </ul>
);

const Delta = ({ title, rows }) => (
  <div>
    <Title>{title}</Title>
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center justify-between text-xs">
          <span className="text-ink">{r.label}</span>
          <span className={`flex items-center gap-1 font-mono ${r.delta > 0 ? "text-rust" : "text-ledger"}`}>
            {r.delta > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {r.delta > 0 ? "+" : "−"}
            <FormattedAmount amount={Math.abs(r.delta)} />
          </span>
        </li>
      ))}
    </ul>
  </div>
);

const DataBlock = ({ data }) => {
  if (!data?.type) return null;
  switch (data.type) {
    case "kpis":
      return (
        <div className="space-y-3">
          <Kpis items={data.items} />
          {data.extra?.type === "delta" && <Delta title={data.extra.title} rows={data.extra.rows} />}
        </div>
      );
    case "bars":
      return <Bars title={data.title} rows={data.rows} />;
    case "budgets":
      return <Budgets rows={data.rows} />;
    case "list":
      return <List title={data.title} rows={data.rows} />;
    case "trend":
      return <Trend rows={data.rows} />;
    case "goals":
      return <Goals rows={data.rows} />;
    case "insights":
      return <Insights rows={data.rows} />;
    default:
      return null;
  }
};

export default DataBlock;
