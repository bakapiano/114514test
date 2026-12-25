import { useState } from "react";
import { Download, FileJson, Globe, Sparkles, Upload } from "lucide-react";
import type { B50Data } from "@shared-types";
import type { StudioAdapter } from "../adapter";
import {
  importFromDivingFish,
  importFromLxns,
  importFromUrl,
  normalizeB50Json,
} from "../importers";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

type ImportTab = "scorehub" | "divingfish" | "lxns" | "json";

export function ImportModal({
  adapter,
  onClose,
  onImported,
  onLoadSample,
}: {
  adapter: StudioAdapter;
  onClose: () => void;
  onImported: (data: B50Data, label: string) => void;
  onLoadSample: () => Promise<void>;
}) {
  const [tab, setTab] = useState<ImportTab>("divingfish");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [importUrl, setImportUrl] = useState("");
  const [dfUsername, setDfUsername] = useState("");
  const [dfQq, setDfQq] = useState("");
  const [dfProxy, setDfProxy] = useState("");
  const [lxFriendCode, setLxFriendCode] = useState("");
  const [lxToken, setLxToken] = useState("");
  const [lxProxy, setLxProxy] = useState("");

  const isDesktop = adapter.kind === "desktop";
  const defaultDfEndpoint = adapter.getDivingFishEndpoint();
  const defaultLxEndpoint = adapter.getLxnsBestsEndpoint();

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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>导入 B50 成绩数据</DialogTitle>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v as ImportTab);
            setError("");
          }}
          className="flex flex-col overflow-hidden"
        >
          <div className="border-b border-border px-5 py-2.5">
            <TabsList>
              <TabsTrigger value="divingfish">水鱼查分器</TabsTrigger>
              <TabsTrigger value="lxns">落雪查分器</TabsTrigger>
              <TabsTrigger value="scorehub">Score Hub / URL</TabsTrigger>
              <TabsTrigger value="json">本地 JSON</TabsTrigger>
            </TabsList>
          </div>

          <div className="flex flex-col gap-3.5 overflow-y-auto px-5 py-4">
            {error && (
              <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {error}
              </div>
            )}

            <TabsContent value="divingfish" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {isDesktop ? (
                  <>
                    <strong className="text-foreground">桌面版国内直连（免 CORS）：</strong>
                    通过本机代理直连水鱼查分器，输入用户名或 QQ 号即可导入。
                  </>
                ) : (
                  <>
                    <strong className="text-foreground">已接入无 CORS 代理：</strong>
                    默认经 <code className="font-mono text-foreground">{defaultDfEndpoint}</code> 转发，输入用户名或 QQ 号即可一键导入。
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">水鱼用户名</label>
                  <Input
                    placeholder="username"
                    value={dfUsername}
                    onChange={(e) => setDfUsername(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">或 QQ 号</label>
                  <Input
                    placeholder="123456789"
                    value={dfQq}
                    onChange={(e) => setDfQq(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground">
                  自定义代理地址（留空使用内置无 CORS 代理）
                </label>
                <Input
                  placeholder={defaultDfEndpoint}
                  value={dfProxy}
                  onChange={(e) => setDfProxy(e.target.value)}
                />
              </div>

              <Button
                variant="default"
                disabled={loading || (!dfUsername.trim() && !dfQq.trim())}
                onClick={() =>
                  runTask(async () => ({
                    data: await importFromDivingFish(
                      { username: dfUsername, qq: dfQq },
                      dfProxy.trim() || defaultDfEndpoint,
                    ),
                    label: "水鱼查分器",
                  }))
                }
              >
                <Download className="h-3.5 w-3.5" />
                {loading ? "导入中..." : "从水鱼导入 B50"}
              </Button>
            </TabsContent>

            <TabsContent value="lxns" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {isDesktop ? (
                  <>
                    <strong className="text-foreground">桌面版国内直连（免 CORS）：</strong>
                    在落雪查分器「账号设置 → 个人 API 密钥」生成密钥填入即可拉取 B50。
                  </>
                ) : (
                  <>
                    <strong className="text-foreground">已接入无 CORS 代理：</strong>
                    默认经 <code className="font-mono text-foreground">{defaultLxEndpoint}</code> 转发{" "}
                    <code className="font-mono text-foreground">X-User-Token</code>（仅用于当前请求，绝不保存）。
                  </>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground">
                  落雪个人 API 密钥 (X-User-Token)
                </label>
                <Input
                  type="password"
                  placeholder="粘贴你的 X-User-Token"
                  value={lxToken}
                  onChange={(e) => setLxToken(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    玩家昵称 / 好友码（展示用）
                  </label>
                  <Input
                    placeholder="可选"
                    value={lxFriendCode}
                    onChange={(e) => setLxFriendCode(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    自定义落雪代理 URL（可选）
                  </label>
                  <Input
                    placeholder={defaultLxEndpoint}
                    value={lxProxy}
                    onChange={(e) => setLxProxy(e.target.value)}
                  />
                </div>
              </div>

              <Button
                variant="default"
                disabled={loading || (!lxToken.trim() && !lxProxy.trim())}
                onClick={() =>
                  runTask(async () => ({
                    data: await importFromLxns({
                      friendCode: lxFriendCode,
                      userToken: lxToken,
                      proxyUrl: lxProxy.trim() || undefined,
                      defaultEndpoint: defaultLxEndpoint,
                    }),
                    label: "落雪查分器",
                  }))
                }
              >
                <Download className="h-3.5 w-3.5" />
                {loading ? "导入中..." : "从落雪导入 B50"}
              </Button>
            </TabsContent>

            <TabsContent value="scorehub" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                支持从 <strong className="text-foreground">maimai Score Hub</strong> 导出的 B50 快照 URL 直接导入（也支持网址参数{" "}
                <code className="font-mono text-foreground">?importUrl=...</code>）。
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground">B50 JSON 快照链接</label>
                <Input
                  placeholder="https://b50.bakapiano.com/api/snapshots/..."
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="default"
                  disabled={loading || !importUrl.trim()}
                  onClick={() =>
                    runTask(async () => ({
                      data: await importFromUrl(importUrl.trim()),
                      label: "远程快照",
                    }))
                  }
                >
                  <Globe className="h-3.5 w-3.5" />
                  {loading ? "拉取中..." : "拉取并导入"}
                </Button>
                <Button
                  variant="secondary"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    await onLoadSample();
                    setLoading(false);
                    onClose();
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  加载内置演示 B50 (16322)
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="json" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                上传此前导出的 <code className="font-mono text-foreground">b50.json</code> 存档文件，恢复全部曲目的高潮片段、评语与皮肤设置。
              </div>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90">
                <Upload className="h-3.5 w-3.5" />
                选择本地 b50.json 文件
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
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
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <FileJson className="h-3.5 w-3.5" />
                兼容 Schema v1 / v2，全部解析均在浏览器本地完成。
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
