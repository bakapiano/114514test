import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastTone = "info" | "success" | "error";

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

export function ToastBar({
  toast,
  onClose,
  offsetForMobileDock = false,
}: {
  toast: ToastMessage | null;
  onClose: () => void;
  offsetForMobileDock?: boolean;
}) {
  if (!toast) return null;

  const toneClasses =
    toast.tone === "success"
      ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
      : toast.tone === "error"
        ? "border-red-500/40 text-red-600 dark:text-red-400"
        : "border-border text-foreground";

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="global-toast-bar"
      data-tone={toast.tone}
      className={`fixed left-1/2 z-50 flex max-w-[min(92vw,440px)] -translate-x-1/2 items-center gap-2.5 rounded-lg border bg-card/95 px-3.5 py-2 text-xs shadow-lg backdrop-blur-sm ${
        offsetForMobileDock ? "bottom-24 lg:bottom-5" : "bottom-5"
      } ${toneClasses}`}
    >
      {toast.tone === "success" ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : toast.tone === "error" ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Info className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1 leading-snug text-foreground">{toast.text}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭消息"
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
