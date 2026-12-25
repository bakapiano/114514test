# maimai DX B50 Video Template

离线纯谱面渲染的舞萌 DX B50 视频生成模板仓库，直接利用 GitHub Actions 免费算力在 2–4 分钟内并行渲染 1080p60 完整 B50 视频（含原曲 + 11 种精准打击音效 + 自动高潮片段截取 + 50 曲开场总览）。

## 使用方式

1. 点击右上角 **Use this template → Create a new repository**（推荐选择 **Public** 仓库以获得无限 Actions 免费时长与 4 vCPU 并发；Private 仓库也可用，每月免费 2,000 分钟）。
2. 替换 `data/b50.json`（或在 **Actions → Render B50 Video → Run workflow** 中传入 `b50_url`）。
3. 等待 5 路并行渲染与无损拼接完成后，在仓库右侧 **Releases** 直接下载 `b50.mp4`。

## 本地调试命令

```bash
npm install
# 渲染单曲测试（默认 B15 #1）
npm run render:clip -- --order 50
# 渲染 5s 开场总览
npm run render:intro
# 渲染全量并合并
npm run render:shard -- --shard 0 --total-shards 1
npm run merge
```

## 开源致谢

- 谱面渲染引擎与打击音效素材来自 [Lxns-Network/maimai-prober-frontend](https://github.com/Lxns-Network/maimai-prober-frontend)（`@lxns-network/maimai-chart-engine`，MIT License）。
- 后续将与 [maimai Score Hub](https://maiscorehub.bakapiano.com) 集成 GitHub OAuth 一键建库与自动触发渲染。
