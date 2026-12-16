import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Receipt,
  Tags,
  Wallet,
  Target,
  Bot,
  Users,
  History,
  LogOut,
  Menu,
  X,
  FileText,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCurrency, COMMON_CURRENCIES } from "../context/CurrencyContext";
import NotificationDropdown from "./NotificationDropdown";

// Grouped by what people are doing: tracking money, sharing it, and tools around it.
const navGroups = [
  [
    { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/transactions", label: "Transactions", icon: Receipt },
    { to: "/budgets", label: "Budgets", icon: Wallet },
    { to: "/savings", label: "Savings", icon: Target },
    { to: "/reports", label: "Reports", icon: FileText },
  ],
  [
    { to: "/households", label: "Household", icon: Users },
    { to: "/categories", label: "Categories", icon: Tags },
  ],
  [
    { to: "/chat", label: "Assistant", icon: Bot },
    { to: "/activity", label: "Activity", icon: History },
  ],
];

const NavItem = ({ to, label, icon: Icon, end }) => (
  <NavLink
    to={to}
    end={end}
    className={({ isActive }) =>
      `group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
        isActive
          ? "bg-white/10 font-medium text-white"
          : "text-white/60 hover:bg-white/5 hover:text-white"
      }`
    }
  >
    {({ isActive }) => (
      <>
        <span
          className={`absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r bg-ledger-light transition-opacity ${
            isActive ? "opacity-100" : "opacity-0"
          }`}
        />
        <Icon size={17} strokeWidth={1.75} />
        {label}
      </>
    )}
  </NavLink>
);

const Layout = ({ children }) => {
  const { user, logout } = useAuth();
  const { baseCurrency, setCurrency, loading: currencyLoading } = useCurrency();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the drawer after navigating, and on Escape
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const initial = user?.name?.charAt(0)?.toUpperCase() || "U";

  return (
    <div className="flex min-h-screen bg-paper">
      {/* Backdrop for the mobile drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col justify-between bg-ink px-3 text-paper transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-60 lg:shrink-0 lg:translate-x-0 ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main navigation"
      >
        <div>
          <div className="flex items-center justify-between px-3 py-6">
            <div>
              <p className="font-display text-2xl font-medium tracking-tight">Ledger</p>
              <p className="mt-0.5 text-xs text-white/40">Your money, line by line</p>
            </div>
            <button
              onClick={() => setDrawerOpen(false)}
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
          </div>

          <nav className="flex flex-col gap-4 pl-3 pr-0 lg:pl-3">
            {navGroups.map((group, i) => (
              <div
                key={i}
                className={`flex flex-col gap-0.5 ${i > 0 ? "border-t border-white/10 pt-4" : ""}`}
              >
                {group.map((item) => (
                  <NavItem key={item.to} {...item} />
                ))}
              </div>
            ))}
          </nav>
        </div>

        <div className="border-t border-white/10 py-4">
          <div className="flex items-center gap-3 px-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 font-display text-sm font-medium text-white">
              {initial}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white/90">{user?.name}</p>
              <p className="truncate text-xs text-white/45">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="mt-3 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-white/60 transition-colors hover:bg-white/5 hover:text-rust-light"
          >
            <LogOut size={16} strokeWidth={1.75} />
            Log out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ink/10 bg-paper/90 px-4 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setDrawerOpen(true)}
              className="-ml-1.5 rounded-lg p-2 text-ink hover:bg-ink/5 lg:hidden"
              aria-label="Open menu"
              aria-expanded={drawerOpen}
            >
              <Menu size={20} />
            </button>
            <span className="font-display text-lg font-medium text-ink lg:hidden">Ledger</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <label className="flex items-center gap-1.5 rounded-lg border border-ink/10 bg-white px-2.5 py-1.5 text-xs">
              <span className="hidden font-medium text-slate sm:inline">Show amounts in</span>
              <select
                value={baseCurrency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={currencyLoading}
                className="cursor-pointer bg-transparent font-mono font-semibold text-ink outline-none hover:text-ledger"
                aria-label="Currency"
              >
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <NotificationDropdown placement="bottom-right" />
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
};

export default Layout;
