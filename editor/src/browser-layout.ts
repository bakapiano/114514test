import {
  DEFAULT_THEME,
  type B50Data,
  type B50Entry,
  type B50ThemeConfig,
  type B50User,
  type SlideCardConfig,
  type ThemePresetId,
} from "@shared-types";

const FONT_SANS =
  '"Inter", "Noto Sans CJK JP", "Noto Sans SC", "Microsoft YaHei", "Segoe UI", sans-serif';
const FONT_NUM = '"Inter", "Segoe UI", "Noto Sans", sans-serif';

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

export const BROWSER_THEMES: Record<ThemePresetId, ThemePalette> = {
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
  const r = dxScore / dxScoreMax;
  if (r >= 0.97) return 5;
  if (r >= 0.95) return 4;
  if (r >= 0.93) return 3;
  if (r >= 0.9) return 2;
  if (r >= 0.85) return 1;
  return 0;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawTruncated(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number) {
  if (!text) return;
  if (ctx.measureText(text).width <= maxW) {
    ctx.fillText(text, x, y);
    return;
  }
  let s = text;
  while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  ctx.fillText(s + "…", x, y);
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    if (out.length >= maxLines) break;
    if (!para.trim()) {
      out.push("");
      continue;
    }
    let cur = "";
    for (const ch of Array.from(para)) {
      if (ctx.measureText(cur + ch).width > maxW && cur.length > 0) {
        out.push(cur);
        cur = ch;
        if (out.length >= maxLines) break;
      } else {
        cur += ch;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
  }
  return out.slice(0, maxLines);
}

export function getPreviewMetrics(width: number, height: number, section: "b15" | "b35", theme?: B50ThemeConfig) {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const palette = BROWSER_THEMES[t.preset] ?? BROWSER_THEMES["dark-neon"];
  const chartSize = Math.round(height * 0.88);
  const chartX = Math.round(width - chartSize - width * 0.035);
  const chartY = Math.round((height - chartSize) / 2);
  const accentColor =
    t.accentColor && t.accentColor.trim()
      ? t.accentColor.trim()
      : section === "b15"
        ? palette.b15Accent
        : palette.b35Accent;
  return { chartSize, chartX, chartY, accentColor, stageRing: palette.stageRing };
}

export function drawSongBackdrop(
  ctx: CanvasRenderingContext2D,
  entry: B50Entry,
  user: B50User,
  orderIndex: number,
  totalCount: number,
  coverImg: HTMLImageElement | null,
  width: number,
  height: number,
  theme?: B50ThemeConfig,
) {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const palette = BROWSER_THEMES[t.preset] ?? BROWSER_THEMES["dark-neon"];
  const m = getPreviewMetrics(width, height, entry.section, t);
  const scale = height / 1080;

  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, palette.bgStops[0]);
  bgGrad.addColorStop(0.5, palette.bgStops[1]);
  bgGrad.addColorStop(1, palette.bgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    ctx.save();
    ctx.filter = `blur(${Math.round(30 * scale)}px) brightness(0.42) saturate(1.25)`;
    const cs = Math.max(width / coverImg.naturalWidth, height / coverImg.naturalHeight) * 1.12;
    const dw = coverImg.naturalWidth * cs;
    const dh = coverImg.naturalHeight * cs;
    ctx.drawImage(coverImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
    ctx.restore();
  }

  const vig = ctx.createLinearGradient(0, 0, width, 0);
  vig.addColorStop(0, palette.vignetteStops[0]);
  vig.addColorStop(0.48, palette.vignetteStops[1]);
  vig.addColorStop(1, palette.vignetteStops[2]);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  const stageCx = m.chartX + m.chartSize / 2;
  const stageCy = m.chartY + m.chartSize / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(stageCx, stageCy, m.chartSize * 0.495, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(6, 9, 16, 0.82)";
  ctx.fill();
  ctx.restore();

  const padX = Math.round(64 * scale);
  const panelW = Math.round(m.chartX - padX - 48 * scale);
  const diff = DIFF_META[entry.chartIndex] ?? DIFF_META[3];
  const rankInfo = getRankInfo(entry.achievement);
  const sectionLabel = entry.section === "b15" ? "NEW B15" : "OLD B35";
  const hasComment = Boolean(entry.comment && entry.comment.trim());
  let cursorY = Math.round((hasComment ? 48 : 62) * scale);

  const drawPill = (x: number, y: number, text: string, bg: string, fg: string, fs: number, ph = 16) => {
    ctx.font = `700 ${Math.round(fs * scale)}px ${FONT_NUM}`;
    const pw = ctx.measureText(text).width + ph * 2 * scale;
    const h = Math.round((fs + 18) * scale);
    roundRect(ctx, x, y, pw, h, Math.round(10 * scale));
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + ph * scale, y + h / 2 + scale);
    return x + pw + Math.round(12 * scale);
  };

  let px = padX;
  px = drawPill(px, cursorY, `${sectionLabel}  #${entry.rank}`, m.accentColor, "#090d16", 24, 18);
  px = drawPill(px, cursorY, entry.type === "dx" ? "DX" : "STD", entry.type === "dx" ? "#fb923c" : "#3b82f6", "#fff", 22, 14);
  drawPill(px, cursorY, `${diff.label} ${entry.detailLevel.toFixed(1)}`, diff.bg, diff.text, 22, 16);

  cursorY += Math.round((hasComment ? 64 : 72) * scale);

  const jacketSize = Math.round((hasComment ? 236 : 270) * scale);
  ctx.save();
  roundRect(ctx, padX, cursorY, jacketSize, jacketSize, Math.round(22 * scale));
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    ctx.clip();
    ctx.drawImage(coverImg, padX, cursorY, jacketSize, jacketSize);
  }
  ctx.restore();
  ctx.save();
  roundRect(ctx, padX, cursorY, jacketSize, jacketSize, Math.round(22 * scale));
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = diff.accent;
  ctx.stroke();
  ctx.restore();

  const metaX = padX + jacketSize + Math.round(28 * scale);
  const metaW = panelW - jacketSize - Math.round(28 * scale);
  ctx.textBaseline = "top";
  const rowStep = hasComment ? 58 : 68;
  let metaIdx = 0;
  const drawMeta = (label: string, val: string) => {
    const ry = cursorY + Math.round((4 + metaIdx++ * rowStep) * scale);
    ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_SANS}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText(label, metaX, ry);
    ctx.font = `600 ${Math.round(21 * scale)}px ${FONT_SANS}`;
    ctx.fillStyle = palette.titleColor;
    drawTruncated(ctx, val || "—", metaX, ry + Math.round(21 * scale), metaW);
  };
  drawMeta("VERSION", entry.version);
  drawMeta("BPM", String(entry.bpm));
  if (t.showCharter !== false) drawMeta("NOTES DESIGNER", entry.charter);
  drawMeta("CHART ID", `#${entry.musicId}`);

  cursorY += jacketSize + Math.round((hasComment ? 24 : 32) * scale);

  ctx.font = `700 ${Math.round((hasComment ? 38 : 42) * scale)}px ${FONT_SANS}`;
  ctx.fillStyle = palette.titleColor;
  drawTruncated(ctx, entry.title, padX, cursorY, panelW);
  cursorY += Math.round((hasComment ? 48 : 54) * scale);

  ctx.font = `500 ${Math.round(22 * scale)}px ${FONT_SANS}`;
  ctx.fillStyle = palette.subTextColor;
  drawTruncated(ctx, entry.artist, padX, cursorY, panelW);
  cursorY += Math.round((hasComment ? 44 : 54) * scale);

  const cardH = Math.round((hasComment ? 228 : 256) * scale);
  roundRect(ctx, padX, cursorY, panelW, cardH, Math.round(24 * scale));
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  roundRect(ctx, padX, cursorY, Math.round(8 * scale), cardH, Math.round(4 * scale));
  ctx.fillStyle = diff.bg;
  ctx.fill();

  const innerX = padX + Math.round(32 * scale);
  const innerTop = cursorY + Math.round((hasComment ? 22 : 26) * scale);
  const scoreText = entry.score || `${(entry.achievement / 10000).toFixed(4)}%`;
  ctx.font = `800 ${Math.round((hasComment ? 56 : 62) * scale)}px ${FONT_NUM}`;
  ctx.fillStyle = palette.titleColor;
  ctx.fillText(scoreText, innerX, innerTop);

  ctx.font = `900 ${Math.round((hasComment ? 48 : 52) * scale)}px ${FONT_NUM}`;
  ctx.fillStyle = rankInfo.color;
  const rw = ctx.measureText(rankInfo.label).width;
  ctx.fillText(rankInfo.label, padX + panelW - Math.round(28 * scale) - rw, innerTop + Math.round(5 * scale));

  const divY = innerTop + Math.round((hasComment ? 76 : 86) * scale);
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(innerX, divY, panelW - Math.round(60 * scale), Math.max(1, 2 * scale));

  const rowY = divY + Math.round((hasComment ? 16 : 22) * scale);
  ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_NUM}`;
  ctx.fillStyle = palette.mutedTextColor;
  ctx.fillText("SINGLE RATING", innerX, rowY);
  ctx.font = `800 ${Math.round((hasComment ? 42 : 46) * scale)}px ${FONT_NUM}`;
  ctx.fillStyle = "#fbbf24";
  ctx.fillText(String(entry.rating), innerX, rowY + Math.round(22 * scale));

  if (t.showDxScore !== false) {
    const dxX = innerX + Math.round(185 * scale);
    ctx.font = `600 ${Math.round(16 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = palette.mutedTextColor;
    ctx.fillText("DX SCORE", dxX, rowY);
    const dxText =
      entry.dxScore != null && entry.dxScoreMax != null
        ? `${entry.dxScore} / ${entry.dxScoreMax}`
        : entry.dxScore != null
          ? String(entry.dxScore)
          : "—";
    ctx.font = `700 ${Math.round(26 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = palette.titleColor;
    ctx.fillText(dxText, dxX, rowY + Math.round(25 * scale));
    const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
    if (stars > 0) {
      ctx.font = `700 ${Math.round(20 * scale)}px ${FONT_SANS}`;
      ctx.fillStyle = stars >= 5 ? "#fbbf24" : stars >= 3 ? "#fb923c" : "#4ade80";
      ctx.fillText("★".repeat(stars) + "☆".repeat(5 - stars), dxX, rowY + Math.round(58 * scale));
    }
  }

  let badgeRightX = padX + panelW - Math.round(28 * scale);
  const badges: Array<{ text: string; bg: string }> = [];
  if (entry.fs === "fsdp") badges.push({ text: "FDX+", bg: "#f59e0b" });
  else if (entry.fs === "fsd") badges.push({ text: "FDX", bg: "#eab308" });
  else if (entry.fs === "fsp") badges.push({ text: "FS+", bg: "#3b82f6" });
  else if (entry.fs === "fs") badges.push({ text: "FS", bg: "#60a5fa" });
  if (entry.fc === "app") badges.push({ text: "AP+", bg: "#f59e0b" });
  else if (entry.fc === "ap") badges.push({ text: "AP", bg: "#f97316" });
  else if (entry.fc === "fcp") badges.push({ text: "FC+", bg: "#10b981" });
  else if (entry.fc === "fc") badges.push({ text: "FC", bg: "#22c55e" });

  for (const b of badges) {
    ctx.font = `800 ${Math.round(21 * scale)}px ${FONT_NUM}`;
    const bw = ctx.measureText(b.text).width + Math.round(24 * scale);
    const bh = Math.round(38 * scale);
    badgeRightX -= bw;
    roundRect(ctx, badgeRightX, rowY + Math.round(24 * scale), bw, bh, Math.round(10 * scale));
    ctx.fillStyle = b.bg;
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(b.text, badgeRightX + Math.round(12 * scale), rowY + Math.round(43 * scale));
    badgeRightX -= Math.round(10 * scale);
    ctx.textBaseline = "top";
  }

  cursorY += cardH + Math.round(20 * scale);

  if (hasComment && entry.comment) {
    const cfs = Math.max(16, Math.min(30, t.commentFontSize ?? 22));
    const boxH = Math.max(Math.round(92 * scale), height - Math.round(92 * scale) - cursorY);
    roundRect(ctx, padX, cursorY, panelW, boxH, Math.round(18 * scale));
    ctx.fillStyle = palette.commentBg;
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    roundRect(
      ctx,
      padX + Math.round(16 * scale),
      cursorY + Math.round(16 * scale),
      Math.round(4 * scale),
      boxH - Math.round(32 * scale),
      Math.round(2 * scale),
    );
    ctx.fillStyle = m.accentColor;
    ctx.fill();

    ctx.font = `500 ${Math.round(cfs * scale)}px ${FONT_SANS}`;
    ctx.fillStyle = palette.subTextColor;
    const lh = Math.round((cfs + 9) * scale);
    const maxL = Math.max(1, Math.floor((boxH - Math.round(30 * scale)) / lh));
    const lines = wrapLines(ctx, entry.comment.trim(), panelW - Math.round(58 * scale), maxL);
    lines.forEach((line, i) => {
      ctx.fillText(line, padX + Math.round(34 * scale), cursorY + Math.round(18 * scale) + i * lh);
    });
  }

  const footerY = height - Math.round(56 * scale);
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(21 * scale)}px ${FONT_SANS}`;
  ctx.fillStyle = palette.subTextColor;
  ctx.fillText(
    `${user.displayName}   ·   Rating ${user.rating}   (B35 ${user.b35Sum} + B15 ${user.b15Sum})`,
    padX,
    footerY,
  );
  const seq = `${orderIndex} / ${totalCount}`;
  ctx.font = `700 ${Math.round(21 * scale)}px ${FONT_NUM}`;
  ctx.fillStyle = palette.mutedTextColor;
  ctx.fillText(seq, padX + panelW - ctx.measureText(seq).width, footerY);
}

export function drawSlidePreview(
  ctx: CanvasRenderingContext2D,
  data: B50Data,
  width: number,
  height: number,
  slide: SlideCardConfig | null,
  kind: "op" | "ed",
) {
  const t = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const palette = BROWSER_THEMES[t.preset] ?? BROWSER_THEMES["dark-neon"];
  const scale = height / 1080;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, palette.bgStops[0]);
  bg.addColorStop(0.5, palette.bgStops[1]);
  bg.addColorStop(1, palette.bgStops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const boxW = Math.round(1180 * scale);
  const boxH = Math.round(560 * scale);
  const boxX = Math.round((width - boxW) / 2);
  const boxY = Math.round((height - boxH) / 2);

  roundRect(ctx, boxX, boxY, boxW, boxH, Math.round(32 * scale));
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  if (!slide) {
    ctx.font = `700 ${Math.round(28 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = palette.b15Accent;
    ctx.fillText("MAIMAI DX  ·  BEST 50 SHOWCASE", width / 2, boxY + Math.round(52 * scale));
    ctx.font = `800 ${Math.round(76 * scale)}px ${FONT_SANS}`;
    ctx.fillStyle = palette.titleColor;
    ctx.fillText(data.user.displayName, width / 2, boxY + Math.round(110 * scale));
    if (data.user.title) {
      ctx.font = `500 ${Math.round(26 * scale)}px ${FONT_SANS}`;
      ctx.fillStyle = "#fbbf24";
      ctx.fillText(`「${data.user.title}」`, width / 2, boxY + Math.round(210 * scale));
    }
    const rGrad = ctx.createLinearGradient(width / 2 - 260 * scale, 0, width / 2 + 260 * scale, 0);
    rGrad.addColorStop(0, "#f472b6");
    rGrad.addColorStop(0.33, "#fbbf24");
    rGrad.addColorStop(0.66, "#34d399");
    rGrad.addColorStop(1, "#38bdf8");
    ctx.font = `900 ${Math.round(58 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = rGrad;
    ctx.fillText(`DX RATING  ${data.user.rating}`, width / 2, boxY + Math.round(276 * scale));
    ctx.font = `600 ${Math.round(26 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = palette.subTextColor;
    ctx.fillText(
      `OLD B35: ${data.user.b35Sum}   |   NEW B15: ${data.user.b15Sum}   |   ${data.generatedAt.slice(0, 10)}`,
      width / 2,
      boxY + Math.round(372 * scale),
    );
  } else {
    ctx.font = `700 ${Math.round(24 * scale)}px ${FONT_NUM}`;
    ctx.fillStyle = kind === "op" ? palette.b15Accent : palette.b35Accent;
    ctx.fillText(kind === "op" ? "MAIMAI DX  ·  BEST 50" : "THANKS FOR WATCHING", width / 2, boxY + Math.round(48 * scale));
    ctx.font = `800 ${Math.round(62 * scale)}px ${FONT_SANS}`;
    ctx.fillStyle = palette.titleColor;
    drawTruncated(ctx, slide.title || data.user.displayName, width / 2, boxY + Math.round(108 * scale), boxW - Math.round(120 * scale));
    if (slide.subtitle) {
      ctx.font = `600 ${Math.round(30 * scale)}px ${FONT_SANS}`;
      ctx.fillStyle = "#fbbf24";
      drawTruncated(ctx, slide.subtitle, width / 2, boxY + Math.round(196 * scale), boxW - Math.round(120 * scale));
    }
    if (slide.body) {
      ctx.font = `500 ${Math.round(28 * scale)}px ${FONT_SANS}`;
      ctx.fillStyle = palette.subTextColor;
      const lines = wrapLines(ctx, slide.body, boxW - Math.round(160 * scale), 6);
      const sy = boxY + Math.round((slide.subtitle ? 266 : 220) * scale);
      lines.forEach((l, i) => ctx.fillText(l, width / 2, sy + i * Math.round(40 * scale)));
    }
  }
  ctx.restore();
}
