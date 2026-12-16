// Shared frame for login and register. The left panel is the one memorable moment:
// a sample statement in the app's own ledger style, so the first screen shows what the product is.
const SAMPLE = [
  { label: "Salary", amount: "+£2,400.00", tone: "text-ledger-light" },
  { label: "Rent", amount: "−£850.00", tone: "text-white/80" },
  { label: "Groceries", amount: "−£106.00", tone: "text-white/80" },
  { label: "Running shoes", amount: "−£120.00", tone: "text-white/80" },
];

const AuthShell = ({ title, subtitle, children, footer }) => (
  <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-paper lg:flex">
      <div>
        <p className="font-display text-3xl font-medium tracking-tight">Ledger</p>
        <p className="mt-1 text-sm text-white/50">Your money, line by line</p>
      </div>

      <div className="max-w-md">
        <h2 className="font-display text-4xl font-medium leading-tight tracking-tight">
          Know where it went before the month ends.
        </h2>
        <dl className="mt-10 space-y-3.5 text-sm">
          {SAMPLE.map((row) => (
            <div key={row.label} className="ledger-row">
              <dt className="text-white/60">{row.label}</dt>
              <span className="leader border-white/40" />
              <dd className={`font-mono ${row.tone}`}>{row.amount}</dd>
            </div>
          ))}
          <div className="ledger-row border-t border-white/15 pt-3.5 text-base">
            <dt className="font-medium text-white">Left this month</dt>
            <span className="leader border-white/40" />
            <dd className="font-mono font-semibold text-white">£1,324.00</dd>
          </div>
        </dl>
      </div>

      <p className="text-xs text-white/40">Budgets, savings goals and shared households in one place.</p>
    </aside>

    <main className="flex items-center justify-center bg-paper px-5 py-10 sm:px-8">
      <div className="w-full max-w-sm">
        <p className="mb-8 page-title lg:hidden">Ledger</p>
        <h1 className="font-display text-3xl font-medium tracking-tight text-ink">{title}</h1>
        <p className="mt-1.5 text-sm text-slate">{subtitle}</p>
        {children}
        <p className="mt-6 text-sm text-slate">{footer}</p>
      </div>
    </main>
  </div>
);

export default AuthShell;
