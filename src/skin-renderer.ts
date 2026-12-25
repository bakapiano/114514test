import {
  DEFAULT_THEME,
  type B50Data,
  type B50Entry,
  type B50ThemeConfig,
  type B50User,
  type SlideCardConfig,
  type ThemePresetId,
} from "./types";
import type {
  SkinCanvasContext,
  SkinDrawableImage,
  SkinLoadedAssets,
  SkinManifest,
  SkinSlotsConfig,
  SkinStageMetrics,
} from "./skin-types";

export const DEFAULT_SKIN_FONT_SANS =
  '"Inter", "Noto Sans CJK JP", "Noto Sans CJK SC", "Microsoft YaHei", "Yu Gothic UI", "Segoe UI", "DejaVu Sans", sans-serif';

export const DEFAULT_SKIN_FONT_NUM =
  '"Inter", "Segoe UI", "Noto Sans", "DejaVu Sans", "Noto Sans CJK JP", "Microsoft YaHei", sans-serif';

export const BUILTIN_SKIN_IDS: readonly ThemePresetId[] = [
  "dark-neon",
  "frost-glass",
  "arcade-prism",
] as const;

const DEFAULT_DIFF_COLORS: Record<string, string> = {
  "0": "#22c55e",
  "1": "#eab308",
  "2": "#ef4444",
  "3": "#9333ea",
  "4": "#e2e8f0",
};

const DIFF_META_DEFAULTS: Record<number, { label: string; bg: string; text: string; accent: string }> = {
  0: { label: "BASIC", bg: "#22c55e", text: "#ffffff", accent: "#4ade80" },
  1: { label: "ADVANCED", bg: "#eab308", text: "#111827", accent: "#facc15" },
  2: { label: "EXPERT", bg: "#ef4444", text: "#ffffff", accent: "#f87171" },
  3: { label: "MASTER", bg: "#9333ea", text: "#ffffff", accent: "#c084fc" },
  4: { label: "Re:MASTER", bg: "#e2e8f0", text: "#581c87", accent: "#f1f5f9" },
};

const DEFAULT_SLOTS: Required<SkinSlotsConfig> = {
  topBadges: { x: 64, y: 50, visible: true },
  jacket: { x: 64, y: 118, size: 244, radius: 22, visible: true },
  meta: { x: 336, y: 122, width: 508, visible: true },
  title: { x: 64, y: 392, maxWidth: 780, fontSize: 40, visible: true },
  artist: { x: 64, y: 444, maxWidth: 780, fontSize: 22, visible: true },
  scoreCard: { x: 64, y: 496, width: 780, height: 236, radius: 24, visible: true },
  achievement: { x: 96, y: 520, fontSize: 58, visible: true },
  rankBadge: { x: 684, y: 522, width: 132, height: 64, fontSize: 50, imageDir: "assets/badges/", visible: true },
  rating: { x: 96, y: 618, fontSize: 44, visible: true },
  dxScore: { x: 284, y: 618, fontSize: 26, visible: true },
  statusBadges: { x: 816, y: 642, width: 190, height: 38, imageDir: "assets/badges/", visible: true },
  commentBox: { x: 64, y: 756, width: 780, height: 204, fontSize: 22, radius: 18, visible: true },
  footer: { x: 64, y: 1020, maxWidth: 780, fontSize: 21, visible: true },
  progressBar: { visible: true, height: 6 },
};

export const BUILTIN_SKIN_MANIFESTS: Record<ThemePresetId, SkinManifest> = {
  "dark-neon": {
    schemaVersion: 1,
    id: "dark-neon",
    name: "Dark Neon",
    author: "maimai Score Hub",
    version: "1.0.0",
    description: "Classic dark midnight backdrop with vibrant cyan/magenta neon accents.",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#ffffff",
      subText: "rgba(203, 213, 225, 0.92)",
      mutedText: "rgba(148, 163, 184, 0.9)",
      rating: "#fbbf24",
      b15Accent: "#38bdf8",
      b35Accent: "#f472b6",
      cardBg: "rgba(15, 23, 42, 0.78)",
      cardBorder: "rgba(255, 255, 255, 0.14)",
      commentBg: "rgba(15, 23, 42, 0.66)",
      stageRing: "rgba(255, 255, 255, 0.22)",
      difficulties: { ...DEFAULT_DIFF_COLORS },
    },
    background: {
      mode: "jacket-blur",
      blurPx: 30,
      brightness: 0.42,
      saturate: 1.25,
      gradientStops: ["#0b1020", "#111827", "#090d16"],
      vignetteStops: ["rgba(7, 10, 19, 0.85)", "rgba(7, 10, 19, 0.72)", "rgba(7, 10, 19, 0.56)"],
    },
    chartStage: {
      x: 903,
      y: 65,
      size: 950,
      clipCircle: true,
      backdropColor: "rgba(6, 9, 16, 0.82)",
      ringColor: "rgba(255, 255, 255, 0.22)",
      ringWidth: 3,
      bezelImage: "assets/stage_bezel.png",
      bezelPadding: 20,
    },
    slots: { ...DEFAULT_SLOTS },
  },
  "frost-glass": {
    schemaVersion: 1,
    id: "frost-glass",
    name: "Frost Glass",
    author: "maimai Score Hub",
    version: "1.0.0",
    description: "Cool Arctic translucent frost panels with ice-blue and lavender highlights.",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#f8fafc",
      subText: "rgba(226, 232, 240, 0.94)",
      mutedText: "rgba(191, 219, 254, 0.85)",
      rating: "#fde047",
      b15Accent: "#7dd3fc",
      b35Accent: "#c4b5fd",
      cardBg: "rgba(241, 245, 249, 0.14)",
      cardBorder: "rgba(226, 232, 240, 0.34)",
      commentBg: "rgba(241, 245, 249, 0.12)",
      stageRing: "rgba(186, 230, 253, 0.45)",
      difficulties: { ...DEFAULT_DIFF_COLORS },
    },
    background: {
      mode: "jacket-blur",
      blurPx: 34,
      brightness: 0.48,
      saturate: 1.15,
      overlayImage: "assets/frame_overlay.png",
      gradientStops: ["#0f1d35", "#1c2e4a", "#0d1b2a"],
      vignetteStops: ["rgba(14, 29, 52, 0.78)", "rgba(18, 36, 62, 0.64)", "rgba(12, 24, 44, 0.52)"],
    },
    chartStage: {
      x: 903,
      y: 65,
      size: 950,
      clipCircle: true,
      backdropColor: "rgba(8, 16, 30, 0.80)",
      ringColor: "rgba(186, 230, 253, 0.45)",
      ringWidth: 3,
    },
    slots: { ...DEFAULT_SLOTS },
  },
  "arcade-prism": {
    schemaVersion: 1,
    id: "arcade-prism",
    name: "Arcade PRiSM",
    author: "maimai Score Hub",
    version: "1.0.0",
    description: "PRiSM-inspired neon purple arcade cabinet bezel & prism frame overlay.",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#ffffff",
      subText: "rgba(243, 232, 255, 0.92)",
      mutedText: "rgba(216, 180, 254, 0.85)",
      rating: "#fbbf24",
      b15Accent: "#22d3ee",
      b35Accent: "#fb7185",
      cardBg: "rgba(30, 18, 56, 0.80)",
      cardBorder: "rgba(244, 114, 182, 0.38)",
      commentBg: "rgba(30, 18, 56, 0.68)",
      stageRing: "rgba(244, 114, 182, 0.42)",
      difficulties: { ...DEFAULT_DIFF_COLORS },
    },
    background: {
      mode: "jacket-blur",
      blurPx: 28,
      brightness: 0.44,
      saturate: 1.3,
      overlayImage: "assets/frame_overlay.png",
      gradientStops: ["#1a0b2e", "#24113d", "#0c1433"],
      vignetteStops: ["rgba(24, 10, 44, 0.84)", "rgba(18, 16, 48, 0.70)", "rgba(10, 18, 42, 0.58)"],
    },
    chartStage: {
      x: 903,
      y: 65,
      size: 950,
      clipCircle: true,
      backdropColor: "rgba(10, 6, 24, 0.84)",
      ringColor: "rgba(244, 114, 182, 0.42)",
      ringWidth: 3,
      bezelImage: "assets/stage_bezel.png",
      bezelPadding: 24,
    },
    slots: {
      ...DEFAULT_SLOTS,
      jacket: {
        ...DEFAULT_SLOTS.jacket,
        frameImage: "assets/jacket_frame.png",
      },
    },
  },
};

