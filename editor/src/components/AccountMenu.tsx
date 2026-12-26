import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  Upload,
  User,
} from "lucide-react";
import type { CloudAuthUser } from "../adapter";
import { Button } from "./ui/button";

export type CloudSyncStatus = "idle" | "syncing" | "synced" | "conflict" | "error";

function formatShortSyncTime(iso: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function AccountMenu({
  user,
  syncStatus,
  lastSyncedAt,
  onSyncLatestB50,
  onOpenImport,
  onLogout,
}: {
  user: CloudAuthUser;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: string | null;
  onSyncLatestB50: () => void;
  onOpenImport: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const displayName = user.displayName || user.username || "maimai 玩家";
  const timeText = formatShortSyncTime(lastSyncedAt);

  const statusMeta =
    syncStatus === "syncing"
      ? {
          label: "同步中...",
          icon: <Loader2 className="h-3 w-3 animate-spin text-sky-500" />,
          cls: "text-sky-600 dark:text-sky-400",
        }
      : syncStatus === "synced"
        ? {
            label: timeText ? `云端已同步 ${timeText}` : "云端已同步",
            icon: <Cloud className="h-3 w-3 text-emerald-500" />,
            cls: "text-emerald-600 dark:text-emerald-400",
          }
        : syncStatus === "conflict"
          ? {
              label: "检测到云端草稿冲突",
              icon: <AlertTriangle className="h-3 w-3 text-amber-500" />,
              cls: "text-amber-600 dark:text-amber-400",
            }
          : syncStatus === "error"
            ? {
                label: "云端同步暂不可用",
                icon: <CloudOff className="h-3 w-3 text-red-500" />,
                cls: "text-red-600 dark:text-red-400",
              }
            : {
                label: "已开启云端同步",
                icon: <Cloud className="h-3 w-3 text-muted-foreground" />,
                cls: "text-muted-foreground",
              };

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="header-account-pill"
        data-sync-status={syncStatus}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`${displayName} (${statusMeta.label})`}
        className="px-2 sm:px-2.5 max-w-[84px] sm:max-w-none lg:w-[96px] justify-center"
      >
        <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-left">{displayName}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
      </Button>

      {open && (
        <div
          role="menu"
          data-testid="header-account-dropdown"
          className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-xl"
        >
          {/* User Identity & Cloud Sync Status */}
          <div className="rounded-lg bg-secondary/50 px-2.5 py-2">
            <div className="truncate text-xs font-semibold text-foreground">{displayName}</div>
            <div
              data-testid="account-sync-status-text"
              className={`mt-0.5 flex items-center gap-1 text-[11px] font-medium ${statusMeta.cls}`}
            >
              {statusMeta.icon}
              <span className="truncate">{statusMeta.label}</span>
            </div>
          </div>

          <div className="my-1.5 h-px bg-border" />

          <button
            type="button"
            role="menuitem"
            data-testid="account-sync-b50-btn"
            onClick={() => {
              setOpen(false);
              onSyncLatestB50();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-secondary cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>同步主站最新数据</span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="account-import-btn"
            onClick={() => {
              setOpen(false);
              onOpenImport();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-secondary cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>导入数据</span>
          </button>

          <div className="my-1.5 h-px bg-border" />

          <button
            type="button"
            role="menuitem"
            data-testid="account-logout-btn"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>退出登录</span>
          </button>
        </div>
      )}
    </div>
  );
}
