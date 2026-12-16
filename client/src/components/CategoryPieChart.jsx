import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import FormattedAmount from "./FormattedAmount";

const CustomTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-lg border border-ink/10 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-ink">{item.name}</p>
      <p className="font-mono text-slate">
        <FormattedAmount amount={item.total} />
      </p>
    </div>
  );
};

// Donut plus a ranked list: the list is what people actually read, the donut is the glance.
const CategoryPieChart = ({ data }) => {
  if (!data?.length) {
    return (
      <div className="flex h-56 flex-col items-center justify-center gap-1 text-center">
        <p className="text-sm font-medium text-ink">No spending this month</p>
        <p className="text-xs text-slate">Add an expense and it will show up here.</p>
      </div>
    );
  }

  const sorted = [...data].sort((a, b) => b.total - a.total);
  const total = sorted.reduce((sum, d) => sum + d.total, 0);

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative h-40 w-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={sorted}
              dataKey="total"
              nameKey="name"
              innerRadius={48}
              outerRadius={72}
              paddingAngle={2}
              strokeWidth={0}
              isAnimationActive={false}
            >
              {sorted.map((entry, i) => (
                <Cell key={i} fill={entry.color || "#2E6B50"} />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-slate">Spent</span>
          <FormattedAmount amount={total} className="font-mono text-sm font-semibold text-ink" />
        </div>
      </div>

      <ul className="w-full min-w-0 flex-1 space-y-2.5">
        {sorted.slice(0, 6).map((d) => (
          <li key={d.name} className="flex items-center gap-2.5 text-sm">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: d.color || "#2E6B50" }}
            />
            <span className="min-w-0 flex-1 truncate text-ink">{d.name}</span>
            <span className="font-mono text-xs text-slate">
              {Math.round((d.total / total) * 100)}%
            </span>
            <FormattedAmount
              amount={d.total}
              className="w-[5.5rem] text-right font-mono text-xs font-medium text-ink"
            />
          </li>
        ))}
        {sorted.length > 6 && (
          <li className="pl-5 text-xs text-slate">+ {sorted.length - 6} more categories</li>
        )}
      </ul>
    </div>
  );
};

export default CategoryPieChart;
