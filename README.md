# maimai DX B50 Video Studio & Template

离线纯谱面渲染的舞萌 DX B50 视频工作室 + GitHub Actions 并行渲染模板仓库。

- **在线静态编辑器（实时 60fps 谱面预览 + Note 密度波形选段 + 三源导入）**：  
  👉 https://bakapiano.github.io/maimai-b50-video-template/
- **一键创建你的个人渲染仓库**：  
  👉 [Use this template](https://github.com/new?template_name=maimai-b50-video-template&template_owner=bakapiano&name=my-maimai-b50-video&visibility=public)

## 核心特性

- **在线可视化编辑器（GitHub Pages 纯静态）**：
  - 支持 **maimai Score Hub (`?importUrl=`) / 水鱼 / 落雪 / 本地 JSON** 四源导入；
  - 60fps 实时预览 `@lxns-network/maimai-chart-engine` 谱面 + 原曲 + 11 种精准打击音；
  - 可视化 **Note 密度波形条** 拖动选 12 秒片段；
  - 支持单曲心得评语、多页片头/片尾（OP/ED）、3 套主题皮肤、自定义曲单排序/隐藏、浏览器自动草稿保存；
  - 支持下载 `b50.json` 或直接连接 GitHub API 一键建库、触发渲染与拉取成品 Release。
- **GitHub Actions 10 分片 × 多核并行渲染**：
  - 原生支持 `workflow_call`（Reusable Workflow）、`workflow_dispatch`（传 `b50_url`）与 `push data/b50.json`；
  - 自动发布 1080p60 / 720p60 成片 `b50.mp4` 到仓库 **Releases**。

## 本地模式（Local Mode，免 GitHub 本机 GPU/CPU 直出）

克隆仓库并安装依赖后，可直接在本机运行完整工作室（免 GitHub 登录、无 CORS 直连水鱼/落雪/Score Hub、自动探测 NVENC/VideoToolbox/QSV/libx264 硬件编码）：

```bash
# 生产本地模式（http://127.0.0.1:9075，如缺少 editor/dist 会自动构建）
npm run local
npm run local -- --open            # 启动后自动打开浏览器
npm run local -- --port 9080       # 自定义端口

# 本地开发模式（Vite HMR http://127.0.0.1:5173 + /local-api 代理至 :9075）
npm run dev:local
npm run dev:local -- --open
```

## 开源致谢

- 谱面渲染引擎与打击音效素材来自 [Lxns-Network/maimai-prober-frontend](https://github.com/Lxns-Network/maimai-prober-frontend)（`@lxns-network/maimai-chart-engine`，MIT License）。
