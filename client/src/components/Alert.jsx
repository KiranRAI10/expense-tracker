import { useEffect } from "react";
import { AlertTriangle, AlertCircle, CheckCircle2, Info, X } from "lucide-react";

// Close a dialog with Escape
const useEscape = (active, close) => {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => e.key === "Escape" && close?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, close]);
};

export const Alert = ({
  isOpen,
  title,
  message,
  onClose,
  type = "error",
  buttonText = "Got it",
}) => {
  useEscape(isOpen, onClose);
  if (!isOpen) return null;

  const config = {
    error: {
      icon: AlertCircle,
      iconColor: "text-rust",
      bgIcon: "bg-rust/10",
      btnClass: "bg-rust hover:bg-rust/90 text-white",
      defaultTitle: "Something went wrong",
    },
    warning: {
      icon: AlertTriangle,
      iconColor: "text-amber",
      bgIcon: "bg-amber/10",
      btnClass: "bg-amber hover:bg-amber/90 text-white",
      defaultTitle: "Attention",
    },
    success: {
      icon: CheckCircle2,
      iconColor: "text-ledger",
      bgIcon: "bg-ledger/10",
      btnClass: "bg-ledger hover:bg-ledger-dark text-white",
      defaultTitle: "Success",
    },
    info: {
      icon: Info,
      iconColor: "text-ink",
      bgIcon: "bg-ink/5",
      btnClass: "bg-ink hover:bg-ink-light text-white",
      defaultTitle: "Notice",
    },
  }[type] || {
    icon: AlertCircle,
    iconColor: "text-rust",
    bgIcon: "bg-rust/10",
    btnClass: "bg-rust text-white",
    defaultTitle: "Notice",
  };

  const Icon = config.icon;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-2xl border border-ink/10 bg-white p-6 shadow-2xl">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate/50 hover:bg-ink/5 hover:text-ink transition-colors"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="flex items-start gap-4">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${config.bgIcon}`}>
            <Icon size={24} className={config.iconColor} strokeWidth={2} />
          </div>

          <div className="flex-1 min-w-0 pt-0.5">
            <h3 className="section-title">
              {title || config.defaultTitle}
            </h3>
            <div className="mt-1.5 text-sm text-slate leading-relaxed">
              {typeof message === "string" ? <p>{message}</p> : message}
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            onClick={onClose}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors shadow-sm ${config.btnClass}`}
          >
            {buttonText}
          </button>
        </div>
      </div>
    </div>
  );
};

export const Confirm = ({
  isOpen,
  title = "Delete item",
  message,
  onConfirm,
  onCancel,
  confirmText = "Delete",
  cancelText = "Cancel",
  tone = "danger",
  loading = false,
}) => {
  useEscape(isOpen, onCancel);
  if (!isOpen) return null;

  const isDanger = tone === "danger";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-2xl border border-ink/10 bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-4">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
              isDanger ? "bg-rust/10 text-rust" : "bg-ink/5 text-ink"
            }`}
          >
            <AlertTriangle size={24} strokeWidth={2} />
          </div>

          <div className="flex-1 min-w-0 pt-0.5">
            <h3 className="section-title">{title}</h3>
            <div className="mt-1.5 text-sm text-slate leading-relaxed">
              {typeof message === "string" ? <p>{message}</p> : message}
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="btn-secondary"
          >
            {cancelText}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors shadow-sm disabled:opacity-50 flex items-center gap-1.5 ${
              isDanger ? "bg-rust hover:bg-rust/90" : "bg-ink hover:bg-ink-light"
            }`}
          >
            {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
