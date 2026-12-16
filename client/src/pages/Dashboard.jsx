import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import Layout from "../components/Layout";
import MonthSwitcher from "../components/MonthSwitcher";
import SummaryCards from "../components/SummaryCards";
import CategoryPieChart from "../components/CategoryPieChart";
import TrendChart from "../components/TrendChart";
import { currentMonthStr } from "../utils/format";

const Dashboard = () => {
  const { user } = useAuth();
  const [month, setMonth] = useState(currentMonthStr());
  const [summary, setSummary] = useState(null);
  const [byCategory, setByCategory] = useState([]);
  const [trend, setTrend] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const year = month.split("-")[0];

    const load = async () => {
      setLoading(true);
      try {
        const [summaryRes, categoryRes, trendRes] = await Promise.all([
          api.get(`/analytics/summary?month=${month}`),
          api.get(`/analytics/by-category?month=${month}&type=expense`),
          api.get(`/analytics/trend?year=${year}`),
        ]);
        if (!cancelled) {
          setSummary(summaryRes.data);
          setByCategory(categoryRes.data);
          setTrend(trendRes.data.trend);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [month]);

  return (
    <Layout>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Hello, {user?.name?.split(" ")[0]}</h1>
          <p className="page-sub">Here's how your money moved this month.</p>
        </div>
        <MonthSwitcher month={month} onChange={setMonth} />
      </div>

      <div className="mt-6">
        <SummaryCards summary={summary} loading={loading} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card p-5 sm:p-6">
          <h2 className="section-title">Where it went</h2>
          <p className="text-xs text-slate">Expenses by category this month</p>
          <div className="mt-2">
            {loading ? (
              <div className="skeleton h-56 w-full" />
            ) : (
              <CategoryPieChart data={byCategory} currency={user?.currency} />
            )}
          </div>
        </div>

        <div className="card p-5 sm:p-6">
          <h2 className="section-title">Income and expenses in {month.split("-")[0]}</h2>
          <p className="text-xs text-slate">Month by month</p>
          <div className="mt-2">
            {loading ? (
              <div className="skeleton h-56 w-full" />
            ) : (
              <TrendChart data={trend} currency={user?.currency} />
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default Dashboard;