export function getBuiltinSkinManifest(preset?: string): SkinManifest {
  if (preset && preset in BUILTIN_SKIN_MANIFESTS) {
    return BUILTIN_SKIN_MANIFESTS[preset as ThemePresetId];
  }
  return BUILTIN_SKIN_MANIFESTS["dark-neon"];
}

export function normalizeSkinManifest(
  raw: Partial<SkinManifest> | null | undefined,
  fallbackPreset: string = "dark-neon",
): SkinManifest {
  const base = getBuiltinSkinManifest(fallbackPreset);
  if (!raw || typeof raw !== "object") return base;

  const mergedSlots: SkinSlotsConfig = {
    topBadges: { ...DEFAULT_SLOTS.topBadges, ...(raw.slots?.topBadges ?? {}) },
    jacket: { ...DEFAULT_SLOTS.jacket, ...(raw.slots?.jacket ?? {}) },
    meta: { ...DEFAULT_SLOTS.meta, ...(raw.slots?.meta ?? {}) },
    title: { ...DEFAULT_SLOTS.title, ...(raw.slots?.title ?? {}) },
    artist: { ...DEFAULT_SLOTS.artist, ...(raw.slots?.artist ?? {}) },
    scoreCard: { ...DEFAULT_SLOTS.scoreCard, ...(raw.slots?.scoreCard ?? {}) },
    achievement: { ...DEFAULT_SLOTS.achievement, ...(raw.slots?.achievement ?? {}) },
    rankBadge: { ...DEFAULT_SLOTS.rankBadge, ...(raw.slots?.rankBadge ?? {}) },
    rating: { ...DEFAULT_SLOTS.rating, ...(raw.slots?.rating ?? {}) },
    dxScore: { ...DEFAULT_SLOTS.dxScore, ...(raw.slots?.dxScore ?? {}) },
    statusBadges: { ...DEFAULT_SLOTS.statusBadges, ...(raw.slots?.statusBadges ?? {}) },
    commentBox: { ...DEFAULT_SLOTS.commentBox, ...(raw.slots?.commentBox ?? {}) },
    footer: { ...DEFAULT_SLOTS.footer, ...(raw.slots?.footer ?? {}) },
    progressBar: { ...DEFAULT_SLOTS.progressBar, ...(raw.slots?.progressBar ?? {}) },
  };

  return {
    schemaVersion: 1,
    id: raw.id || base.id,
    name: raw.name || raw.id || base.name,
    author: raw.author ?? base.author,
    version: raw.version ?? base.version,
    description: raw.description ?? base.description,
    baseWidth: typeof raw.baseWidth === "number" && raw.baseWidth > 0 ? raw.baseWidth : 1920,
    baseHeight: typeof raw.baseHeight === "number" && raw.baseHeight > 0 ? raw.baseHeight : 1080,
    fonts: raw.fonts ? { ...raw.fonts } : undefined,
    colors: {
      ...base.colors,
      ...(raw.colors ?? {}),
      difficulties: {
        ...DEFAULT_DIFF_COLORS,
        ...(base.colors.difficulties ?? {}),
        ...(raw.colors?.difficulties ?? {}),
      },
    },
    background: {
      ...base.background,
      ...(raw.background ?? {}),
      mode: raw.background?.mode ?? base.background.mode,
    },
    chartStage: {
      ...base.chartStage,
      ...(raw.chartStage ?? {}),
    },
    slots: mergedSlots,
  };
}

function isDrawableReady(img: SkinDrawableImage | null | undefined): img is SkinDrawableImage {
  if (!img) return false;
  if (img.complete === false) return false;
  const w = img.naturalWidth ?? img.width;
  const h = img.naturalHeight ?? img.height;
  return w > 0 && h > 0;
}

function getImageSize(img: SkinDrawableImage): { w: number; h: number } {
  return {
    w: img.naturalWidth && img.naturalWidth > 0 ? img.naturalWidth : img.width,
    h: img.naturalHeight && img.naturalHeight > 0 ? img.naturalHeight : img.height,
  };
}

