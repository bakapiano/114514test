import { useState } from "react";
import { Download, FileJson, Globe, Sparkles, Upload, X } from "lucide-react";
import type { B50Data } from "@shared-types";
import {
  importFromDivingFish,
  importFromLxns,
  importFromUrl,
  normalizeB50Json,
} from "../importers";

type ImportTab = "scorehub" | "divingfish" | "lxns" | "json";

export function ImportModal({
  onClose,
  onImported,
  onLoadSample,
}: {
  onClose: () => void;
  onImported: (data: B50Data, label: string) => void;
  onLoadSample: () => Promise<void>;
}) {
  const [tab, setTab] = useState<ImportTab>("scorehub");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Score Hub / URL
  const [importUrl, setImportUrl] = useState("");
  // Diving-Fish
  const [dfUsername, setDfUsername] = useState("");
  const [dfQq, setDfQq] = useState("");
  const [dfProxy, setDfProxy] = useState("");
  // Lxns
  const [lxFriendCode, setLxFriendCode] = useState("");
  const [lxToken, setLxToken] = useState("");
  const [lxProxy, setLxProxy] = useState("");

  const runTask = async (fn: () => Promise<{ data: B50Data; label: string }>) => {
    setLoading(true);
    setError("");
    try {
      const { data, label } = await fn();
      onImported(data, label);
      onClose();
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>导入 B50 成绩数据</span>
          <button className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="filter-tabs" style={{ padding: "10px 18px" }}>
          <button
            className={`tab-btn ${tab === "scorehub" ? "active" : ""}`}
            onClick={() => {
              setTab("scorehub");
              setError("");
            }}
          >
            Score Hub / URL
          </button>
          <button
            className={`tab-btn ${tab === "divingfish" ? "active" : ""}`}
            onClick={() => {
              setTab("divingfish");
              setError("");
            }}
          >
            水鱼查分器
          </button>
          <button
            className={`tab-btn ${tab === "lxns" ? "active" : ""}`}
            onClick={() => {
              setTab("lxns");
              setError("");
            }}
          >
            落雪查分器
          </button>
          <button
            className={`tab-btn ${tab === "json" ? "active" : ""}`}
            onClick={() => {
              setTab("json");
              setError("");
            }}
          >
            本地 JSON
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-box">{error}</div>}

          {tab === "scorehub" && (
            <>
              <div className="notice-box">
                支持从 <strong>maimai Score Hub</strong> 导出的 B50 快照 URL 直接导入（也可在打开本页面时通过网址参数{" "}
                <code>?importUrl=...</code> 自动拉取）。
              </div>
              <div className="field-group">
                <label className="field-label">B50 JSON 快照链接</label>
                <input
                  className="input"
                  placeholder="https://api.maiscorehub.bakapiano.com/api/v1/b50-video/snapshots/..."
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn btn-primary"
                  disabled={loading || !importUrl.trim()}
                  onClick={() =>
                    runTask(async () => ({
                      data: await importFromUrl(importUrl.trim()),
                      label: "远程快照",
                    }))
                  }
                >
                  <Globe size={14} />
                  {loading ? "拉取中..." : "拉取并导入"}
                </button>
                <button
                  className="btn"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    await onLoadSample();
                    setLoading(false);
                    onClose();
                  }}
                >
                  <Sparkles size={14} />
                  加载内置演示 B50 (16322)
                </button>
              </div>
            </>
          )}

          {tab === "divingfish" && (
            <>
              <div className="notice-box">
                输入水鱼查分器用户名或 QQ 号（二选一）。若纯静态页直连水鱼触发浏览器跨域（CORS）限制，可填入轻量代理地址。
              </div>
              <div className="row-2">
                <div className="field-group">
                  <label className="field-label">水鱼用户名</label>
                  <input
                    className="input"
                    placeholder="username"
                    value={dfUsername}
                    onChange={(e) => setDfUsername(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">或 QQ 号</label>
                  <input
                    className="input"
                    placeholder="123456789"
                    value={dfQq}
                    onChange={(e) => setDfQq(e.target.value)}
                  />
                </div>
              </div>
              <div className="field-group">
                <label className="field-label">可选 CORS 代理地址（留空直连）</label>
                <input
                  className="input"
                  placeholder="https://your-worker.example.com/diving-fish/player"
                  value={dfProxy}
                  onChange={(e) => setDfProxy(e.target.value)}
                />
              </div>
              <button
                className="btn btn-primary"
                disabled={loading || (!dfUsername.trim() && !dfQq.trim())}
                onClick={() =>
                  runTask(async () => ({
                    data: await importFromDivingFish({ username: dfUsername, qq: dfQq }, dfProxy),
                    label: "水鱼查分器",
                  }))
                }
              >
                <Download size={14} />
                {loading ? "导入中..." : "从水鱼导入 B50"}
              </button>
            </>
          )}

          {tab === "lxns" && (
            <>
              <div className="notice-box">
                在落雪查分器「账号设置 → 个人 API 密钥」生成个人密钥填入即可直连拉取你的 B50（密钥仅在当前请求使用，不上传任何第三方）。
              </div>
              <div className="field-group">
                <label className="field-label">落雪个人 API 密钥 (X-User-Token)</label>
                <input
                  className="input"
                  type="password"
                  placeholder="粘贴你的 X-User-Token"
                  value={lxToken}
                  onChange={(e) => setLxToken(e.target.value)}
                />
              </div>
              <div className="row-2">
                <div className="field-group">
                  <label className="field-label">玩家昵称 / 好友码（展示用）</label>
                  <input
                    className="input"
                    placeholder="可选"
                    value={lxFriendCode}
                    onChange={(e) => setLxFriendCode(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">或自定义落雪代理 URL</label>
                  <input
                    className="input"
                    placeholder="https://.../lxns/{friendCode}"
                    value={lxProxy}
                    onChange={(e) => setLxProxy(e.target.value)}
                  />
                </div>
              </div>
              <button
                className="btn btn-primary"
                disabled={loading || (!lxToken.trim() && !lxProxy.trim())}
                onClick={() =>
                  runTask(async () => ({
                    data: await importFromLxns({
                      friendCode: lxFriendCode,
                      userToken: lxToken,
                      proxyUrl: lxProxy,
                    }),
                    label: "落雪查分器",
                  }))
                }
              >
                <Download size={14} />
                {loading ? "导入中..." : "从落雪导入 B50"}
              </button>
            </>
          )}

          {tab === "json" && (
            <>
              <div className="notice-box">
                上传此前导出的 <code>b50.json</code> 存档文件，恢复全部 50 首曲目的高潮片段、评语与主题设置。
              </div>
              <label className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
                <Upload size={14} />
                选择本地 b50.json 文件
                <input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    runTask(async () => {
                      const text = await file.text();
                      return { data: normalizeB50Json(JSON.parse(text)), label: file.name };
                    });
                  }}
                />
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text-dim)", fontSize: 12 }}>
                <FileJson size={14} /> 兼容 Schema v1 / v2，全部解析均在浏览器本地完成。
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
