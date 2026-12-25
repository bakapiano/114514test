import JSZip from "jszip";
import type { ThemePresetId } from "@shared-types";
import {
  DEFAULT_SKIN_FONT_NUM,
  DEFAULT_SKIN_FONT_SANS,
  getBuiltinSkinManifest,
  normalizeSkinManifest,
} from "@skin-renderer";
import type { SkinDrawableImage, SkinLoadedAssets, SkinManifest } from "@skin-types";

export interface LoadedBrowserSkin {
  manifest: SkinManifest;
  assets: SkinLoadedAssets;
  sourceLabel: string;
  loadedAssetCount: number;
  loadedFonts: string[];
  cleanup: () => void;
}

const MAIGEN_BADGE_CODES = [
  "FC",
  "FCP",
  "AP",
  "APP",
  "FS",
  "FSP",
  "FDX",
  "FDXP",
  "SYNC",
  "STD",
  "DX",
] as const;

const LEVEL_TOKENS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "plus"] as const;

function normalizeZipPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\//, "");
}

function loadImageFromBlob(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片解码失败"));
    };
    img.src = url;
  });
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const builtinSkinCache = new Map<string, { manifest: SkinManifest; assets: SkinLoadedAssets }>();
const builtinSkinInFlight = new Map<
  string,
  Promise<{ manifest: SkinManifest; assets: SkinLoadedAssets }>
>();

/**
 * Loads a built-in skin's `skin.json` and all declared PNG/JPG assets from
 * `${BASE_URL}skins/<skinId>/` (cached in memory per skinId, zero 404s).
 */