function resolveFonts(manifest: SkinManifest, assets?: SkinLoadedAssets): { sans: string; num: string } {
  const sans =
    assets?.fontFamilies?.sans ||
    manifest.fonts?.sansFamily ||
    DEFAULT_SKIN_FONT_SANS;
  const num =
    assets?.fontFamilies?.number ||
    manifest.fonts?.numberFamily ||
    DEFAULT_SKIN_FONT_NUM;
  return { sans, num };
}

function resolveDiffMeta(chartIndex: number, manifest: SkinManifest): {
  label: string;
  bg: string;
  text: string;
  accent: string;
} {
  const base = DIFF_META_DEFAULTS[chartIndex] ?? DIFF_META_DEFAULTS[3];
  const customBg = manifest.colors.difficulties?.[String(chartIndex)];
  return {
    label: base.label,
    bg: customBg || base.bg,
    text: base.text,
    accent: customBg || base.accent,
  };
}

function getRankInfo(achievement: number): { label: string; color: string } {
  if (achievement >= 1_005_000) return { label: "SSS+", color: "#fbbf24" };
  if (achievement >= 1_000_000) return { label: "SSS", color: "#fde047" };
  if (achievement >= 995_000) return { label: "SS+", color: "#fb923c" };
  if (achievement >= 990_000) return { label: "SS", color: "#fdba74" };
  if (achievement >= 980_000) return { label: "S+", color: "#f87171" };
  if (achievement >= 970_000) return { label: "S", color: "#fca5a5" };
  if (achievement >= 940_000) return { label: "AAA", color: "#c084fc" };
  if (achievement >= 900_000) return { label: "AA", color: "#a78bfa" };
  return { label: "A", color: "#94a3b8" };
}

function getDxStars(dxScore: number | null, dxScoreMax: number | null): number {
  if (!dxScore || !dxScoreMax || dxScoreMax <= 0) return 0;
  const ratio = dxScore / dxScoreMax;
  if (ratio >= 0.97) return 5;
  if (ratio >= 0.95) return 4;
  if (ratio >= 0.93) return 3;
  if (ratio >= 0.9) return 2;
  if (ratio >= 0.85) return 1;
  return 0;
}

function formatFcBadge(fc: string | null): { text: string; bg: string } | null {
  switch (fc) {
    case "app":
      return { text: "AP+", bg: "#f59e0b" };
    case "ap":
      return { text: "AP", bg: "#f97316" };
    case "fcp":
      return { text: "FC+", bg: "#10b981" };
    case "fc":
      return { text: "FC", bg: "#22c55e" };
    default:
      return null;
  }
}

function formatFsBadge(fs: string | null): { text: string; bg: string } | null {
  switch (fs) {
    case "fsdp":
      return { text: "FDX+", bg: "#f59e0b" };
    case "fsd":
      return { text: "FDX", bg: "#eab308" };
    case "fsp":
      return { text: "FS+", bg: "#3b82f6" };
    case "fs":
      return { text: "FS", bg: "#60a5fa" };
    case "sync":
      return { text: "SYNC", bg: "#64748b" };
    default:
      return null;
  }
}

function lookupBadgeImage(assets: SkinLoadedAssets | undefined, code: string): SkinDrawableImage | null {
  const badges = assets?.badges;
  if (!badges) return null;
  const upper = code.toUpperCase();
  const candidates = [
    upper,
    upper.replace("+", "P"),
    upper.replace("+", "_PLUS"),
    code,
  ];
  for (const key of candidates) {
    const img = badges[key];
    if (isDrawableReady(img)) return img;
  }
  return null;
}

function roundRectPath(
  ctx: SkinCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawTruncatedText(
  ctx: SkinCanvasContext,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
): void {
  if (!text) return;
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let s = text;
  while (s.length > 1 && ctx.measureText(s + "…").width > maxWidth) {
    s = s.slice(0, -1);
  }
  ctx.fillText(s + "…", x, y);
}

function wrapTextLines(
  ctx: SkinCanvasContext,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r/g, "").split("\n");
  for (const para of paragraphs) {
    if (lines.length >= maxLines) break;
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const ch of Array.from(para)) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = next;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    }
  }
  return lines.slice(0, maxLines);
}

