import { createCanvas, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { FONT_FAMILY_NUM, FONT_FAMILY_SANS } from "./fonts";
import {
  DEFAULT_THEME,
  type B50Data,
  type B50Entry,
  type B50ThemeConfig,
  type B50User,
  type SlideCardConfig,
  type ThemePresetId,
} from "./types";

interface ThemePalette {
  bgStops: [string, string, string];
  vignetteStops: [string, string, string];
  cardBg: string;
  cardBorder: string;
  commentBg: string;
  titleColor: string;
  subTextColor: string;
  mutedTextColor: string;
  b15Accent: string;
  b35Accent: string;
  stageRing: string;
}

export const THEME_PALETTES: Record<ThemePresetId, ThemePalette> = {
  "dark-neon": {
    bgStops: ["#0b1020", "#111827", "#090d16"],
    vignetteStops: ["rgba(7, 10, 19, 0.85)", "rgba(7, 10, 19, 0.72)", "rgba(7, 10, 19, 0.56)"],
    cardBg: "rgba(15, 23, 42, 0.78)",
    cardBorder: "rgba(255, 255, 255, 0.14)",
    commentBg: "rgba(15, 23, 42, 0.66)",
    titleColor: "#ffffff",
    subTextColor: "rgba(203, 213, 225, 0.9)",
    mutedTextColor: "rgba(148, 163, 184, 0.9)",
    b15Accent: "#38bdf8",
    b35Accent: "#f472b6",
    stageRing: "rgba(255, 255, 255, 0.22)",
  },
  "frost-glass": {
    bgStops: ["#0f1d35", "#1c2e4a", "#0d1b2a"],
    vignetteStops: ["rgba(14, 29, 52, 0.78)", "rgba(18, 36, 62, 0.64)", "rgba(12, 24, 44, 0.52)"],
    cardBg: "rgba(241, 245, 249, 0.14)",
    cardBorder: "rgba(226, 232, 240, 0.34)",
    commentBg: "rgba(241, 245, 249, 0.12)",
    titleColor: "#f8fafc",
    subTextColor: "rgba(226, 232, 240, 0.94)",
    mutedTextColor: "rgba(191, 219, 254, 0.85)",
    b15Accent: "#7dd3fc",
    b35Accent: "#c4b5fd",
    stageRing: "rgba(186, 230, 253, 0.45)",
  },
  "arcade-prism": {
    bgStops: ["#1a0b2e", "#24113d", "#0c1433"],
    vignetteStops: ["rgba(24, 10, 44, 0.84)", "rgba(18, 16, 48, 0.70)", "rgba(10, 18, 42, 0.58)"],
    cardBg: "rgba(30, 18, 56, 0.80)",
    cardBorder: "rgba(244, 114, 182, 0.38)",
    commentBg: "rgba(30, 18, 56, 0.68)",
    titleColor: "#ffffff",
    subTextColor: "rgba(243, 232, 255, 0.92)",
    mutedTextColor: "rgba(216, 180, 254, 0.85)",
    b15Accent: "#22d3ee",
    b35Accent: "#fb7185",
    stageRing: "rgba(244, 114, 182, 0.42)",
  },
};

const DIFF_META: Record<number, { label: string; bg: string; text: string; accent: string }> = {
  0: { label: "BASIC", bg: "#22c55e", text: "#ffffff", accent: "#4ade80" },
  1: { label: "ADVANCED", bg: "#eab308", text: "#111827", accent: "#facc15" },
  2: { label: "EXPERT", bg: "#ef4444", text: "#ffffff", accent: "#f87171" },
  3: { label: "MASTER", bg: "#9333ea", text: "#ffffff", accent: "#c084fc" },
  4: { label: "Re:MASTER", bg: "#e2e8f0", text: "#581c87", accent: "#f1f5f9" },
};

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

function roundRectPath(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawTruncatedText(
  ctx: SKRSContext2D,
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

function wrapTextLines(ctx: SKRSContext2D, text: string, maxWidth: number, maxLines: number): string[] {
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

export interface ClipLayoutMetrics {
  width: number;
  height: number;
  chartSize: number;
  chartX: number;
  chartY: number;
  stageRingColor: string;
  accentColor: string;
}

export function getClipLayoutMetrics(
  width: number,
  height: number,
  section: "b15" | "b35" = "b15",
  theme?: B50ThemeConfig,
): ClipLayoutMetrics {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const palette = THEME_PALETTES[t.preset] ?? THEME_PALETTES["dark-neon"];
  const chartSize = Math.round(height * 0.88);
  const chartX = Math.round(width - chartSize - width * 0.035);
  const chartY = Math.round((height - chartSize) / 2);
  const accentColor =
    t.accentColor && t.accentColor.trim()
      ? t.accentColor.trim()
      : section === "b15"
        ? palette.b15Accent
        : palette.b35Accent;
  return {
    width,
    height,
    chartSize,
    chartX,
    chartY,
    stageRingColor: palette.stageRing,
    accentColor,
  };
}

/**
 * Renders the static 1920x1080 backdrop + left score card + optional comment box ONCE per song.
 */
export async function buildClipStaticBackdrop(
  entry: B50Entry,
  user: B50User,
  orderIndex: number,
  totalCount: number,
  coverBuf: Buffer | null,
  width: number,
  height: number,
  theme?: B50ThemeConfig,
): Promise<{ canvas: Canvas; metrics: ClipLayoutMetrics; coverImg: Image | null }> {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const palette = THEME_PALETTES[t.preset] ?? THEME_PALETTES["dark-neon"];
  const metrics = getClipLayoutMetrics(width, height, entry.section, t);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const scale = height / 1080;

  let coverImg: Image | null = null;
  if (coverBuf) {
    try {
      coverImg = await loadImage(coverBuf);
    } catch {
      coverImg = null;
    }
  }

  // 1. Background gradient + blurred jacket cover
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, palette.bgStops[0]);
  bgGrad.addColorStop(0.5, palette.bgStops[1]);
  bgGrad.addColorStop(1, palette.bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  if (coverImg) {
    ctx.save();
    ctx.filter = `blur(${Math.round(32 * scale)}px) brightness(0.42) saturate(1.25)`;
    const coverScale = Math.max(width / coverImg.width, height / coverImg.height) * 1.12;
    const dw = coverImg.width * coverScale;
    const dh = coverImg.height * coverScale;
    ctx.drawImage(coverImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
    ctx.restore();
  }

  const vignette = ctx.createLinearGradient(0, 0, width, 0);
  vignette.addColorStop(0, palette.vignetteStops[0]);
  vignette.addColorStop(0.48, palette.vignetteStops[1]);
  vignette.addColorStop(1, palette.vignetteStops[2]);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // Subtle circular backdrop behind the right-side maimai chart stage
  const stageCx = metrics.chartX + metrics.chartSize / 2;
  const stageCy = metrics.chartY + metrics.chartSize / 2;
  const stageR = metrics.chartSize * 0.495;
  ctx.save();
  ctx.beginPath();
  ctx.arc(stageCx, stageCy, stageR, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(6, 9, 16, 0.82)";
  ctx.fill();
  ctx.restore();

  // 2. Left info panel
  const padX = Math.round(64 * scale);
  const panelW = Math.round(metrics.chartX - padX - 48 * scale);
  const diff = DIFF_META[entry.chartIndex] ?? DIFF_META[3];
  const rankInfo = getRankInfo(entry.achievement);
  const sectionLabel = entry.section === "b15" ? "NEW B15" : "OLD B35";
  const hasComment = Boolean(entry.comment && entry.comment.trim());

  let cursorY = Math.round((hasComment ? 48 : 62) * scale);

  // Top badge row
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
    ctx.font = `700 ${Math.round(fontSize * scale)}px ${FONT_FAMILY_NUM}`;
    const tw = ctx.measureText(text).width;
    const pw = tw + padH * 2 * scale;
    const ph = Math.round((fontSize + 18) * scale);
    roundRectPath(ctx, x, y, pw, ph, Math.round(10 * scale));
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padH * scale, y + ph / 2 + 1 * scale);
    return x + pw + Math.round(12 * scale);
  };

  let pillX = padX;
  pillX = drawPill(pillX, cursorY, `${sectionLabel}  #${entry.rank}`, metrics.accentColor, "#090d16", 24, 18);
  pillX = drawPill(
    pillX,
    cursorY,
    entry.type === "dx" ? "DX" : "STD",
    entry.type === "dx" ? "#fb923c" : "#3b82f6",
    "#ffffff",
    22,
    14,
  );
  pillX = drawPill(
    pillX,
    cursorY,
    `${diff.label} ${entry.detailLevel.toFixed(1)}`,
    diff.bg,
    diff.text,
    22,
    16,
  );
  ctx.restore();

  cursorY += Math.round((hasComment ? 64 : 72) * scale);

  // Jacket card + metadata
  const jacketSize = Math.round((hasComment ? 236 : 270) * scale);
  ctx.save();
  roundRectPath(ctx, padX, cursorY, jacketSize, jacketSize, Math.round(22 * scale));
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = Math.round(28 * scale);
  ctx.shadowOffsetY = Math.round(10 * scale);
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  ctx.restore();

  if (coverImg) {
    ctx.save();
    roundRectPath(ctx, padX, cursorY, jacketSize, jacketSize, Math.round(22 * scale));
    ctx.clip();
    ctx.drawImage(coverImg, padX, cursorY, jacketSize, jacketSize);
    ctx.restore();
  }
  ctx.save();
  roundRectPath(ctx, padX, cursorY, jacketSize, jacketSize, Math.round(22 * scale));
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = diff.accent;
  ctx.stroke();
  ctx.restore();

  const metaX = padX + jacketSize + Math.round(28 * scale);
  const metaW = panelW - jacketSize - Math.round(28 * scale);
  ctx.save();
  ctx.textBaseline = "top";
  const rowStep = hasComment ? 58 : 68;
  const drawMetaRow = (label: string, val: string, rowY: number) => {
    ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText(label, metaX, rowY);
    ctx.font = `600 ${Math.round(21 * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.titleColor;
    drawTruncatedText(ctx, val || "—", metaX, rowY + Math.round(21 * scale), metaW);
  };
  let metaRow = 0;
  drawMetaRow("VERSION", entry.version, cursorY + Math.round((4 + metaRow++ * rowStep) * scale));
  drawMetaRow("BPM", `${entry.bpm}`, cursorY + Math.round((4 + metaRow++ * rowStep) * scale));
  if (t.showCharter !== false) {
    drawMetaRow("NOTES DESIGNER", entry.charter, cursorY + Math.round((4 + metaRow++ * rowStep) * scale));
  }
  drawMetaRow("CHART ID", `#${entry.musicId}`, cursorY + Math.round((4 + metaRow++ * rowStep) * scale));
  ctx.restore();

  cursorY += jacketSize + Math.round((hasComment ? 24 : 32) * scale);

  // Song Title & Artist
  ctx.save();
  ctx.textBaseline = "top";
  ctx.font = `700 ${Math.round((hasComment ? 38 : 42) * scale)}px ${FONT_FAMILY_SANS}`;
  ctx.fillStyle = palette.titleColor;
  drawTruncatedText(ctx, entry.title, padX, cursorY, panelW);
  cursorY += Math.round((hasComment ? 48 : 54) * scale);

  ctx.font = `500 ${Math.round(22 * scale)}px ${FONT_FAMILY_SANS}`;
  ctx.fillStyle = palette.subTextColor;
  drawTruncatedText(ctx, entry.artist, padX, cursorY, panelW);
  ctx.restore();

  cursorY += Math.round((hasComment ? 44 : 54) * scale);

  // Score Glass Card
  const cardH = Math.round((hasComment ? 228 : 256) * scale);
  ctx.save();
  roundRectPath(ctx, padX, cursorY, panelW, cardH, Math.round(24 * scale));
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  roundRectPath(ctx, padX, cursorY, Math.round(8 * scale), cardH, Math.round(4 * scale));
  ctx.fillStyle = diff.bg;
  ctx.fill();

  const innerX = padX + Math.round(32 * scale);
  const innerTop = cursorY + Math.round((hasComment ? 22 : 26) * scale);

  ctx.textBaseline = "top";
  const scoreText = entry.score || `${(entry.achievement / 10000).toFixed(4)}%`;
  ctx.font = `800 ${Math.round((hasComment ? 56 : 62) * scale)}px ${FONT_FAMILY_NUM}`;
  ctx.fillStyle = palette.titleColor;
  ctx.fillText(scoreText, innerX, innerTop);

  ctx.font = `900 ${Math.round((hasComment ? 48 : 52) * scale)}px ${FONT_FAMILY_NUM}`;
  ctx.fillStyle = rankInfo.color;
  const rankW = ctx.measureText(rankInfo.label).width;
  ctx.fillText(rankInfo.label, padX + panelW - Math.round(28 * scale) - rankW, innerTop + Math.round(5 * scale));

  const divY = innerTop + Math.round((hasComment ? 76 : 86) * scale);
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(innerX, divY, panelW - Math.round(60 * scale), Math.max(1, 2 * scale));

  const rowY = divY + Math.round((hasComment ? 16 : 22) * scale);

  ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_FAMILY_NUM}`;
  ctx.fillStyle = palette.mutedTextColor;
  ctx.fillText("SINGLE RATING", innerX, rowY);
  ctx.font = `800 ${Math.round((hasComment ? 42 : 46) * scale)}px ${FONT_FAMILY_NUM}`;
  ctx.fillStyle = "#fbbf24";
  ctx.fillText(String(entry.rating), innerX, rowY + Math.round(22 * scale));

  if (t.showDxScore !== false) {
    const dxX = innerX + Math.round(185 * scale);
    ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText("DX SCORE", dxX, rowY);
    const dxText =
      entry.dxScore != null && entry.dxScoreMax != null
        ? `${entry.dxScore} / ${entry.dxScoreMax}`
        : entry.dxScore != null
          ? String(entry.dxScore)
          : "—";
    ctx.font = `700 ${Math.round(26 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = palette.titleColor;
    ctx.fillText(dxText, dxX, rowY + Math.round(25 * scale));

    const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
    if (stars > 0) {
      ctx.font = `700 ${Math.round(20 * scale)}px ${FONT_FAMILY_SANS}`;
      ctx.fillStyle = stars >= 5 ? "#fbbf24" : stars >= 3 ? "#fb923c" : "#4ade80";
      ctx.fillText("★".repeat(stars) + "☆".repeat(5 - stars), dxX, rowY + Math.round(58 * scale));
    }
  }

  let badgeRightX = padX + panelW - Math.round(28 * scale);
  const fcBadge = formatFcBadge(entry.fc);
  const fsBadge = formatFsBadge(entry.fs);
  for (const badge of [fsBadge, fcBadge]) {
    if (!badge) continue;
    ctx.font = `800 ${Math.round(21 * scale)}px ${FONT_FAMILY_NUM}`;
    const bw = ctx.measureText(badge.text).width + Math.round(24 * scale);
    const bh = Math.round(38 * scale);
    badgeRightX -= bw;
    roundRectPath(ctx, badgeRightX, rowY + Math.round(24 * scale), bw, bh, Math.round(10 * scale));
    ctx.fillStyle = badge.bg;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(badge.text, badgeRightX + Math.round(12 * scale), rowY + Math.round(43 * scale));
    badgeRightX -= Math.round(10 * scale);
    ctx.textBaseline = "top";
  }
  ctx.restore();

  cursorY += cardH + Math.round(20 * scale);

  // Optional Player Comment Box
  if (hasComment && entry.comment) {
    const commentFontSize = Math.max(16, Math.min(30, t.commentFontSize ?? 22));
    const footerLimit = height - Math.round(92 * scale);
    const commentBoxH = Math.max(Math.round(92 * scale), footerLimit - cursorY);

    ctx.save();
    roundRectPath(ctx, padX, cursorY, panelW, commentBoxH, Math.round(18 * scale));
    ctx.fillStyle = palette.commentBg;
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    // Accent left quote bar
    roundRectPath(
      ctx,
      padX + Math.round(16 * scale),
      cursorY + Math.round(16 * scale),
      Math.round(4 * scale),
      commentBoxH - Math.round(32 * scale),
      Math.round(2 * scale),
    );
    ctx.fillStyle = metrics.accentColor;
    ctx.fill();

    ctx.textBaseline = "top";
    ctx.font = `500 ${Math.round(commentFontSize * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.subTextColor;
    const lineH = Math.round((commentFontSize + 9) * scale);
    const maxLines = Math.max(1, Math.floor((commentBoxH - Math.round(30 * scale)) / lineH));
    const lines = wrapTextLines(ctx, entry.comment.trim(), panelW - Math.round(58 * scale), maxLines);
    lines.forEach((line, i) => {
      ctx.fillText(line, padX + Math.round(34 * scale), cursorY + Math.round(18 * scale) + i * lineH);
    });
    ctx.restore();
  }

  // Footer watermark
  const footerY = height - Math.round(56 * scale);
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(21 * scale)}px ${FONT_FAMILY_SANS}`;
  ctx.fillStyle = palette.subTextColor;
  ctx.fillText(
    `${user.displayName}   ·   Rating ${user.rating}   (B35 ${user.b35Sum} + B15 ${user.b15Sum})`,
    padX,
    footerY,
  );
  const seqLabel = `${orderIndex} / ${totalCount}`;
  ctx.font = `700 ${Math.round(21 * scale)}px ${FONT_FAMILY_NUM}`;
  ctx.fillStyle = palette.mutedTextColor;
  const seqW = ctx.measureText(seqLabel).width;
  ctx.fillText(seqLabel, padX + panelW - seqW, footerY);
  ctx.restore();

  return { canvas, metrics, coverImg };
}

export function drawProgressBar(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  progress: number,
  color: string,
): void {
  const barH = Math.max(4, Math.round((height / 1080) * 6));
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(0, height - barH, width, barH);
  ctx.fillStyle = color;
  ctx.fillRect(0, height - barH, Math.round(width * Math.max(0, Math.min(1, progress))), barH);
}

/**
 * Renders an OP or ED slide card over the 50-jacket mosaic backdrop.
 */
export async function buildSlideFrameCanvas(
  data: B50Data,
  covers: Map<number, Image>,
  width: number,
  height: number,
  slide?: SlideCardConfig,
  kind: "op" | "ed" = "op",
): Promise<Canvas> {
  const t = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const palette = THEME_PALETTES[t.preset] ?? THEME_PALETTES["dark-neon"];
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const scale = height / 1080;

  ctx.fillStyle = palette.bgStops[0];
  ctx.fillRect(0, 0, width, height);

  const allEntries = [...data.b15, ...data.b35];
  const cols = 10;
  const rows = 5;
  const cellW = Math.ceil(width / cols);
  const cellH = Math.ceil(height / rows);

  ctx.save();
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < Math.min(50, allEntries.length); i++) {
    const img = covers.get(allEntries[i].lxnsMusicId);
    if (!img) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const s = Math.max(cellW / img.width, cellH / img.height);
    const dw = img.width * s;
    const dh = img.height * s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(col * cellW, row * cellH, cellW, cellH);
    ctx.clip();
    ctx.drawImage(img, col * cellW + (cellW - dw) / 2, row * cellH + (cellH - dh) / 2, dw, dh);
    ctx.restore();
  }
  ctx.restore();

  const rad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    height * 0.1,
    width / 2,
    height / 2,
    width * 0.65,
  );
  rad.addColorStop(0, "rgba(8, 12, 23, 0.72)");
  rad.addColorStop(1, "rgba(8, 12, 23, 0.94)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  const boxW = Math.round(1180 * scale);
  const boxH = Math.round(560 * scale);
  const boxX = Math.round((width - boxW) / 2);
  const boxY = Math.round((height - boxH) / 2);

  ctx.save();
  roundRectPath(ctx, boxX, boxY, boxW, boxH, Math.round(32 * scale));
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  if (!slide) {
    // Classic default B50 overview slide
    ctx.font = `700 ${Math.round(28 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = palette.b15Accent;
    ctx.fillText("MAIMAI DX  ·  BEST 50 SHOWCASE", width / 2, boxY + Math.round(52 * scale));

    ctx.font = `800 ${Math.round(76 * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.titleColor;
    ctx.fillText(data.user.displayName, width / 2, boxY + Math.round(110 * scale));

    if (data.user.title) {
      ctx.font = `500 ${Math.round(26 * scale)}px ${FONT_FAMILY_SANS}`;
      ctx.fillStyle = "#fbbf24";
      ctx.fillText(`「${data.user.title}」`, width / 2, boxY + Math.round(210 * scale));
    }

    const rText = `DX RATING  ${data.user.rating}`;
    ctx.font = `900 ${Math.round(58 * scale)}px ${FONT_FAMILY_NUM}`;
    const rGrad = ctx.createLinearGradient(width / 2 - 260 * scale, 0, width / 2 + 260 * scale, 0);
    rGrad.addColorStop(0, "#f472b6");
    rGrad.addColorStop(0.33, "#fbbf24");
    rGrad.addColorStop(0.66, "#34d399");
    rGrad.addColorStop(1, "#38bdf8");
    ctx.fillStyle = rGrad;
    ctx.fillText(rText, width / 2, boxY + Math.round(276 * scale));

    ctx.font = `600 ${Math.round(26 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = palette.subTextColor;
    ctx.fillText(
      `OLD B35: ${data.user.b35Sum}   |   NEW B15: ${data.user.b15Sum}   |   ${data.generatedAt.slice(0, 10)}`,
      width / 2,
      boxY + Math.round(372 * scale),
    );

    ctx.font = `500 ${Math.round(20 * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText(
      "Powered by maimai Score Hub  &  @lxns-network/maimai-chart-engine",
      width / 2,
      boxY + Math.round(456 * scale),
    );
  } else {
    // Custom OP / ED slide
    ctx.font = `700 ${Math.round(24 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = kind === "op" ? palette.b15Accent : palette.b35Accent;
    ctx.fillText(
      kind === "op" ? "MAIMAI DX  ·  BEST 50" : "THANKS FOR WATCHING",
      width / 2,
      boxY + Math.round(48 * scale),
    );

    ctx.font = `800 ${Math.round(62 * scale)}px ${FONT_FAMILY_SANS}`;
    ctx.fillStyle = palette.titleColor;
    drawTruncatedText(ctx, slide.title || data.user.displayName, width / 2, boxY + Math.round(108 * scale), boxW - Math.round(120 * scale));

    if (slide.subtitle) {
      ctx.font = `600 ${Math.round(30 * scale)}px ${FONT_FAMILY_SANS}`;
      ctx.fillStyle = "#fbbf24";
      drawTruncatedText(ctx, slide.subtitle, width / 2, boxY + Math.round(196 * scale), boxW - Math.round(120 * scale));
    }

    if (slide.body) {
      ctx.font = `500 ${Math.round(28 * scale)}px ${FONT_FAMILY_SANS}`;
      ctx.fillStyle = palette.subTextColor;
      const lines = wrapTextLines(ctx, slide.body, boxW - Math.round(160 * scale), 6);
      const startY = boxY + Math.round((slide.subtitle ? 266 : 220) * scale);
      lines.forEach((line, i) => {
        ctx.fillText(line, width / 2, startY + i * Math.round(40 * scale));
      });
    }

    ctx.font = `500 ${Math.round(20 * scale)}px ${FONT_FAMILY_NUM}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText(
      `${data.user.displayName}  ·  Rating ${data.user.rating}  (B35 ${data.user.b35Sum} + B15 ${data.user.b15Sum})`,
      width / 2,
      boxY + boxH - Math.round(56 * scale),
    );
  }
  ctx.restore();

  return canvas;
}