export async function loadBuiltinSkinBundle(
  skinId: ThemePresetId | string,
): Promise<{ manifest: SkinManifest; assets: SkinLoadedAssets }> {
  const cached = builtinSkinCache.get(skinId);
  if (cached) return cached;

  const existing = builtinSkinInFlight.get(skinId);
  if (existing) return existing;

  const task = (async () => {
    const basePrefix = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/skins/${encodeURIComponent(skinId)}`;

    let manifest = getBuiltinSkinManifest(skinId);
    try {
      const res = await fetch(`${basePrefix}/skin.json`);
      if (res.ok) {
        const raw = (await res.json()) as Partial<SkinManifest>;
        manifest = normalizeSkinManifest(raw, skinId);
      }
    } catch {
      // fallback to embedded manifest
    }

    const loadRel = async (relPath?: string): Promise<SkinDrawableImage | null> => {
      if (!relPath) return null;
      const clean = normalizeZipPath(relPath);
      return loadImageFromUrl(`${basePrefix}/${clean}`);
    };

    const assets: SkinLoadedAssets = {};

    const [
      bgImage,
      contentFrameImage,
      introBgImage,
      overlayImage,
      cardBgImage,
      commentBgImage,
      jacketFrameImage,
      stageBezelImage,
    ] = await Promise.all([
      loadRel(manifest.background.image),
      loadRel(manifest.background.contentFrameImage),
      loadRel(manifest.background.introBgImage),
      loadRel(manifest.background.overlayImage),
      loadRel(manifest.slots.scoreCard?.bgImage),
      loadRel(manifest.slots.commentBox?.bgImage),
      loadRel(manifest.slots.jacket?.frameImage),
      loadRel(manifest.chartStage.bezelImage),
    ]);

    if (bgImage) assets.bgImage = bgImage;
    if (contentFrameImage) assets.contentFrameImage = contentFrameImage;
    if (introBgImage) assets.introBgImage = introBgImage;
    if (overlayImage) assets.overlayImage = overlayImage;
    if (cardBgImage) assets.cardBgImage = cardBgImage;
    if (commentBgImage) assets.commentBgImage = commentBgImage;
    if (jacketFrameImage) assets.jacketFrameImage = jacketFrameImage;
    if (stageBezelImage) assets.stageBezelImage = stageBezelImage;

    // Load maigen-specific sprite sheets & per-difficulty cards when declared
    const maigen = manifest.maigenCard;
    const parallelLoads: Array<Promise<void>> = [];

    if (maigen?.cardBgByDifficulty) {
      const map: Record<string, SkinDrawableImage> = {};
      for (const [diffKey, relPath] of Object.entries(maigen.cardBgByDifficulty)) {
        parallelLoads.push(
          loadRel(relPath).then((img) => {
            if (img) map[diffKey] = img;
          }),
        );
      }
      assets.cardBgByDifficulty = map;
    }

    if (maigen?.starImages) {
      const map: Record<string, SkinDrawableImage> = {};
      for (const [starKey, relPath] of Object.entries(maigen.starImages)) {
        parallelLoads.push(
          loadRel(relPath).then((img) => {
            if (img) map[starKey] = img;
          }),
        );
      }
      assets.dxStars = map;
    }

    if (maigen?.achievementNumberDir) {
      const dir = normalizeZipPath(maigen.achievementNumberDir).replace(/\/+$/, "");
      const map: Record<string, SkinDrawableImage> = {};
      for (let d = 0; d <= 9; d++) {
        const key = String(d);
        parallelLoads.push(
          loadRel(`${dir}/${key}.png`).then((img) => {
            if (img) map[key] = img;
          }),
        );
      }
      assets.achievementDigits = map;
    }

    if (maigen?.levelNumberDir) {
      const dir = normalizeZipPath(maigen.levelNumberDir).replace(/\/+$/, "");
      const map: Record<string, SkinDrawableImage> = {};
      for (let diff = 0; diff <= 4; diff++) {
        for (const tok of LEVEL_TOKENS) {
          const key = `${diff}/${tok}`;
          parallelLoads.push(
            loadRel(`${dir}/${diff}/${tok}.png`).then((img) => {
              if (img) map[key] = img;
            }),
          );
        }
      }
      assets.levelDigits = map;
    }

    if (manifest.layoutPreset === "maigen") {
      const badgeDir = normalizeZipPath(
        manifest.slots.statusBadges?.imageDir || manifest.slots.rankBadge?.imageDir || "assets/badges/",
      ).replace(/\/+$/, "");
      const badges: Record<string, SkinDrawableImage> = {};
      for (const code of MAIGEN_BADGE_CODES) {
        parallelLoads.push(
          loadRel(`${badgeDir}/${code}.png`).then((img) => {
            if (img) badges[code] = img;
          }),
        );
      }
      assets.badges = badges;
    }

    if (parallelLoads.length > 0) {
      await Promise.all(parallelLoads);
    }

    const result = { manifest, assets };
    builtinSkinCache.set(skinId, result);
    builtinSkinInFlight.delete(skinId);
    return result;
  })();

  builtinSkinInFlight.set(skinId, task);
  return task;
}

let fontCounter = 0;

/**
 * Unpacks a Skin Pack v1 `.zip` directly in the browser via JSZip:
 * - Loads skin.json (root or single top-level directory)
 * - Decodes image layers (bg, contentFrame, introBg, overlay, cardBg, cardBgByDifficulty,
 *   commentBg, jacketFrame, stageBezel, badges/*, achievement/level digits, dx stars) via ObjectURL
 * - Registers custom .ttf / .otf / .woff / .woff2 fonts via FontFace API
 */
export async function loadSkinZipFromBlob(
  blob: Blob,
  fileName: string,
): Promise<LoadedBrowserSkin> {
  const zip = await JSZip.loadAsync(blob);

  // Locate skin.json (either at root or nested inside a single top-level folder)
  let rootPrefix = "";
  let manifestFile = zip.file("skin.json");
  if (!manifestFile) {
    const candidates = zip.file(/(^|\/)skin\.json$/i);
    if (candidates.length === 0) {
      throw new Error("皮肤包缺少 skin.json 文件");
    }
    candidates.sort((a, b) => a.name.length - b.name.length);
    manifestFile = candidates[0];
    const slashIdx = manifestFile.name.lastIndexOf("/");
    rootPrefix = slashIdx >= 0 ? manifestFile.name.slice(0, slashIdx + 1) : "";
  }

  let parsedRaw: Partial<SkinManifest>;
  try {
    parsedRaw = JSON.parse(await manifestFile.async("string")) as Partial<SkinManifest>;
  } catch {
    throw new Error("skin.json JSON 解析失败，请检查语法");
  }

  const manifest = normalizeSkinManifest(parsedRaw);
  const objectUrls: string[] = [];
  const registeredFonts: FontFace[] = [];
  const loadedFonts: string[] = [];
  let loadedAssetCount = 0;

  const findZipEntry = (relPath?: string): JSZip.JSZipObject | null => {
    if (!relPath) return null;
    const clean = normalizeZipPath(relPath);
    const direct = zip.file(`${rootPrefix}${clean}`) ?? zip.file(clean);
    if (direct && !direct.dir) return direct;
    const targetLower = `${rootPrefix}${clean}`.toLowerCase();
    for (const key of Object.keys(zip.files)) {
      if (key.toLowerCase() === targetLower && !zip.files[key].dir) {
        return zip.files[key];
      }
    }
    return null;
  };

  const loadOptionalImage = async (relPath?: string): Promise<SkinDrawableImage | null> => {
    const entry = findZipEntry(relPath);
    if (!entry) return null;
    try {
      const imgBlob = await entry.async("blob");
      const { img, url } = await loadImageFromBlob(imgBlob);
      objectUrls.push(url);
      loadedAssetCount += 1;
      return img;
    } catch {
      return null;
    }
  };

  const assets: SkinLoadedAssets = {};

  const [
    bgImage,
    contentFrameImage,
    introBgImage,
    overlayImage,
    cardBgImage,
    commentBgImage,
    jacketFrameImage,
    stageBezelImage,
  ] = await Promise.all([
    loadOptionalImage(manifest.background.image),
    loadOptionalImage(manifest.background.contentFrameImage),
    loadOptionalImage(manifest.background.introBgImage),
    loadOptionalImage(manifest.background.overlayImage),
    loadOptionalImage(manifest.slots.scoreCard?.bgImage),
    loadOptionalImage(manifest.slots.commentBox?.bgImage),
    loadOptionalImage(manifest.slots.jacket?.frameImage),
    loadOptionalImage(manifest.chartStage.bezelImage),
  ]);

  if (bgImage) assets.bgImage = bgImage;
  if (contentFrameImage) assets.contentFrameImage = contentFrameImage;
  if (introBgImage) assets.introBgImage = introBgImage;
  if (overlayImage) assets.overlayImage = overlayImage;
  if (cardBgImage) assets.cardBgImage = cardBgImage;
  if (commentBgImage) assets.commentBgImage = commentBgImage;
  if (jacketFrameImage) assets.jacketFrameImage = jacketFrameImage;
  if (stageBezelImage) assets.stageBezelImage = stageBezelImage;

  // Load maigen sprite assets from zip when declared
  const extraTasks: Array<Promise<void>> = [];
  const maigen = manifest.maigenCard;
  if (maigen?.cardBgByDifficulty) {
    const map: Record<string, SkinDrawableImage> = {};
    for (const [k, rel] of Object.entries(maigen.cardBgByDifficulty)) {
      extraTasks.push(
        loadOptionalImage(rel).then((img) => {
          if (img) map[k] = img;
        }),
      );
    }
    assets.cardBgByDifficulty = map;
  }
  if (maigen?.starImages) {
    const map: Record<string, SkinDrawableImage> = {};
    for (const [k, rel] of Object.entries(maigen.starImages)) {
      extraTasks.push(
        loadOptionalImage(rel).then((img) => {
          if (img) map[k] = img;
        }),
      );
    }
    assets.dxStars = map;
  }
  if (maigen?.achievementNumberDir) {
    const dir = normalizeZipPath(maigen.achievementNumberDir).replace(/\/+$/, "");
    const map: Record<string, SkinDrawableImage> = {};
    for (let d = 0; d <= 9; d++) {
      const k = String(d);
      extraTasks.push(
        loadOptionalImage(`${dir}/${k}.png`).then((img) => {
          if (img) map[k] = img;
        }),
      );
    }
    assets.achievementDigits = map;
  }
  if (maigen?.levelNumberDir) {
    const dir = normalizeZipPath(maigen.levelNumberDir).replace(/\/+$/, "");
    const map: Record<string, SkinDrawableImage> = {};
    for (let diff = 0; diff <= 4; diff++) {
      for (const tok of LEVEL_TOKENS) {
        const k = `${diff}/${tok}`;
        extraTasks.push(
          loadOptionalImage(`${dir}/${diff}/${tok}.png`).then((img) => {
            if (img) map[k] = img;
          }),
        );
      }
    }
    assets.levelDigits = map;
  }

  // Load badge images from badge imageDir(s)
  const badgeDirs = new Set<string>();
  const rankDir = manifest.slots.rankBadge?.imageDir;
  const statusDir = manifest.slots.statusBadges?.imageDir;
  if (rankDir) badgeDirs.add(normalizeZipPath(rankDir).replace(/\/?$/, "/"));
  if (statusDir) badgeDirs.add(normalizeZipPath(statusDir).replace(/\/?$/, "/"));
  badgeDirs.add("assets/badges/");

  const badges: Record<string, SkinDrawableImage> = {};
  for (const key of Object.keys(zip.files)) {
    const obj = zip.files[key];
    if (obj.dir) continue;
    const rel = key.startsWith(rootPrefix) ? key.slice(rootPrefix.length) : key;
    const normRel = normalizeZipPath(rel);
    const inBadgeDir = Array.from(badgeDirs).some((d) =>
      normRel.toLowerCase().startsWith(d.toLowerCase()),
    );
    if (!inBadgeDir) continue;
    if (!/\.(png|webp|svg|jpe?g)$/i.test(normRel)) continue;

    extraTasks.push(
      (async () => {
        try {
          const bBlob = await obj.async("blob");
          const { img, url } = await loadImageFromBlob(bBlob);
          objectUrls.push(url);
          const baseName = normRel.split("/").pop() || "";
          const code = baseName.replace(/\.[^.]+$/, "").toUpperCase();
          if (code) {
            badges[code] = img;
            loadedAssetCount += 1;
          }
        } catch {
          // ignore broken badge image
        }
      })(),
    );
  }
  await Promise.all(extraTasks);
  if (Object.keys(badges).length > 0) {
    assets.badges = badges;
  }

  // Register custom fonts via FontFace API
  const registerSkinFont = async (
    relPath: string | undefined,
    role: "sans" | "number",
  ): Promise<string | undefined> => {
    const entry = findZipEntry(relPath);
    if (!entry || typeof FontFace === "undefined") return undefined;
    try {
      const buf = await entry.async("arraybuffer");
      const familyName = `B50Skin_${role}_${++fontCounter}`;
      const face = new FontFace(familyName, buf);
      await face.load();
      document.fonts.add(face);
      registeredFonts.push(face);
      loadedFonts.push(`${role}: ${relPath}`);
      loadedAssetCount += 1;
      const fallback = role === "sans" ? DEFAULT_SKIN_FONT_SANS : DEFAULT_SKIN_FONT_NUM;
      return `"${familyName}", ${fallback}`;
    } catch {
      return undefined;
    }
  };

  const [sansFamily, numberFamily] = await Promise.all([
    registerSkinFont(manifest.fonts?.sans, "sans"),
    registerSkinFont(manifest.fonts?.number, "number"),
  ]);
  if (sansFamily || numberFamily) {
    assets.fontFamilies = {
      ...(sansFamily ? { sans: sansFamily } : {}),
      ...(numberFamily ? { number: numberFamily } : {}),
    };
  }

  return {
    manifest,
    assets,
    sourceLabel: fileName,
    loadedAssetCount,
    loadedFonts,
    cleanup: () => {
      for (const u of objectUrls) URL.revokeObjectURL(u);
      for (const f of registeredFonts) {
        try {
          document.fonts.delete(f);
        } catch {
          // ignore
        }
      }
    },
  };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas 导出 PNG 失败"));
    }, "image/png");
  });
}

async function createSampleStageBezelPng(): Promise<Blob> {
  const size = 1000;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 486;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#22d3ee");
  grad.addColorStop(0.5, "#c084fc");
  grad.addColorStop(1, "#fb7185");

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.lineWidth = 10;
  ctx.strokeStyle = grad;
  ctx.shadowColor = "rgba(34, 211, 238, 0.65)";
  ctx.shadowBlur = 18;
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const angle = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
    const x1 = cx + Math.cos(angle) * (outerR - 14);
    const y1 = cy + Math.sin(angle) * (outerR - 14);
    const x2 = cx + Math.cos(angle) * (outerR + 8);
    const y2 = cy + Math.sin(angle) * (outerR + 8);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }
  ctx.restore();
  return canvasToPngBlob(c);
}

async function createSampleFrameOverlayPng(): Promise<Blob> {
  const w = 1920;
  const h = 1080;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "rgba(34, 211, 238, 0.75)");
  grad.addColorStop(0.5, "rgba(192, 132, 252, 0.45)");
  grad.addColorStop(1, "rgba(251, 113, 133, 0.75)");

  ctx.strokeStyle = grad;
  ctx.lineWidth = 4;
  const m = 24;
  const len = 54;

  const drawCorner = (x: number, y: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * len, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * len);
    ctx.stroke();
  };
  drawCorner(m, m, 1, 1);
  drawCorner(w - m, m, -1, 1);
  drawCorner(m, h - m, 1, -1);
  drawCorner(w - m, h - m, -1, -1);

  return canvasToPngBlob(c);
}

async function createSampleJacketFramePng(): Promise<Blob> {
  const s = 264;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, "#38bdf8");
  grad.addColorStop(1, "#f472b6");

  ctx.strokeStyle = grad;
  ctx.lineWidth = 6;
  const r = 24;
  const pad = 8;
  const w = s - pad * 2;
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.arcTo(pad + w, pad, pad + w, pad + w, r);
  ctx.arcTo(pad + w, pad + w, pad, pad + w, r);
  ctx.arcTo(pad, pad + w, pad, pad, r);
  ctx.arcTo(pad, pad, pad + w, pad, r);
  ctx.closePath();
  ctx.stroke();

  return canvasToPngBlob(c);
}

/**
 * Generates a starter `skin-template.zip` that users can download, edit,
 * and drag-and-drop directly back into the Studio for instant 60fps preview!
 */
export async function generateSkinTemplateZip(baseManifest?: SkinManifest): Promise<Blob> {
  const zip = new JSZip();
  const base =
    baseManifest && baseManifest.layoutPreset !== "maigen"
      ? baseManifest
      : getBuiltinSkinManifest("arcade-prism");
  const templateManifest: SkinManifest = {
    ...base,
    schemaVersion: 1,
    id: "my-custom-skin",
    name: "My Custom Skin",
    author: "Your Name",
    version: "1.0.0",
    description: "基于 Skin Pack v1 规范的自定义皮肤模板，可修改配色、坐标、PNG 贴图与字体。",
    background: {
      ...base.background,
      overlayImage: "assets/frame_overlay.png",
    },
    chartStage: {
      ...base.chartStage,
      bezelImage: "assets/stage_bezel.png",
      bezelPadding: 24,
    },
    slots: {
      ...base.slots,
      jacket: {
        ...base.slots.jacket,
        frameImage: "assets/jacket_frame.png",
      },
    },
  };

  zip.file("skin.json", JSON.stringify(templateManifest, null, 2));
  zip.file(
    "README.txt",
    [
      "maimai B50 Video Studio — Skin Pack v1 皮肤包制作指南",
      "====================================================",
      "",
      "1. skin.json：定义 1920x1080 基准坐标、配色、槽位与字体路径（支持 layoutPreset: classic / maigen）。",
      "2. assets/frame_overlay.png：可选 1920x1080 透明顶层边框贴图。",
      "3. assets/stage_bezel.png：可选圆形谱面外圈机台装饰环贴图。",
      "4. assets/jacket_frame.png：可选曲绘装饰相框贴图。",
      "5. assets/card_bg.png：可选分数卡片贴图（在 slots.scoreCard.bgImage 中声明）。",
      "6. assets/badges/：可选自定义评级/状态图标（例如 SSS+.png、AP.png、APP.png、FC.png、FDX.png、DX.png）。",
      "7. assets/fonts/：可选自定义字体（.ttf / .otf），在 fonts.sans / fonts.number 中填写相对路径。",
      "",
      "修改完成后重新打包为 .zip，直接拖入编辑器右侧「皮肤/主题」标签页即可 60fps 实时预览！",
      "导出视频时，网页版会自动上传 24h 临时皮肤包供 GitHub Actions 使用，桌面版则直接本机渲染。",
    ].join("\n"),
  );

  const [bezelPng, overlayPng, jacketFramePng] = await Promise.all([
    createSampleStageBezelPng(),
    createSampleFrameOverlayPng(),
    createSampleJacketFramePng(),
  ]);

  zip.file("assets/stage_bezel.png", bezelPng);
  zip.file("assets/frame_overlay.png", overlayPng);
  zip.file("assets/jacket_frame.png", jacketFramePng);
  zip.folder("assets/badges");
  zip.folder("assets/fonts");

  return zip.generateAsync({ type: "blob" });
}
