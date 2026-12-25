# maimai B50 Video Studio — Desktop Edition (Zero GitHub Dependency)

轻量级桌面 WebView 外壳 + 本机硬件加速离线渲染服务（**无 Electron 200MB 体积膨胀，完全不依赖 GitHub 登录或外网连接**）。

## 核心特性

- **100% 零 GitHub 依赖**：水鱼 / 落雪 / Score Hub 数据导入、谱面/音频/曲绘国内直连缓存、自定义 `.zip` 皮肤包预览、本机多进程渲染全部在本地完成，无需任何 GitHub OAuth 或 PAT。
- **自动探测本机硬件编码器**：启动时通过 FFmpeg 真实 1 帧空跑探针检测本机 GPU 编码器（`h264_nvenc` / `h264_videotoolbox` / `h264_qsv` / `h264_amf`），不可用时自动优雅回退到 `libx264`。
- **零额外依赖的本地桥接服务**：`desktop/server.mjs` 仅使用 Node 22 内置模块，绑定 `127.0.0.1` 回环地址，自动托管 `editor/dist` 并注入 `window.__B50_DESKTOP_API__`。
- **双形态轻量桌面壳**：
  1. **即开即用 Chromeless WebView 启动器**（Windows `Start-B50-Studio.cmd` / `launch-windows.ps1`，macOS `start-mac.command`）：复用系统 Edge / Chrome `--app=` 无边框窗口 + 独立配置目录，零安装包体积。
  2. **Tauri v2 原生桌面打包脚手架**（`desktop/src-tauri/`）：可编译为 ~10 MB 的 Windows `.msi` / `.exe` 与 macOS `.dmg` 安装包。

---

## 环境要求

- **Node.js 22+**（已安装项目根目录依赖 `npm install`）
- **FFmpeg**（位于 `PATH` 中，用于本机视频合成；支持 NVENC / VideoToolbox / QSV / AMF / libx264）
- （可选，仅原生安装包打包时需要）**Rust 1.80+ & Cargo**（用于 `desktop/src-tauri/`）

---

## 快速启动

### 方式 1：Windows 一键启动（推荐）

直接双击 **`desktop/Start-B50-Studio.cmd`**，或在 PowerShell 中运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop/launch-windows.ps1
```

脚本会自动：
1. 检查 `editor/dist`（如未构建则自动执行 `VITE_BASE=/ npm run build`）；
2. 在随机空闲本地端口启动 `desktop/server.mjs`；
3. 自动拉起系统预装的 Edge / Chrome 无边框独立窗口（关闭窗口时自动停止本地服务）。

### 方式 2：macOS 一键启动

首次运行赋予执行权限后双击 **`desktop/start-mac.command`**（或在终端运行）：

```bash
chmod +x desktop/start-mac.command
./desktop/start-mac.command
```

Apple Silicon / Intel Mac 将自动探测并优先启用 `h264_videotoolbox` 硬件编码。

### 方式 3：仅启动本地桥接服务（开发调试）

```bash
node desktop/server.mjs --port 9075
# 浏览器访问 http://127.0.0.1:9075
```

可选参数：
- `--port <N>`（默认 `9075`；传 `0` 使用系统随机空闲端口）
- `--host 127.0.0.1`
- `--editor-dist <path>`（默认 `editor/dist`）
- `--out-dir <path>`（默认 `out/desktop-renders`）
- `--ready-file <path>`（启动就绪后写出 `{ url, port, pid, encoders, recommendedEncoder }` JSON）

---

## Tauri v2 原生桌面打包与 Windows 分发包（`desktop/src-tauri/`）

已提供完整的 Tauri v2 工程脚手架，启动后会自动拉起 `server.mjs` 并将系统原生 WebView2 / WKWebView 导航到本地回环地址：

```bash
cd desktop
npm install
npm run tauri:dev       # 启动原生桌面开发窗口
npm run tauri:build     # 打包轻量原生外壳 (.msi / .exe / .dmg)
npm run build:portable  # 一键构建 100% 自包含 Windows x64 便携版 .zip + 标准向导安装版 setup.exe
```

`npm run build:portable` 会在 `desktop/dist-portable/` 下同时产出两份 **零依赖、免 GitHub** 分发包（自动优先内置 `desktop/.cache/ffmpeg-slim-win64.exe` 5.71 MiB 静态 FFmpeg）：
1. **`maimai-b50-video-studio-win64-portable.zip`**（便携解压即用，视频默认输出至同目录 `output/`）；
2. **`maimai-b50-video-studio-win64-setup.exe`**（标准 Per-User NSIS 安装向导，免 UAC，安装至 `%LOCALAPPDATA%\Programs\maimai B50 Video Studio`，自动创建桌面/开始菜单快捷方式与标准卸载项，视频默认输出至 `%USERPROFILE%\Videos\maimai-b50-video-studio`）。

---

## 本地桥接 API 契约（`/local-api/*`）

`desktop/server.mjs` 在返回 `index.html` 时会自动注入 `window.__B50_DESKTOP_API__ = { baseUrl: "/local-api", version: "1.0.0", githubRequired: false }`，供 `editor/src/adapter.ts` 自动识别桌面模式。

| 方法与路径 | 说明 |
|---|---|
| `GET /local-api/status` | 返回 CPU 核数、FFmpeg 版本、实际可用的硬/软编码器列表、`recommendedEncoder`、`recommendedConcurrency`、`defaultOutputDir`、`githubRequired: false` |
| `POST /local-api/prober/diving-fish` | 零 CORS 本地直连水鱼查分器（请求体 `{ username?, qq?, b50?: true }`） |
| `GET /local-api/prober/lxns/bests` | 零 CORS 本地直连落雪查分器（透传 `X-User-Token` 或 `Authorization` + `?friendCode=`） |
| `GET /local-api/prober/lxns/songs` | 本地磁盘缓存（6h）的落雪曲库列表 |
| `GET /local-api/cover/:musicId` | 本地磁盘缓存（`.cache/covers/`）的国内直连曲绘代理（Lxns → Diving-Fish → Score Hub），带 `Access-Control-Allow-Origin: *` |
| `GET /local-api/skins` | 列出本地内置 `skins/` 皮肤包 |
| `POST /local-api/render` | 启动本机零 GitHub 渲染任务（请求体 `{ b50, skinZipBase64?, encoder?, preset?, concurrency?, outputDir?, outputFileName? }`），返回 `202` 与 `jobId` |
| `GET /local-api/render/:jobId` | 查询渲染任务当前进度、阶段（`intro` / `clips` / `merge` / `done`）、日志与输出文件路径 |
| `GET /local-api/render/:jobId/events` | SSE 实时进度流（`event: progress` / `done` / `error`） |
| `POST /local-api/render/:jobId/cancel` | 取消正在进行的渲染任务并清理全部子进程 |
| `POST /local-api/open-folder` | 在系统文件管理器中打开输出目录或定位成品文件（请求体 `{ path? }`） |
