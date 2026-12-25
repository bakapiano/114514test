import { useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Github,
  Play,
  RefreshCw,
  UploadCloud,
  X,
} from "lucide-react";
import type { B50Data } from "@shared-types";
import {
  commitB50Json,
  ensureRepoFromTemplate,
  getGitHubUser,
  listLatestReleases,
  listRecentRuns,
  triggerWorkflowDispatch,
  type GitHubReleaseInfo,
  type GitHubRunInfo,
} from "../github-api";

const GH_TOKEN_STORAGE = "msh_b50_gh_token";
const GH_REPO_STORAGE = "msh_b50_gh_repo";
const TEMPLATE_CREATE_URL =
  "https://github.com/new?template_name=maimai-b50-video-template&template_owner=bakapiano&name=my-maimai-b50-video&visibility=public";

export function ExportModal({ data, onClose }: { data: B50Data; onClose: () => void }) {
  const [tab, setTab] = useState<"github" | "manual">("github");
  const [token, setToken] = useState(() => localStorage.getItem(GH_TOKEN_STORAGE) || "");
  const [repoName, setRepoName] = useState(() => localStorage.getItem(GH_REPO_STORAGE) || "my-maimai-b50-video");
  const [isPrivate, setIsPrivate] = useState(false);
  const [owner, setOwner] = useState("");
  const [b50UrlOverride, setB50UrlOverride] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [runs, setRuns] = useState<GitHubRunInfo[]>([]);
  const [releases, setReleases] = useState<GitHubReleaseInfo[]>([]);

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `b50-${data.user.username || data.user.displayName || "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const refreshStatus = async (tok: string, own: string, repo: string) => {
    const [rList, relList] = await Promise.all([
      listRecentRuns(tok, own, repo),
      listLatestReleases(tok, own, repo),
    ]);
    setRuns(rList);
    setReleases(relList);
  };

  const handleSaveAndRender = async (mode: "commit" | "dispatch") => {
    if (!token.trim()) {
      setError("请先输入你的 GitHub Token（后续接入 GitHub App OAuth 后将一键自动登录）。");
      return;
    }
    setBusy(true);
    setError("");
    setStatusMsg("");
    try {
      localStorage.setItem(GH_TOKEN_STORAGE, token.trim());
      localStorage.setItem(GH_REPO_STORAGE, repoName.trim());

      const user = await getGitHubUser(token.trim());
      setOwner(user.login);
      setStatusMsg(`已连接 GitHub 账号 @${user.login}，正在检查渲染仓库...`);

      const repoRes = await ensureRepoFromTemplate(token.trim(), user.login, repoName.trim(), isPrivate);
      if (repoRes.created) {
        setStatusMsg(`已从模板自动创建仓库 ${user.login}/${repoName.trim()}...`);
      }

      if (mode === "commit") {
        setStatusMsg("正在保存 data/b50.json 到你的仓库并触发 Actions 渲染...");
        await commitB50Json(
          token.trim(),
          user.login,
          repoName.trim(),
          JSON.stringify(data, null, 2),
          `chore: update b50 video config (${data.user.displayName}, Rating ${data.user.rating})`,
        );
        setStatusMsg("✅ 已写入 data/b50.json，你的 GitHub Actions 已自动开始 10 路并行渲染！");
      } else {
        setStatusMsg("正在通过 workflow_dispatch 触发渲染...");
        await triggerWorkflowDispatch(token.trim(), user.login, repoName.trim(), {
          b50_url: b50UrlOverride.trim(),
          resolution: data.settings.height <= 720 ? "720p" : "1080p",
          fps: data.settings.fps <= 30 ? "30" : "60",
          clip_duration: String(data.settings.clipDurationSec || 12),
          hi_speed: String(data.settings.hiSpeed || 7.0),
        });
        setStatusMsg("✅ 已触发 workflow_dispatch，渲染完成后会自动发布到你的 Releases！");
      }

      await new Promise((r) => setTimeout(r, 1500));
      await refreshStatus(token.trim(), user.login, repoName.trim());
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckRuns = async () => {
    if (!token.trim()) return;
    setBusy(true);
    setError("");
    try {
      const user = owner ? { login: owner } : await getGitHubUser(token.trim());
      setOwner(user.login);
      await refreshStatus(token.trim(), user.login, repoName.trim());
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>导出 & GitHub Actions 云渲染</span>
          <button className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="filter-tabs" style={{ gridTemplateColumns: "1fr 1fr", padding: "10px 18px" }}>
          <button
            className={`tab-btn ${tab === "github" ? "active" : ""}`}
            onClick={() => setTab("github")}
          >
            GitHub 直连自动渲染
          </button>
          <button
            className={`tab-btn ${tab === "manual" ? "active" : ""}`}
            onClick={() => setTab("manual")}
          >
            下载 b50.json 手动渲染
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-box">{error}</div>}
          {statusMsg && <div className="success-box">{statusMsg}</div>}

          {tab === "github" ? (
            <>
              <div className="notice-box">
                浏览器直接通过 GitHub REST API（CORS）操作<strong>你自己的仓库</strong>：自动由模板建库、保存配置触发 Actions 10 路并行渲染，并实时拉取 Release 成品{" "}
                <code>b50.mp4</code>。（当前静态原型先用个人 Token 测试，后续接入 GitHub App OAuth 一键授权。）
              </div>

              <div className="field-group">
                <label className="field-label">GitHub Token（仅存本机浏览器 localStorage）</label>
                <input
                  className="input"
                  type="password"
                  placeholder="ghp_... 或 github_pat_..."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </div>

              <div className="row-2">
                <div className="field-group">
                  <label className="field-label">目标渲染仓库名</label>
                  <input
                    className="input"
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">首次建库可见性</label>
                  <select
                    className="select"
                    value={isPrivate ? "private" : "public"}
                    onChange={(e) => setIsPrivate(e.target.value === "private")}
                  >
                    <option value="public">Public（免费无限时长 + 4 vCPU）</option>
                    <option value="private">Private（免费 2000 分钟/月）</option>
                  </select>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">可选：workflow_dispatch 快照链接 (b50_url)</label>
                <input
                  className="input"
                  placeholder="留空则直接写入或读取仓库内 data/b50.json"
                  value={b50UrlOverride}
                  onChange={(e) => setB50UrlOverride(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => handleSaveAndRender("commit")}
                >
                  <UploadCloud size={14} />
                  保存 b50.json 到我的仓库并渲染
                </button>
                <button
                  className="btn btn-accent"
                  disabled={busy}
                  onClick={() => handleSaveAndRender("dispatch")}
                >
                  <Play size={14} />
                  仅 workflow_dispatch 触发
                </button>
                <button className="btn" disabled={busy} onClick={handleCheckRuns}>
                  <RefreshCw size={13} />
                  刷新进度 & Releases
                </button>
              </div>

              {runs.length > 0 && (
                <div className="field-group">
                  <label className="field-label">最近 Actions 渲染任务</label>
                  {runs.slice(0, 3).map((r) => (
                    <a
                      key={r.id}
                      href={r.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="toggle-row"
                      style={{ textDecoration: "none" }}
                    >
                      <span>
                        Run #{r.id} · <strong>{r.conclusion || r.status}</strong>
                      </span>
                      <ExternalLink size={13} />
                    </a>
                  ))}
                </div>
              )}

              {releases.length > 0 && (
                <div className="field-group">
                  <label className="field-label">最新 Release 成品视频</label>
                  {releases.slice(0, 3).map((rel) => {
                    const mp4 = rel.assets.find((a) => a.name.endsWith(".mp4"));
                    return (
                      <div key={rel.tag_name} className="toggle-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{rel.name || rel.tag_name}</div>
                          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                            {mp4 ? `${mp4.name} (${(mp4.size / 1048576).toFixed(1)} MB)` : rel.tag_name}
                          </div>
                        </div>
                        <a
                          className="btn btn-sm btn-primary"
                          href={mp4?.browser_download_url || rel.html_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download size={12} />
                          下载 MP4
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="notice-box">
                无需任何 Token，3 步零门槛用自己 GitHub 账号免费渲染：
                <br />
                1. 点击下方按钮一键基于模板创建你的个人渲染仓库；
                <br />
                2. 点击「下载 b50.json」导出你刚刚编辑好的配置；
                <br />
                3. 在你的仓库里替换 <code>data/b50.json</code> 并 Commit，等待约 5 分钟即可在 Releases 下载{" "}
                <code>b50.mp4</code>。
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="btn btn-primary" onClick={downloadJson}>
                  <Download size={14} />
                  下载 b50.json ({data.b15.length + data.b35.length} 首)
                </button>
                <a className="btn" href={TEMPLATE_CREATE_URL} target="_blank" rel="noreferrer">
                  <Github size={14} />
                  一键基于模板创建渲染仓库
                  <ExternalLink size={12} />
                </a>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--green)", fontSize: 12 }}>
                <CheckCircle2 size={14} />
                当前已包含全部单曲评语、高潮起止时间、OP/ED 幻灯片与主题样式。
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