function drawCoverImage(
  ctx: SkinCanvasContext,
  img: SkinDrawableImage,
  targetW: number,
  targetH: number,
  bleed = 1.0,
): void {
  const { w, h } = getImageSize(img);
  if (w <= 0 || h <= 0) return;
  const s = Math.max(targetW / w, targetH / h) * bleed;
  const dw = w * s;
  const dh = h * s;
  ctx.drawImage(img, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
}

function drawImageContained(
  ctx: SkinCanvasContext,
  img: SkinDrawableImage,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  align: "left" | "center" | "right" = "center",
): number {
  const { w, h } = getImageSize(img);
  if (w <= 0 || h <= 0) return 0;
  const s = Math.min(boxW / w, boxH / h);
  const dw = w * s;
  const dh = h * s;
  let dx = x + (boxW - dw) / 2;
  if (align === "left") dx = x;
  else if (align === "right") dx = x + boxW - dw;
  const dy = y + (boxH - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
  return dw;
}

export function getSkinStageMetrics(
  manifest: SkinManifest,
  width: number,
  height: number,
  section: "b15" | "b35" = "b15",
  theme?: B50ThemeConfig,
): SkinStageMetrics {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const baseWidth = manifest.baseWidth || 1920;
  const baseHeight = manifest.baseHeight || 1080;
  const scaleX = width / baseWidth;
  const scaleY = height / baseHeight;
  const uniformScale = Math.min(scaleX, scaleY);

  const stage = manifest.chartStage;
  const chartSize = Math.round(stage.size * uniformScale);
  const chartX = Math.round(stage.x * scaleX);
  const chartY = Math.round(stage.y * scaleY);

  const accentColor =
    t.accentColor && t.accentColor.trim()
      ? t.accentColor.trim()
      : section === "b15"
        ? manifest.colors.b15Accent
        : manifest.colors.b35Accent;

  const stageRingColor = stage.ringColor || manifest.colors.stageRing || "rgba(255, 255, 255, 0.22)";

  return {
    width,
    height,
    baseWidth,
    baseHeight,
    scaleX,
    scaleY,
    chartX,
    chartY,
    chartSize,
    clipCircle: stage.clipCircle !== false,
    stageRingColor,
    accentColor,
  };
}

export interface RenderClipBackdropParams {
  entry: B50Entry;
  user: B50User;
  orderIndex: number;
  totalCount: number;
  coverImg: SkinDrawableImage | null;
  width: number;
  height: number;
  manifest: SkinManifest;
  assets?: SkinLoadedAssets;
  theme?: B50ThemeConfig;
}

/**
 * Renders the static 1920x1080-scaled backdrop + left score panel + comment box + footer.
 * Safe to call identically from browser CanvasRenderingContext2D and Node @napi-rs/canvas SKRSContext2D.
 */
export function renderClipBackdrop(ctx: SkinCanvasContext, params: RenderClipBackdropParams): SkinStageMetrics {
  const { entry, user, orderIndex, totalCount, coverImg, width, height, manifest, assets } = params;
  const t = { ...DEFAULT_THEME, ...(params.theme ?? {}) };
  const metrics = getSkinStageMetrics(manifest, width, height, entry.section, t);
  const baseW = metrics.baseWidth;
  const baseH = metrics.baseHeight;
  const fonts = resolveFonts(manifest, assets);
  const slots = manifest.slots;
  const colors = manifest.colors;

  const cardBg = slots.scoreCard?.bgColor || colors.cardBg || "rgba(15, 23, 42, 0.78)";
  const cardBorder = slots.scoreCard?.borderColor || colors.cardBorder || "rgba(255, 255, 255, 0.14)";
  const commentBg = slots.commentBox?.bgColor || colors.commentBg || "rgba(15, 23, 42, 0.66)";
  const commentBorder = slots.commentBox?.borderColor || cardBorder;

  ctx.save();
  ctx.scale(metrics.scaleX, metrics.scaleY);

  // 1. Background layer (gradient / image / jacket-blur)
  const bgStops = manifest.background.gradientStops ?? ["#0b1020", "#111827", "#090d16"];
  const bgGrad = ctx.createLinearGradient(0, 0, baseW, baseH);
  bgGrad.addColorStop(0, bgStops[0]);
  bgGrad.addColorStop(0.5, bgStops[1]);
  bgGrad.addColorStop(1, bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, baseW, baseH);

  const bgMode = manifest.background.mode ?? "jacket-blur";
  const blurPx = manifest.background.blurPx ?? 30;
  const brightness = manifest.background.brightness ?? 0.42;
  const saturate = manifest.background.saturate ?? 1.25;

  if (bgMode === "image" && isDrawableReady(assets?.bgImage)) {
    ctx.save();
    if (blurPx > 0 || brightness !== 1 || saturate !== 1) {
      ctx.filter = `blur(${Math.max(0, Math.round(blurPx))}px) brightness(${brightness}) saturate(${saturate})`;
    }
    drawCoverImage(ctx, assets.bgImage, baseW, baseH, blurPx > 0 ? 1.06 : 1.0);
    ctx.restore();
  } else if (bgMode === "jacket-blur") {
    const sourceImg = isDrawableReady(coverImg)
      ? coverImg
      : isDrawableReady(assets?.bgImage)
        ? assets.bgImage
        : null;
    if (sourceImg) {
      ctx.save();
      ctx.filter = `blur(${Math.max(0, Math.round(blurPx))}px) brightness(${brightness}) saturate(${saturate})`;
      drawCoverImage(ctx, sourceImg, baseW, baseH, 1.12);
      ctx.restore();
    }
  }

  // Vignette gradient
  const vigStops = manifest.background.vignetteStops ?? [
    "rgba(7, 10, 19, 0.85)",
    "rgba(7, 10, 19, 0.72)",
    "rgba(7, 10, 19, 0.56)",
  ];
  const vignette = ctx.createLinearGradient(0, 0, baseW, 0);
  vignette.addColorStop(0, vigStops[0]);
  vignette.addColorStop(0.48, vigStops[1]);
  vignette.addColorStop(1, vigStops[2]);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, baseW, baseH);

  // 2. Circular dark stage backdrop behind right-side chart
  const stage = manifest.chartStage;
  const stageCx = stage.x + stage.size / 2;
  const stageCy = stage.y + stage.size / 2;
  const stageR = stage.size * 0.495;
  ctx.save();
  ctx.beginPath();
  if (stage.clipCircle !== false) {
    ctx.arc(stageCx, stageCy, stageR, 0, Math.PI * 2);
  } else {
    ctx.rect(stage.x, stage.y, stage.size, stage.size);
  }
  ctx.fillStyle = stage.backdropColor || "rgba(6, 9, 16, 0.82)";
  ctx.fill();
  ctx.restore();

  const diff = resolveDiffMeta(entry.chartIndex, manifest);
  const rankInfo = getRankInfo(entry.achievement);
  const sectionLabel = entry.section === "b15" ? "NEW B15" : "OLD B35";
  const hasComment = Boolean(entry.comment && entry.comment.trim());

  // 3. Top badge pills
  const topSlot = { ...DEFAULT_SLOTS.topBadges, ...(slots.topBadges ?? {}) };
  if (topSlot.visible !== false) {
    ctx.save();
    const drawPill = (
      x: number,
      y: number,
      text: string,
      bg: string,
      fg: string,
      fontSize: number,
      padH = 16,
    ): number => {
      ctx.font = `700 ${fontSize}px ${fonts.num}`;
      const tw = ctx.measureText(text).width;
      const pw = tw + padH * 2;
      const ph = fontSize + 18;
      roundRectPath(ctx, x, y, pw, ph, 10);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + padH, y + ph / 2 + 1);
      return x + pw + 12;
    };

    let pillX = topSlot.x ?? 64;
    const pillY = topSlot.y ?? 50;
    pillX = drawPill(pillX, pillY, `${sectionLabel}  #${entry.rank}`, metrics.accentColor, "#090d16", 24, 18);

    const chartTypeCode = entry.type === "dx" ? "DX" : "STD";
    const chartTypeBadgeImg = lookupBadgeImage(assets, chartTypeCode);
    if (chartTypeBadgeImg) {
      const drawnW = drawImageContained(ctx, chartTypeBadgeImg, pillX, pillY, 96, 40, "left");
      pillX += Math.max(drawnW, 44) + 12;
    } else {
      pillX = drawPill(
        pillX,
        pillY,
        chartTypeCode,
        entry.type === "dx" ? "#fb923c" : "#3b82f6",
        "#ffffff",
        22,
        14,
      );
    }

    drawPill(pillX, pillY, `${diff.label} ${entry.detailLevel.toFixed(1)}`, diff.bg, diff.text, 22, 16);
    ctx.restore();
  }

  // 4. Jacket card + optional jacket_frame.png
  const jacketSlot = { ...DEFAULT_SLOTS.jacket, ...(slots.jacket ?? {}) };
  const jacketX = jacketSlot.x ?? 64;
  const jacketY = jacketSlot.y ?? 118;
  const jacketSize = jacketSlot.size ?? 244;
  const jacketRadius = jacketSlot.radius ?? 22;

  if (jacketSlot.visible !== false) {
    ctx.save();
    roundRectPath(ctx, jacketX, jacketY, jacketSize, jacketSize, jacketRadius);
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = "#1e293b";
    ctx.fill();
    ctx.restore();

    if (isDrawableReady(coverImg)) {
      ctx.save();
      roundRectPath(ctx, jacketX, jacketY, jacketSize, jacketSize, jacketRadius);
      ctx.clip();
      ctx.drawImage(coverImg, jacketX, jacketY, jacketSize, jacketSize);
      ctx.restore();
    }

    if (isDrawableReady(assets?.jacketFrameImage)) {
      const framePad = 10;
      ctx.save();
      ctx.drawImage(
        assets.jacketFrameImage,
        jacketX - framePad,
        jacketY - framePad,
        jacketSize + framePad * 2,
        jacketSize + framePad * 2,
      );
      ctx.restore();
    } else {
      ctx.save();
      roundRectPath(ctx, jacketX, jacketY, jacketSize, jacketSize, jacketRadius);
      ctx.lineWidth = 3;
      ctx.strokeStyle = diff.accent;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. Metadata column
  const metaSlot = { ...DEFAULT_SLOTS.meta, ...(slots.meta ?? {}) };
  if (metaSlot.visible !== false) {
    const metaX = metaSlot.x ?? jacketX + jacketSize + 28;
    const metaY = metaSlot.y ?? jacketY + 4;
    const metaW = metaSlot.width ?? 508;
    ctx.save();
    ctx.textBaseline = "top";
    const rowStep = 60;
    const drawMetaRow = (label: string, val: string, rowIdx: number) => {
      const ry = metaY + rowIdx * rowStep;
      ctx.font = `600 16px ${fonts.sans}`;
      ctx.fillStyle = colors.mutedText;
      ctx.fillText(label, metaX, ry);
      ctx.font = `600 21px ${fonts.sans}`;
      ctx.fillStyle = colors.title;
      drawTruncatedText(ctx, val || "—", metaX, ry + 21, metaW);
    };
    let rowIdx = 0;
    drawMetaRow("VERSION", entry.version, rowIdx++);
    drawMetaRow("BPM", `${entry.bpm}`, rowIdx++);
    if (t.showCharter !== false) {
      drawMetaRow("NOTES DESIGNER", entry.charter, rowIdx++);
    }
    drawMetaRow("CHART ID", `#${entry.musicId}`, rowIdx++);
    ctx.restore();
  }

  // 6. Song Title & Artist
  const titleSlot = { ...DEFAULT_SLOTS.title, ...(slots.title ?? {}) };
  if (titleSlot.visible !== false) {
    ctx.save();
    ctx.textBaseline = "top";
    ctx.font = `700 ${titleSlot.fontSize ?? 40}px ${fonts.sans}`;
    ctx.fillStyle = titleSlot.color || colors.title;
    drawTruncatedText(ctx, entry.title, titleSlot.x ?? 64, titleSlot.y ?? 392, titleSlot.maxWidth ?? 780);
    ctx.restore();
  }

  const artistSlot = { ...DEFAULT_SLOTS.artist, ...(slots.artist ?? {}) };
  if (artistSlot.visible !== false) {
    ctx.save();
    ctx.textBaseline = "top";
    ctx.font = `500 ${artistSlot.fontSize ?? 22}px ${fonts.sans}`;
    ctx.fillStyle = artistSlot.color || colors.subText;
    drawTruncatedText(ctx, entry.artist, artistSlot.x ?? 64, artistSlot.y ?? 444, artistSlot.maxWidth ?? 780);
    ctx.restore();
  }

  // 7. Score Card
  const cardSlot = { ...DEFAULT_SLOTS.scoreCard, ...(slots.scoreCard ?? {}) };
  const cardX = cardSlot.x ?? 64;
  const cardY = cardSlot.y ?? 496;
  const cardW = cardSlot.width ?? 780;
  const cardH = cardSlot.height ?? 236;
  const cardRadius = cardSlot.radius ?? 24;

  if (cardSlot.visible !== false) {
    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
    if (isDrawableReady(assets?.cardBgImage)) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(assets.cardBgImage, cardX, cardY, cardW, cardH);
      ctx.restore();
    } else {
      ctx.fillStyle = cardBg;
      ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = cardBorder;
    ctx.stroke();

    // Difficulty color accent strip on left edge
    roundRectPath(ctx, cardX, cardY, 8, cardH, 4);
    ctx.fillStyle = diff.bg;
    ctx.fill();

    // Achievement score
    const achSlot = { ...DEFAULT_SLOTS.achievement, ...(slots.achievement ?? {}) };
    if (achSlot.visible !== false) {
      ctx.textBaseline = "top";
      const scoreText = entry.score || `${(entry.achievement / 10000).toFixed(4)}%`;
      ctx.font = `800 ${achSlot.fontSize ?? 58}px ${fonts.num}`;
      ctx.fillStyle = achSlot.color || colors.title;
      ctx.fillText(scoreText, achSlot.x ?? cardX + 32, achSlot.y ?? cardY + 24);
    }

    // Rank badge (custom image with vector fallback)
    const rankSlot = { ...DEFAULT_SLOTS.rankBadge, ...(slots.rankBadge ?? {}) };
    if (rankSlot.visible !== false) {
      const rankBadgeImg = lookupBadgeImage(assets, rankInfo.label);
      const rbW = rankSlot.width ?? 132;
      const rbH = rankSlot.height ?? 64;
      const rbX = rankSlot.x ?? cardX + cardW - 28 - rbW;
      const rbY = rankSlot.y ?? cardY + 26;
      if (rankBadgeImg) {
        drawImageContained(ctx, rankBadgeImg, rbX, rbY, rbW, rbH, "right");
      } else {
        ctx.textBaseline = "top";
        ctx.font = `900 ${rankSlot.fontSize ?? 50}px ${fonts.num}`;
        ctx.fillStyle = rankInfo.color;
        const rw = ctx.measureText(rankInfo.label).width;
        ctx.fillText(rankInfo.label, rbX + rbW - rw, rbY + 4);
      }
    }

    // Card divider
    const divY = cardY + 102;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(cardX + 32, divY, cardW - 60, 2);

    // Single Rating
    const ratingSlot = { ...DEFAULT_SLOTS.rating, ...(slots.rating ?? {}) };
    if (ratingSlot.visible !== false) {
      const rx = ratingSlot.x ?? cardX + 32;
      const ry = ratingSlot.y ?? cardY + 122;
      ctx.textBaseline = "top";
      ctx.font = `600 16px ${fonts.num}`;
      ctx.fillStyle = colors.mutedText;
      ctx.fillText("SINGLE RATING", rx, ry);
      ctx.font = `800 ${ratingSlot.fontSize ?? 44}px ${fonts.num}`;
      ctx.fillStyle = ratingSlot.color || colors.rating || "#fbbf24";
      ctx.fillText(String(entry.rating), rx, ry + 22);
    }

    // DX Score + Stars
    const dxSlot = { ...DEFAULT_SLOTS.dxScore, ...(slots.dxScore ?? {}) };
    if (t.showDxScore !== false && dxSlot.visible !== false) {
      const dxX = dxSlot.x ?? cardX + 220;
      const dxY = dxSlot.y ?? cardY + 122;
      ctx.textBaseline = "top";
      ctx.font = `600 16px ${fonts.num}`;
      ctx.fillStyle = colors.mutedText;
      ctx.fillText("DX SCORE", dxX, dxY);
      const dxText =
        entry.dxScore != null && entry.dxScoreMax != null
          ? `${entry.dxScore} / ${entry.dxScoreMax}`
          : entry.dxScore != null
            ? String(entry.dxScore)
            : "—";
      ctx.font = `700 ${dxSlot.fontSize ?? 26}px ${fonts.num}`;
      ctx.fillStyle = dxSlot.color || colors.title;
      ctx.fillText(dxText, dxX, dxY + 25);

      const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
      if (stars > 0) {
        ctx.font = `700 20px ${fonts.sans}`;
        ctx.fillStyle = stars >= 5 ? "#fbbf24" : stars >= 3 ? "#fb923c" : "#4ade80";
        ctx.fillText("★".repeat(stars) + "☆".repeat(5 - stars), dxX, dxY + 58);
      }
    }

    // Status Badges (FS / FC) — custom image with crisp vector fallback
    const statusSlot = { ...DEFAULT_SLOTS.statusBadges, ...(slots.statusBadges ?? {}) };
    if (statusSlot.visible !== false) {
      let badgeRightX = statusSlot.x ?? cardX + cardW - 28;
      const badgeTopY = statusSlot.y ?? cardY + 146;
      const badgeH = statusSlot.height ?? 38;
      const fcBadge = formatFcBadge(entry.fc);
      const fsBadge = formatFsBadge(entry.fs);

      for (const badge of [fsBadge, fcBadge]) {
        if (!badge) continue;
        const customImg = lookupBadgeImage(assets, badge.text);
        if (customImg) {
          const maxSlotW = 92;
          const drawnW = drawImageContained(
            ctx,
            customImg,
            badgeRightX - maxSlotW,
            badgeTopY,
            maxSlotW,
            badgeH,
            "right",
          );
          badgeRightX -= Math.max(drawnW, 40) + 10;
        } else {
          ctx.font = `800 21px ${fonts.num}`;
          const bw = ctx.measureText(badge.text).width + 24;
          badgeRightX -= bw;
          roundRectPath(ctx, badgeRightX, badgeTopY, bw, badgeH, 10);
          ctx.fillStyle = badge.bg;
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.textBaseline = "middle";
          ctx.fillText(badge.text, badgeRightX + 12, badgeTopY + badgeH / 2 + 1);
          badgeRightX -= 10;
          ctx.textBaseline = "top";
        }
      }
    }

    ctx.restore();
  }

  // 8. Optional Wrapped Multi-Line Comment Box
  const commentSlot = { ...DEFAULT_SLOTS.commentBox, ...(slots.commentBox ?? {}) };
  if (hasComment && entry.comment && commentSlot.visible !== false) {
    const cX = commentSlot.x ?? 64;
    const cY = commentSlot.y ?? 756;
    const cW = commentSlot.width ?? 780;
    const cH = commentSlot.height ?? 204;
    const cRadius = commentSlot.radius ?? 18;
    const requestedSize = t.commentFontSize ?? commentSlot.fontSize ?? 22;
    const commentFontSize = Math.max(16, Math.min(30, requestedSize));

    ctx.save();
    roundRectPath(ctx, cX, cY, cW, cH, cRadius);
    if (isDrawableReady(assets?.commentBgImage)) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(assets.commentBgImage, cX, cY, cW, cH);
      ctx.restore();
    } else {
      ctx.fillStyle = commentBg;
      ctx.fill();
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = commentBorder;
    ctx.stroke();

    // Accent left quote bar
    roundRectPath(ctx, cX + 16, cY + 16, 4, Math.max(16, cH - 32), 2);
    ctx.fillStyle = metrics.accentColor;
    ctx.fill();

    ctx.textBaseline = "top";
    ctx.font = `500 ${commentFontSize}px ${fonts.sans}`;
    ctx.fillStyle = commentSlot.color || colors.subText;
    const lineH = commentFontSize + 9;
    const maxLines = Math.max(1, Math.floor((cH - 30) / lineH));
    const lines = wrapTextLines(ctx, entry.comment.trim(), cW - 58, maxLines);
    lines.forEach((line, i) => {
      ctx.fillText(line, cX + 34, cY + 18 + i * lineH);
    });
    ctx.restore();
  }

  // 9. Footer watermark
  const footerSlot = { ...DEFAULT_SLOTS.footer, ...(slots.footer ?? {}) };
  if (footerSlot.visible !== false) {
    const fX = footerSlot.x ?? 64;
    const fY = footerSlot.y ?? 1020;
    const fW = footerSlot.maxWidth ?? 780;
    const fSize = footerSlot.fontSize ?? 21;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.font = `700 ${fSize}px ${fonts.sans}`;
    ctx.fillStyle = footerSlot.color || colors.subText;
    const seqLabel = `${orderIndex} / ${totalCount}`;
    ctx.font = `700 ${fSize}px ${fonts.num}`;
    const seqW = ctx.measureText(seqLabel).width;

    ctx.font = `700 ${fSize}px ${fonts.sans}`;
    drawTruncatedText(
      ctx,
      `${user.displayName}   ·   Rating ${user.rating}   (B35 ${user.b35Sum} + B15 ${user.b15Sum})`,
      fX,
      fY,
      Math.max(120, fW - seqW - 24),
    );

    ctx.font = `700 ${fSize}px ${fonts.num}`;
    ctx.fillStyle = colors.mutedText;
    ctx.fillText(seqLabel, fX + fW - seqW, fY);
    ctx.restore();
  }

  ctx.restore();
  return metrics;
}

export interface RenderClipForegroundParams {
  manifest: SkinManifest;
  assets?: SkinLoadedAssets;
  width: number;
  height: number;
  progress: number;
  section?: "b15" | "b35";
  theme?: B50ThemeConfig;
  drawStageRing?: boolean;
}

/**
 * Per-frame foreground overlays drawn AFTER compositing the live chart canvas:
 * 1. Chart stage ring stroke (vector)
 * 2. Optional stage_bezel.png around the circular chart stage
 * 3. Optional frame_overlay.png across the 1920x1080 base frame
 * 4. Optional progress bar
 */
export function renderClipForeground(ctx: SkinCanvasContext, params: RenderClipForegroundParams): void {
  const { manifest, assets, width, height, progress, section = "b15", theme, drawStageRing = true } = params;
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const metrics = getSkinStageMetrics(manifest, width, height, section, t);
  const baseW = metrics.baseWidth;
  const baseH = metrics.baseHeight;
  const stage = manifest.chartStage;

  ctx.save();
  ctx.scale(metrics.scaleX, metrics.scaleY);

  // 1. Stage ring stroke
  const ringWidth = stage.ringWidth ?? 3;
  if (drawStageRing && ringWidth > 0) {
    const cx = stage.x + stage.size / 2;
    const cy = stage.y + stage.size / 2;
    const clipR = stage.size * 0.495;
    ctx.save();
    ctx.beginPath();
    if (stage.clipCircle !== false) {
      ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
    } else {
      ctx.rect(stage.x, stage.y, stage.size, stage.size);
    }
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = metrics.stageRingColor;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Optional stage_bezel.png
  if (isDrawableReady(assets?.stageBezelImage)) {
    const pad = stage.bezelPadding ?? 24;
    ctx.save();
    ctx.drawImage(
      assets.stageBezelImage,
      stage.x - pad,
      stage.y - pad,
      stage.size + pad * 2,
      stage.size + pad * 2,
    );
    ctx.restore();
  }

  // 3. Optional frame_overlay.png
  if (isDrawableReady(assets?.overlayImage)) {
    ctx.save();
    ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

  // 4. Progress bar
  const pbSlot = { ...DEFAULT_SLOTS.progressBar, ...(manifest.slots.progressBar ?? {}) };
  if (t.showProgressBar !== false && pbSlot.visible !== false) {
    const barH = Math.max(4, pbSlot.height ?? 6);
    const barX = pbSlot.x ?? 0;
    const barW = pbSlot.width ?? baseW;
    const barY = pbSlot.y ?? baseH - barH;
    const clamped = Math.max(0, Math.min(1, progress));
    ctx.fillStyle = pbSlot.bgColor || "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = pbSlot.color || metrics.accentColor;
    ctx.fillRect(barX, barY, Math.round(barW * clamped), barH);
  }

  ctx.restore();
}

export function renderProgressBar(
  ctx: SkinCanvasContext,
  width: number,
  height: number,
  progress: number,
  color: string,
  barHeightAt1080 = 6,
): void {
  const barH = Math.max(4, Math.round((height / 1080) * barHeightAt1080));
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(0, height - barH, width, barH);
  ctx.fillStyle = color;
  ctx.fillRect(0, height - barH, Math.round(width * Math.max(0, Math.min(1, progress))), barH);
}

export interface RenderSlideFrameParams {
  data: B50Data;
  width: number;
  height: number;
  manifest: SkinManifest;
  assets?: SkinLoadedAssets;
  covers?: Map<number, SkinDrawableImage> | null;
  slide?: SlideCardConfig | null;
  kind?: "op" | "ed";
}

/**
 * Renders an OP or ED slide card (over optional 50-jacket mosaic or skin bgImage).
 * Works identically in browser and Node.
 */
export function renderSlideFrame(ctx: SkinCanvasContext, params: RenderSlideFrameParams): void {
  const { data, width, height, manifest, assets, covers, slide, kind = "op" } = params;
  const baseW = manifest.baseWidth || 1920;
  const baseH = manifest.baseHeight || 1080;
  const sx = width / baseW;
  const sy = height / baseH;
  const fonts = resolveFonts(manifest, assets);
  const colors = manifest.colors;

  const bgStops = manifest.background.gradientStops ?? ["#0b1020", "#111827", "#090d16"];
  const cardBg = colors.cardBg || "rgba(15, 23, 42, 0.78)";
  const cardBorder = colors.cardBorder || "rgba(255, 255, 255, 0.14)";

  ctx.save();
  ctx.scale(sx, sy);

  // Base gradient
  const bg = ctx.createLinearGradient(0, 0, baseW, baseH);
  bg.addColorStop(0, bgStops[0]);
  bg.addColorStop(0.5, bgStops[1]);
  bg.addColorStop(1, bgStops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, baseW, baseH);

  // Optional static skin background image
  if (manifest.background.mode === "image" && isDrawableReady(assets?.bgImage)) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawCoverImage(ctx, assets.bgImage, baseW, baseH, 1.0);
    ctx.restore();
  }

  // Optional 50-jacket mosaic
  if (covers && covers.size > 0) {
    const allEntries = [...data.b15, ...data.b35];
    const cols = 10;
    const rows = 5;
    const cellW = Math.ceil(baseW / cols);
    const cellH = Math.ceil(baseH / rows);

    ctx.save();
    ctx.globalAlpha = 0.28;
    for (let i = 0; i < Math.min(50, allEntries.length); i++) {
      const img = covers.get(allEntries[i].lxnsMusicId);
      if (!isDrawableReady(img)) continue;
      const { w, h } = getImageSize(img);
      const col = i % cols;
      const row = Math.floor(i / cols);
      const s = Math.max(cellW / w, cellH / h);
      const dw = w * s;
      const dh = h * s;
      ctx.save();
      ctx.beginPath();
      ctx.rect(col * cellW, row * cellH, cellW, cellH);
      ctx.clip();
      ctx.drawImage(img, col * cellW + (cellW - dw) / 2, row * cellH + (cellH - dh) / 2, dw, dh);
      ctx.restore();
    }
    ctx.restore();
  }

  // Radial vignette
  const rad = ctx.createRadialGradient(
    baseW / 2,
    baseH / 2,
    baseH * 0.1,
    baseW / 2,
    baseH / 2,
    baseW * 0.65,
  );
  rad.addColorStop(0, "rgba(8, 12, 23, 0.72)");
  rad.addColorStop(1, "rgba(8, 12, 23, 0.94)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, baseW, baseH);

  // Center card
  const boxW = 1180;
  const boxH = 560;
  const boxX = Math.round((baseW - boxW) / 2);
  const boxY = Math.round((baseH - boxH) / 2);

  ctx.save();
  roundRectPath(ctx, boxX, boxY, boxW, boxH, 32);
  if (isDrawableReady(assets?.cardBgImage)) {
    ctx.save();
    ctx.clip();
    ctx.drawImage(assets.cardBgImage, boxX, boxY, boxW, boxH);
    ctx.restore();
  } else {
    ctx.fillStyle = cardBg;
    ctx.fill();
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = cardBorder;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  if (!slide) {
    ctx.font = `700 28px ${fonts.num}`;
    ctx.fillStyle = colors.b15Accent;
    ctx.fillText("MAIMAI DX  ·  BEST 50 SHOWCASE", baseW / 2, boxY + 52);

    ctx.font = `800 76px ${fonts.sans}`;
    ctx.fillStyle = colors.title;
    drawTruncatedText(ctx, data.user.displayName, baseW / 2, boxY + 110, boxW - 120);

    if (data.user.title) {
      ctx.font = `500 26px ${fonts.sans}`;
      ctx.fillStyle = colors.rating || "#fbbf24";
      drawTruncatedText(ctx, `「${data.user.title}」`, baseW / 2, boxY + 210, boxW - 120);
    }

    const rText = `DX RATING  ${data.user.rating}`;
    ctx.font = `900 58px ${fonts.num}`;
    const rGrad = ctx.createLinearGradient(baseW / 2 - 260, 0, baseW / 2 + 260, 0);
    rGrad.addColorStop(0, "#f472b6");
    rGrad.addColorStop(0.33, "#fbbf24");
    rGrad.addColorStop(0.66, "#34d399");
    rGrad.addColorStop(1, "#38bdf8");
    ctx.fillStyle = rGrad;
    ctx.fillText(rText, baseW / 2, boxY + 276);

    ctx.font = `600 26px ${fonts.num}`;
    ctx.fillStyle = colors.subText;
    ctx.fillText(
      `OLD B35: ${data.user.b35Sum}   |   NEW B15: ${data.user.b15Sum}   |   ${data.generatedAt.slice(0, 10)}`,
      baseW / 2,
      boxY + 372,
    );

    ctx.font = `500 20px ${fonts.sans}`;
    ctx.fillStyle = colors.mutedText;
    ctx.fillText(
      "Powered by maimai Score Hub  &  @lxns-network/maimai-chart-engine",
      baseW / 2,
      boxY + 456,
    );
  } else {
    ctx.font = `700 24px ${fonts.num}`;
    ctx.fillStyle = kind === "op" ? colors.b15Accent : colors.b35Accent;
    ctx.fillText(kind === "op" ? "MAIMAI DX  ·  BEST 50" : "THANKS FOR WATCHING", baseW / 2, boxY + 48);

    ctx.font = `800 62px ${fonts.sans}`;
    ctx.fillStyle = colors.title;
    drawTruncatedText(ctx, slide.title || data.user.displayName, baseW / 2, boxY + 108, boxW - 120);

    if (slide.subtitle) {
      ctx.font = `600 30px ${fonts.sans}`;
      ctx.fillStyle = colors.rating || "#fbbf24";
      drawTruncatedText(ctx, slide.subtitle, baseW / 2, boxY + 196, boxW - 120);
    }

    if (slide.body) {
      ctx.font = `500 28px ${fonts.sans}`;
      ctx.fillStyle = colors.subText;
      const lines = wrapTextLines(ctx, slide.body, boxW - 160, 6);
      const startY = boxY + (slide.subtitle ? 266 : 220);
      lines.forEach((line, i) => {
        ctx.fillText(line, baseW / 2, startY + i * 40);
      });
    }

    ctx.font = `500 20px ${fonts.num}`;
    ctx.fillStyle = colors.mutedText;
    ctx.fillText(
      `${data.user.displayName}  ·  Rating ${data.user.rating}  (B35 ${data.user.b35Sum} + B15 ${data.user.b15Sum})`,
      baseW / 2,
      boxY + boxH - 56,
    );
  }
  ctx.restore();

  // Optional top-level frame_overlay.png on slides too
  if (isDrawableReady(assets?.overlayImage)) {
    ctx.save();
    ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

  ctx.restore();
}
