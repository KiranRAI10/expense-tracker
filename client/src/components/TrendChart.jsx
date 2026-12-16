import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";
import { MONTH_NAMES_SHORT } from "../utils/format";
import FormattedAmount from "./FormattedAmount";

const CustomTooltip = ({ active, payload, label, currency: _currency }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-ink/10 bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-ink">{MONTH_NAMES_SHORT[label - 1]}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="font-mono" style={{ color: p.fill }}>
          {p.dataKey === "income" ? "Income" : "Expense"}:{" "}
          <FormattedAmount amount={p.value} />
        </p>
      ))}
    </div>
  );
};

const TrendChart = ({ data, currency: _currency }) => {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} barGap={4}>
        <CartesianGrid strokeDasharray="3 3" stroke="#14212B" strokeOpacity={0.08} vertical={false} />
        <XAxis
          dataKey="month"
          tickFormatter={(m) => MONTH_NAMES_SHORT[m - 1]}
          interval={0}
          tick={{ fontSize: 10, fill: "#5B6A76" }}
          axisLine={{ stroke: "#14212B", strokeOpacity: 0.1 }}
          tickLine={false}
        />
        <YAxis
          tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : v)}
          tick={{ fontSize: 11, fill: "#5B6A76" }}
          axisLine={false}
          tickLine={false}
          width={40}
        />
        <Tooltip content={<CustomTooltip currency={_currency} />} cursor={{ fill: "#14212B", opacity: 0.04 }} />
        <Legend
          formatter={(value) => (value === "income" ? "Income" : "Expense")}
          wrapperStyle={{ fontSize: "12px" }}
        />
        <Bar dataKey="income" fill="#2E6B50" radius={[3, 3, 0, 0]} maxBarSize={22} />
        <Bar dataKey="expense" fill="#B8452F" radius={[3, 3, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
};

export default TrendChart;
