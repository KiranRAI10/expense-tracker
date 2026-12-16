import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthLabel, shiftMonth } from "../utils/format";

const MonthSwitcher = ({ month, onChange }) => {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-ink/10 bg-white p-1">
      <button
        onClick={() => onChange(shiftMonth(month, -1))}
        className="rounded-md p-1.5 text-slate transition hover:bg-paper-dim hover:text-ink"
        aria-label="Previous month"
      >
        <ChevronLeft size={16} />
      </button>
      <span className="w-32 text-center text-sm font-medium text-ink sm:w-36">{monthLabel(month)}</span>
      <button
        onClick={() => onChange(shiftMonth(month, 1))}
        className="rounded-md p-1.5 text-slate transition hover:bg-paper-dim hover:text-ink"
        aria-label="Next month"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
};

export default MonthSwitcher;
