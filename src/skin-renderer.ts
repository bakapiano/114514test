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
  '"Resource Han Rounded CN", "Inter", "Noto Sans CJK SC", "Noto Sans CJK JP", "Microsoft YaHei", "PingFang SC", "Yu Gothic UI", "Segoe UI", "DejaVu Sans", sans-serif';

export const DEFAULT_SKIN_FONT_NUM =
  '"Torus", "Resource Han Rounded CN", "Inter", "Segoe UI", "Noto Sans", "DejaVu Sans", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';

export const BUILTIN_SKIN_IDS: readonly ThemePresetId[] = [
  "maigen-prism",
  "scorehub-card",
  "maigen-circle",
] as const;

const DEFAULT_DIFF_COLORS: Record<string, string> = {
  "0": "#22c55e",
  "1": "#eab308",
  "2": "#ef4444",
  "3": "#9333ea",
  "4": "#e2e8f0",
};

const SCOREHUB_LEVEL_COLORS = [
  "#6fe163",
  "#f8df3a",
  "#fc4255",
  "#9a15ff",
  "#dc9fff",
];

const SCOREHUB_ID_COLORS = [
  "#81d955",
  "#f5bd15",
  "#ff818d",
  "#9f51dc",
  "#8a00e2",
];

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

/** Fallback base manifest for custom third-party `.zip` skins that use `layoutPreset: "classic"`. */
const CLASSIC_CUSTOM_BASE: SkinManifest = {
  schemaVersion: 1,
  id: "custom-classic",
  name: "Custom Classic Skin",
  author: "Community",
  version: "1.0.0",
  layoutPreset: "classic",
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
  },
  slots: { ...DEFAULT_SLOTS },
};

export const BUILTIN_SKIN_MANIFESTS: Record<ThemePresetId, SkinManifest> = {
  "maigen-prism": {
    schemaVersion: 1,
    id: "maigen-prism",
    name: "mai-gen PRiSM (经典B50)",
    author: "Nick-bit233 (mai-gen-videob50) / maimai Score Hub",
    version: "1.0.0",
    description:
      "Classic Bilibili maimai B50 video layout adapted from Nick-bit233/mai-gen-videob50 (PRiSM preset) with cabinet mascot frame, per-difficulty score cards, sprite digits, badges, and stroked comment board.",
    layoutPreset: "maigen",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#ffffff",
      subText: "#ffffff",
      mutedText: "#e2e8f0",
      rating: "#fbbf24",
      b15Accent: "#38bdf8",
      b35Accent: "#f472b6",
      cardBg: "rgba(15, 23, 42, 0.82)",
      cardBorder: "rgba(255, 255, 255, 0.35)",
      commentBg: "rgba(15, 23, 42, 0.60)",
      stageRing: "rgba(118, 118, 118, 0.55)",
      difficulties: { ...DEFAULT_DIFF_COLORS },
    },
    background: {
      mode: "image",
      image: "assets/bg_prism.jpg",
      blurPx: 0,
      brightness: 0.85,
      saturate: 1.02,
      vignetteEnabled: false,
      contentFrameImage: "assets/content_base_maimai.png",
      introBgImage: "assets/intro_base_maimai_prism.png",
      introTextStyle: {
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 5,
        fontSize: 44,
        align: "center",
      },
      gradientStops: ["#9ad6ff", "#c6f6eb", "#ffffff"],
    },
    chartStage: {
      x: 175,
      y: 355,
      size: 540,
      clipCircle: true,
      backdropColor: "rgba(8, 12, 22, 0.96)",
      ringColor: "rgba(118, 118, 118, 0.65)",
      ringWidth: 2,
    },
    maigenCard: {
      x: 940,
      y: 170,
      scale: 0.55,
      headerX: 940,
      headerY: 100,
      headerFontSize: 50,
      headerStrokeColor: "#000000",
      headerStrokeWidth: 6,
      cardBgByDifficulty: {
        "0": "assets/cards/0.png",
        "1": "assets/cards/1.png",
        "2": "assets/cards/2.png",
        "3": "assets/cards/3.png",
        "4": "assets/cards/4.png",
      },
      achievementNumberDir: "assets/numbers/achievement",
      levelNumberDir: "assets/numbers/level",
      starImages: {
        "0": "assets/stars/0.png",
        "1": "assets/stars/1.png",
        "3": "assets/stars/3.png",
        "5": "assets/stars/5.png",
      },
    },
    slots: {
      ...DEFAULT_SLOTS,
      topBadges: { x: 940, y: 100, visible: true },
      jacket: { x: 964, y: 199, size: 219, radius: 8, visible: true },
      rankBadge: { imageDir: "assets/badges/", visible: true },
      statusBadges: { imageDir: "assets/badges/", visible: true },
      commentBox: {
        x: 1037,
        y: 608,
        width: 710,
        height: 355,
        fontSize: 28,
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 4,
        visible: true,
      },
      footer: {
        x: 960,
        y: 1044,
        maxWidth: 880,
        fontSize: 21,
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 4,
        visible: true,
      },
      progressBar: {
        visible: true,
        height: 6,
        color: "#ff87a3",
        bgColor: "rgba(0, 0, 0, 0.25)",
      },
    },
  },
  "scorehub-card": {
    schemaVersion: 1,
    id: "scorehub-card",
    name: "Score Hub B50 卡片",
    author: "maimai Score Hub",
    version: "1.0.0",
    description:
      "1:1 replica of maimai Score Hub's iconic Best 50 export card, player nameplate (姓名框), DX Rating tiers, and pastel aurora backdrop.",
    layoutPreset: "scorehub",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#1e1b4b",
      subText: "#334155",
      mutedText: "#64748b",
      rating: "#7c81ff",
      b15Accent: "#6366f1",
      b35Accent: "#ec4899",
      cardBg: "rgba(255, 255, 255, 0.90)",
      cardBorder: "rgba(124, 129, 255, 0.36)",
      commentBg: "rgba(255, 255, 255, 0.88)",
      stageRing: "rgba(255, 255, 255, 0.92)",
      difficulties: {
        "0": "#6fe163",
        "1": "#f8df3a",
        "2": "#fc4255",
        "3": "#9a15ff",
        "4": "#dc9fff",
      },
    },
    background: {
      mode: "image",
      image: "assets/bg_scorehub.jpg",
      blurPx: 0,
      brightness: 1.0,
      saturate: 1.0,
      vignetteEnabled: false,
      gradientStops: ["#7c81ff", "#c1f7e1", "#ffffff"],
    },
    chartStage: {
      x: 924,
      y: 68,
      size: 944,
      clipCircle: true,
      backdropColor: "rgba(12, 16, 30, 0.92)",
      ringColor: "rgba(255, 255, 255, 0.92)",
      ringWidth: 6,
    },
    scorehub: {
      plateX: 48,
      plateY: 38,
      plateScale: 1.03,
      cardX: 48,
      cardY: 244,
      cardScale: 3.12,
      plateImage: "assets/plate.png",
      avatarPlaceholderImage: "assets/avatar_placeholder.png",
      nameBgImage: "assets/name_bg.png",
      shougouImage: "assets/shougou.png",
      classRankImage: "assets/class_rank.png",
      designBarImage: "assets/design_bar.png",
      cardBgByDifficulty: {
        "0": "assets/cards/0.png",
        "1": "assets/cards/1.png",
        "2": "assets/cards/2.png",
        "3": "assets/cards/3.png",
        "4": "assets/cards/4.png",
      },
      ratingBarDir: "assets/rating_bars",
      ratingDigitDir: "assets/rating_digits",
      dxStarDir: "assets/dx_stars",
    },
    slots: {
      ...DEFAULT_SLOTS,
      rankBadge: { imageDir: "assets/badges/", visible: true },
      statusBadges: { imageDir: "assets/badges/", visible: true },
      commentBox: {
        x: 48,
        y: 608,
        width: 824,
        height: 348,
        fontSize: 25,
        radius: 22,
        color: "#1e293b",
        bgColor: "rgba(255, 255, 255, 0.90)",
        borderColor: "rgba(124, 129, 255, 0.36)",
        visible: true,
      },
      footer: {
        x: 48,
        y: 976,
        maxWidth: 824,
        fontSize: 22,
        visible: true,
      },
      progressBar: {
        visible: true,
        height: 6,
        color: "#7c81ff",
        bgColor: "rgba(124, 129, 255, 0.22)",
      },
    },
  },
  "maigen-circle": {
    schemaVersion: 1,
    id: "maigen-circle",
    name: "mai-gen CiRCLE (2026主题)",
    author: "Nick-bit233 (mai-gen-videob50) / maimai Score Hub",
    version: "1.0.0",
    description:
      "maimai DX CiRCLE 2026 visual theme adapted from Nick-bit233/mai-gen-videob50 with orbital pink/lime backdrop, CiRCLE OP/ED frame, cabinet mascot stage, and sprite score cards.",
    layoutPreset: "maigen",
    baseWidth: 1920,
    baseHeight: 1080,
    colors: {
      title: "#ffffff",
      subText: "#ffffff",
      mutedText: "#fce7f3",
      rating: "#fde047",
      b15Accent: "#002de8",
      b35Accent: "#ff5db1",
      cardBg: "rgba(44, 10, 56, 0.80)",
      cardBorder: "rgba(255, 255, 255, 0.42)",
      commentBg: "rgba(44, 10, 56, 0.62)",
      stageRing: "rgba(118, 118, 118, 0.55)",
      difficulties: { ...DEFAULT_DIFF_COLORS },
    },
    background: {
      mode: "image",
      image: "assets/bg_circle.jpg",
      blurPx: 0,
      brightness: 0.88,
      saturate: 1.04,
      vignetteEnabled: false,
      contentFrameImage: "assets/content_base_maimai.png",
      introBgImage: "assets/intro_base_maimai_circle.png",
      introTextStyle: {
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 5,
        fontSize: 44,
        align: "center",
      },
      gradientStops: ["#ff79c6", "#ffaede", "#ffd7ef"],
    },
    chartStage: {
      x: 175,
      y: 355,
      size: 540,
      clipCircle: true,
      backdropColor: "rgba(8, 12, 22, 0.96)",
      ringColor: "rgba(118, 118, 118, 0.65)",
      ringWidth: 2,
    },
    maigenCard: {
      x: 940,
      y: 170,
      scale: 0.55,
      headerX: 940,
      headerY: 100,
      headerFontSize: 50,
      headerStrokeColor: "#000000",
      headerStrokeWidth: 6,
      cardBgByDifficulty: {
        "0": "assets/cards/0.png",
        "1": "assets/cards/1.png",
        "2": "assets/cards/2.png",
        "3": "assets/cards/3.png",
        "4": "assets/cards/4.png",
      },
      achievementNumberDir: "assets/numbers/achievement",
      levelNumberDir: "assets/numbers/level",
      starImages: {
        "0": "assets/stars/0.png",
        "1": "assets/stars/1.png",
        "3": "assets/stars/3.png",
        "5": "assets/stars/5.png",
      },
    },
    slots: {
      ...DEFAULT_SLOTS,
      topBadges: { x: 940, y: 100, visible: true },
      jacket: { x: 964, y: 199, size: 219, radius: 8, visible: true },
      rankBadge: { imageDir: "assets/badges/", visible: true },
      statusBadges: { imageDir: "assets/badges/", visible: true },
      commentBox: {
        x: 1037,
        y: 608,
        width: 710,
        height: 355,
        fontSize: 28,
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 4,
        visible: true,
      },
      footer: {
        x: 960,
        y: 1044,
        maxWidth: 880,
        fontSize: 21,
        color: "#ffffff",
        strokeColor: "#000000",
        strokeWidth: 4,
        visible: true,
      },
      progressBar: {
        visible: true,
        height: 6,
        color: "#002de8",
        bgColor: "rgba(0, 0, 0, 0.25)",
      },
    },
  },
};

/**
 * Returns one of the built-in skin manifests.
 * Any legacy preset ("dark-neon", "frost-glass", "arcade-prism") or unknown ID
 * gracefully falls back to `"maigen-prism"` without throwing.
 */
export function getBuiltinSkinManifest(preset?: string): SkinManifest {
  if (preset && preset in BUILTIN_SKIN_MANIFESTS) {
    return BUILTIN_SKIN_MANIFESTS[preset as ThemePresetId];
  }
  return BUILTIN_SKIN_MANIFESTS["maigen-prism"];
}

export function normalizeSkinManifest(
  raw: Partial<SkinManifest> | null | undefined,
  fallbackPreset: string = "maigen-prism",
): SkinManifest {
  if (!raw || typeof raw !== "object") {
    return getBuiltinSkinManifest(fallbackPreset);
  }

  let base: SkinManifest;
  if (raw.id && raw.id in BUILTIN_SKIN_MANIFESTS) {
    base = BUILTIN_SKIN_MANIFESTS[raw.id as ThemePresetId];
  } else if (raw.layoutPreset === "scorehub") {
    base = BUILTIN_SKIN_MANIFESTS["scorehub-card"];
  } else if (raw.layoutPreset === "maigen") {
    base = BUILTIN_SKIN_MANIFESTS["maigen-prism"];
  } else if (raw.layoutPreset === "classic" || (!raw.layoutPreset && !raw.maigenCard && !raw.scorehub && raw.id)) {
    base = CLASSIC_CUSTOM_BASE;
  } else {
    base = getBuiltinSkinManifest(fallbackPreset);
  }

  const baseSlots = base.slots ?? DEFAULT_SLOTS;
  const mergedSlots: SkinSlotsConfig = {
    topBadges: { ...DEFAULT_SLOTS.topBadges, ...(baseSlots.topBadges ?? {}), ...(raw.slots?.topBadges ?? {}) },
    jacket: { ...DEFAULT_SLOTS.jacket, ...(baseSlots.jacket ?? {}), ...(raw.slots?.jacket ?? {}) },
    meta: { ...DEFAULT_SLOTS.meta, ...(baseSlots.meta ?? {}), ...(raw.slots?.meta ?? {}) },
    title: { ...DEFAULT_SLOTS.title, ...(baseSlots.title ?? {}), ...(raw.slots?.title ?? {}) },
    artist: { ...DEFAULT_SLOTS.artist, ...(baseSlots.artist ?? {}), ...(raw.slots?.artist ?? {}) },
    scoreCard: { ...DEFAULT_SLOTS.scoreCard, ...(baseSlots.scoreCard ?? {}), ...(raw.slots?.scoreCard ?? {}) },
    achievement: { ...DEFAULT_SLOTS.achievement, ...(baseSlots.achievement ?? {}), ...(raw.slots?.achievement ?? {}) },
    rankBadge: { ...DEFAULT_SLOTS.rankBadge, ...(baseSlots.rankBadge ?? {}), ...(raw.slots?.rankBadge ?? {}) },
    rating: { ...DEFAULT_SLOTS.rating, ...(baseSlots.rating ?? {}), ...(raw.slots?.rating ?? {}) },
    dxScore: { ...DEFAULT_SLOTS.dxScore, ...(baseSlots.dxScore ?? {}), ...(raw.slots?.dxScore ?? {}) },
    statusBadges: {
      ...DEFAULT_SLOTS.statusBadges,
      ...(baseSlots.statusBadges ?? {}),
      ...(raw.slots?.statusBadges ?? {}),
    },
    commentBox: { ...DEFAULT_SLOTS.commentBox, ...(baseSlots.commentBox ?? {}), ...(raw.slots?.commentBox ?? {}) },
    footer: { ...DEFAULT_SLOTS.footer, ...(baseSlots.footer ?? {}), ...(raw.slots?.footer ?? {}) },
    progressBar: { ...DEFAULT_SLOTS.progressBar, ...(baseSlots.progressBar ?? {}), ...(raw.slots?.progressBar ?? {}) },
  };

  return {
    schemaVersion: 1,
    id: raw.id || base.id,
    name: raw.name || raw.id || base.name,
    author: raw.author ?? base.author,
    version: raw.version ?? base.version,
    description: raw.description ?? base.description,
    layoutPreset: raw.layoutPreset ?? base.layoutPreset ?? "maigen",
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
      introTextStyle: raw.background?.introTextStyle
        ? { ...(base.background.introTextStyle ?? {}), ...raw.background.introTextStyle }
        : base.background.introTextStyle,
    },
    chartStage: {
      ...base.chartStage,
      ...(raw.chartStage ?? {}),
    },
    maigenCard:
      raw.maigenCard || base.maigenCard
        ? {
            x: raw.maigenCard?.x ?? base.maigenCard?.x ?? 940,
            y: raw.maigenCard?.y ?? base.maigenCard?.y ?? 170,
            scale: raw.maigenCard?.scale ?? base.maigenCard?.scale ?? 0.55,
            headerX: raw.maigenCard?.headerX ?? base.maigenCard?.headerX,
            headerY: raw.maigenCard?.headerY ?? base.maigenCard?.headerY,
            headerFontSize: raw.maigenCard?.headerFontSize ?? base.maigenCard?.headerFontSize,
            headerStrokeColor: raw.maigenCard?.headerStrokeColor ?? base.maigenCard?.headerStrokeColor,
            headerStrokeWidth: raw.maigenCard?.headerStrokeWidth ?? base.maigenCard?.headerStrokeWidth,
            cardBgByDifficulty: raw.maigenCard?.cardBgByDifficulty ?? base.maigenCard?.cardBgByDifficulty,
            achievementNumberDir: raw.maigenCard?.achievementNumberDir ?? base.maigenCard?.achievementNumberDir,
            levelNumberDir: raw.maigenCard?.levelNumberDir ?? base.maigenCard?.levelNumberDir,
            starImages: raw.maigenCard?.starImages ?? base.maigenCard?.starImages,
          }
        : undefined,
    scorehub:
      raw.scorehub || base.scorehub
        ? {
            ...(base.scorehub ?? {}),
            ...(raw.scorehub ?? {}),
          }
        : undefined,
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
  if (achievement >= 800_000) return { label: "A", color: "#94a3b8" };
  if (achievement >= 750_000) return { label: "BBB", color: "#60a5fa" };
  if (achievement >= 700_000) return { label: "BB", color: "#60a5fa" };
  if (achievement >= 600_000) return { label: "B", color: "#60a5fa" };
  if (achievement >= 500_000) return { label: "C", color: "#94a3b8" };
  return { label: "D", color: "#94a3b8" };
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

function getDxStarAssetTier(stars: number): string {
  if (stars >= 5) return "5";
  if (stars >= 3) return "3";
  if (stars >= 1) return "1";
  return "0";
}

function findScoreHubRatingTierKey(rating: number): string {
  if (rating < 1000) return "01";
  if (rating < 2000) return "02";
  if (rating < 4000) return "03";
  if (rating < 7000) return "04";
  if (rating < 10000) return "05";
  if (rating < 12000) return "06";
  if (rating < 13000) return "07";
  if (rating < 14000) return "08";
  if (rating < 14500) return "09";
  if (rating < 15000) return "10";
  return "11";
}

function formatFcBadge(fc: string | null): { text: string; bg: string } | null {
  switch (fc?.toLowerCase()) {
    case "app":
    case "ap+":
      return { text: "AP+", bg: "#f59e0b" };
    case "ap":
      return { text: "AP", bg: "#f97316" };
    case "fcp":
    case "fc+":
      return { text: "FC+", bg: "#10b981" };
    case "fc":
      return { text: "FC", bg: "#22c55e" };
    default:
      return null;
  }
}

function formatFsBadge(fs: string | null): { text: string; bg: string } | null {
  switch (fs?.toLowerCase()) {
    case "fsdp":
    case "fsd+":
    case "fdxp":
    case "fdx+":
      return { text: "FDX+", bg: "#f59e0b" };
    case "fsd":
    case "fdx":
      return { text: "FDX", bg: "#eab308" };
    case "fsp":
    case "fs+":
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

function drawStyledText(
  ctx: SkinCanvasContext,
  text: string,
  x: number,
  y: number,
  strokeColor?: string,
  strokeWidth?: number,
): void {
  if (!text) return;
  if (strokeColor && strokeWidth && strokeWidth > 0) {
    ctx.lineJoin = "round";
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = strokeColor;
    ctx.strokeText(text, x, y);
  }
  ctx.fillText(text, x, y);
}

function drawTruncatedText(
  ctx: SkinCanvasContext,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  strokeColor?: string,
  strokeWidth?: number,
): void {
  if (!text) return;
  if (ctx.measureText(text).width <= maxWidth) {
    drawStyledText(ctx, text, x, y, strokeColor, strokeWidth);
    return;
  }
  let s = text;
  while (s.length > 1 && ctx.measureText(s + "…").width > maxWidth) {
    s = s.slice(0, -1);
  }
  drawStyledText(ctx, s + "…", x, y, strokeColor, strokeWidth);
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

/**
 * Draws a crisp stylized player avatar placeholder inside a rounded square when no avatar image is loaded.
 */
function drawAvatarPlaceholderVector(ctx: SkinCanvasContext, x: number, y: number, size: number): void {
  ctx.save();
  roundRectPath(ctx, x, y, size, size, 12);
  const g = ctx.createLinearGradient(x, y, x + size, y + size);
  g.addColorStop(0, "#6366f1");
  g.addColorStop(0.55, "#8b5cf6");
  g.addColorStop(1, "#ec4899");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // Subtle highlight ring
  ctx.beginPath();
  ctx.arc(x + size * 0.5, y + size * 0.38, size * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x + size * 0.5, y + size * 0.95, size * 0.36, Math.PI, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x, y, size, size, 12);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.restore();
}

/**
 * 1:1 Replica of maimai Score Hub's Profile Nameplate (姓名框) from `score-export.profile-renderer.ts`.
 * Native coordinate system: 800x130, positioned at `(x, y)` and scaled by `scale`.
 */
function drawScoreHubNameplate(
  ctx: SkinCanvasContext,
  user: B50User,
  assets: SkinLoadedAssets | undefined,
  fonts: { sans: string; num: string },
  x: number,
  y: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft outer shadow behind the 800x130 plate
  ctx.save();
  roundRectPath(ctx, 0, 0, 800, 130, 12);
  ctx.shadowColor = "rgba(30, 27, 75, 0.28)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = "#1e1b4b";
  ctx.fill();
  ctx.restore();

  // 1. Plate background (`UI_Plate_300501.png`, 800x130)
  ctx.save();
  roundRectPath(ctx, 0, 0, 800, 130, 12);
  ctx.clip();
  if (isDrawableReady(assets?.plateImage)) {
    ctx.drawImage(assets.plateImage, 0, 0, 800, 130);
  } else {
    const pg = ctx.createLinearGradient(0, 0, 800, 130);
    pg.addColorStop(0, "#1e1b4b");
    pg.addColorStop(0.5, "#312e81");
    pg.addColorStop(1, "#581c87");
    ctx.fillStyle = pg;
    ctx.fillRect(0, 0, 800, 130);
  }
  ctx.restore();

  // Crisp white outer plate border
  ctx.save();
  roundRectPath(ctx, 0, 0, 800, 130, 12);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.stroke();
  ctx.restore();

  // 2. Square Avatar at (5, 5, 120, 120) — exact Score Hub coords (PX+5, 65 -> local 5, 5)
  if (isDrawableReady(assets?.avatarPlaceholderImage)) {
    ctx.save();
    roundRectPath(ctx, 5, 5, 120, 120, 10);
    ctx.clip();
    ctx.drawImage(assets.avatarPlaceholderImage, 5, 5, 120, 120);
    ctx.restore();
  } else {
    drawAvatarPlaceholderVector(ctx, 5, 5, 120);
  }

  // 3. DX Rating Bar at (135, 12, 186, 35) + 5 Rating Digits at (220 + 15*n, 20, 17, 20)
  const tierKey = findScoreHubRatingTierKey(user.rating);
  const ratingBarImg = assets?.ratingBars?.[tierKey] ?? assets?.ratingBars?.["11"];
  if (isDrawableReady(ratingBarImg)) {
    ctx.drawImage(ratingBarImg, 135, 12, 186, 35);
  } else {
    ctx.save();
    roundRectPath(ctx, 135, 12, 186, 35, 10);
    const rg = ctx.createLinearGradient(135, 12, 321, 12);
    rg.addColorStop(0, "#f472b6");
    rg.addColorStop(0.35, "#fbbf24");
    rg.addColorStop(0.7, "#34d399");
    rg.addColorStop(1, "#38bdf8");
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `800 12px ${fonts.num}`;
    ctx.fillStyle = "#1e1b4b";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("DX RATING", 143, 30);
    ctx.restore();
  }

  const ratingStr = String(Math.max(0, Math.round(user.rating))).padStart(5, "0");
  const hasRatingDigits =
    assets?.ratingDigits && Array.from(ratingStr).every((d) => isDrawableReady(assets.ratingDigits?.[d]));
  if (hasRatingDigits && assets?.ratingDigits) {
    for (let n = 0; n < ratingStr.length; n++) {
      const digitImg = assets.ratingDigits[ratingStr[n]];
      ctx.drawImage(digitImg, 220 + 15 * n, 20, 17, 20);
    }
  } else {
    ctx.save();
    ctx.font = `900 18px ${fonts.num}`;
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    drawStyledText(ctx, String(user.rating), 312, 30, "#000000", 3);
    ctx.restore();
  }

  // 4. Class Rank badge at (320, 0, 90, 54)
  if (isDrawableReady(assets?.classRankImage)) {
    ctx.drawImage(assets.classRankImage, 320, 0, 90, 54);
  }

  // 5. Username box (`Name.png`) at (135, 55) + username text at (145, 75)
  if (isDrawableReady(assets?.nameBgImage)) {
    const { w, h } = getImageSize(assets.nameBgImage);
    ctx.drawImage(assets.nameBgImage, 135, 55, w, h);
  } else {
    ctx.save();
    roundRectPath(ctx, 135, 55, 270, 38, 8);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#c2410c";
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.font = `700 24px ${fonts.sans}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#0f172a";
  drawTruncatedText(ctx, user.displayName || "PLAYER", 145, 75, 250);
  ctx.restore();

  // 6. Rainbow Title Bar (`UI_CMN_Shougou_Rainbow.png`) at (135, 100, 270, 27) + centered title at (270, 113)
  if (isDrawableReady(assets?.shougouImage)) {
    ctx.drawImage(assets.shougouImage, 135, 100, 270, 27);
  } else {
    ctx.save();
    roundRectPath(ctx, 135, 100, 270, 27, 13);
    const sg = ctx.createLinearGradient(135, 100, 405, 100);
    sg.addColorStop(0, "#fecdd3");
    sg.addColorStop(0.35, "#fef08a");
    sg.addColorStop(0.65, "#bbf7d0");
    sg.addColorStop(1, "#bae6fd");
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#f97316";
    ctx.stroke();
    ctx.restore();
  }
  const titleLabel = user.title?.trim() || `B35 ${user.b35Sum} + B15 ${user.b15Sum}`;
  ctx.save();
  ctx.font = `700 13px ${fonts.sans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0, 0, 0, 0.82)";
  drawTruncatedText(ctx, titleLabel, 270, 113.5, 246);
  ctx.restore();

  ctx.restore();
}

/**
 * 1:1 Replica of maimai Score Hub's Best 50 Score Card (`264x109`) from `score-export.card-renderer.ts`.
 * Drawn at `(x, y)` scaled cleanly by `scale` (e.g. `3.12` -> `824x340px` crisp 1080p!).
 */
function drawScoreHubB50Card(
  ctx: SkinCanvasContext,
  entry: B50Entry,
  coverImg: SkinDrawableImage | null,
  assets: SkinLoadedAssets | undefined,
  fonts: { sans: string; num: string },
  x: number,
  y: number,
  scale: number,
  showDxScore: boolean,
): void {
  const diffIdx = Math.max(0, Math.min(4, entry.chartIndex ?? 3));
  const levelColor = SCOREHUB_LEVEL_COLORS[diffIdx] ?? "#9a15ff";
  const idColor = SCOREHUB_ID_COLORS[diffIdx] ?? "#9f51dc";
  const textColor = diffIdx === 4 ? "#8a00e2" : "#ffffff";

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft elevation shadow matching Score Hub UI
  ctx.save();
  roundRectPath(ctx, 0, 0, 264, 109, 8);
  ctx.shadowColor = "rgba(30, 27, 75, 0.25)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = levelColor;
  ctx.fill();
  ctx.restore();

  // 1. Per-difficulty card background (`b50_score_{basic..remaster}.png`, 264x109)
  const diffBg = assets?.cardBgByDifficulty?.[String(diffIdx)];
  if (isDrawableReady(diffBg)) {
    ctx.drawImage(diffBg, 0, 0, 264, 109);
  } else {
    ctx.save();
    roundRectPath(ctx, 0, 0, 264, 109, 8);
    ctx.fillStyle = levelColor;
    ctx.fill();
    // Bottom white badge strip
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 77, 264, 32);
    // Thin white title separator
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(91, 24, 169, 2);
    ctx.restore();
  }

  // 2. Jacket cover at (12, 12, 75, 75) — exact score-export.card-renderer.ts:100-105
  if (isDrawableReady(coverImg)) {
    ctx.drawImage(coverImg, 12, 12, 75, 75);
  } else {
    ctx.save();
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(12, 12, 75, 75);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `700 10px ${fonts.sans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("No Cover", 49.5, 49.5);
    ctx.restore();
  }

  // 3. Song title at (93, 14), maxW = 163 — exact line 120-124
  ctx.save();
  ctx.font = `700 14px ${fonts.sans}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = textColor;
  drawTruncatedText(ctx, entry.title, 93, 14, 163);

  // 4. Achievement score at (93, 38) — exact line 126-129
  const scoreText = entry.score || `${(entry.achievement / 10000).toFixed(4)}%`;
  ctx.font = `800 22px ${fonts.num}`;
  ctx.fillStyle = textColor;
  ctx.fillText(scoreText, 93, 38);

  // 5. Constant → Rating at (93, 65) + DX Score at (219, 65) — exact line 131-152
  const ds = Number.isFinite(entry.detailLevel) ? entry.detailLevel.toFixed(1) : entry.level;
  const ra = Math.round(entry.rating);
  const dxScoreText =
    showDxScore && entry.dxScore != null && entry.dxScoreMax != null
      ? `${entry.dxScore}/${entry.dxScoreMax}`
      : showDxScore && entry.dxScore != null
        ? String(entry.dxScore)
        : null;
  ctx.font = `700 15px ${fonts.num}`;
  ctx.textAlign = "left";
  drawTruncatedText(ctx, `${ds} → ${ra}`, 93, 65, dxScoreText ? 112 : 163);
  if (dxScoreText) {
    ctx.textAlign = "center";
    ctx.fillText(dxScoreText, 219, 65);
  }
  ctx.restore();

  // 6. Chart Type badge (`DX.png` / `SD.png`) at (51, 91, 37, 14) — exact line 154-165
  const typeCode = entry.type === "dx" ? "DX" : "STD";
  const typeImg = lookupBadgeImage(assets, typeCode);
  if (typeImg) {
    ctx.drawImage(typeImg, 51, 91, 37, 14);
  } else {
    ctx.save();
    roundRectPath(ctx, 51, 91, 34, 14, 3);
    ctx.fillStyle = entry.type === "dx" ? "#f97316" : "#3b82f6";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 9px ${fonts.num}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(typeCode, 68, 98);
    ctx.restore();
  }

  // 7. Rank icon (`UI_TTR_Rank_*.png`) at (92, 78, 63, 28) — exact line 167-178
  const rankInfo = getRankInfo(entry.achievement);
  const rankImg = lookupBadgeImage(assets, rankInfo.label);
  if (rankImg) {
    ctx.drawImage(rankImg, 92, 78, 63, 28);
  } else {
    ctx.save();
    ctx.font = `900 16px ${fonts.num}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#f59e0b";
    drawStyledText(ctx, rankInfo.label, 98, 84, "#000000", 1.5);
    ctx.restore();
  }

  // 8. FC badge at (154, 77, 34, 34) — exact line 180-198
  const fcBadge = formatFcBadge(entry.fc);
  if (fcBadge) {
    const fcImg = lookupBadgeImage(assets, fcBadge.text);
    if (fcImg) {
      ctx.drawImage(fcImg, 154, 77, 34, 34);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(171, 94, 14, 0, Math.PI * 2);
      ctx.fillStyle = fcBadge.bg;
      ctx.fill();
      ctx.font = `800 9px ${fonts.num}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(fcBadge.text, 171, 94);
      ctx.restore();
    }
  }

  // 9. FS badge at (185, 77, 34, 34) — exact line 200-218
  const fsBadge = formatFsBadge(entry.fs);
  if (fsBadge) {
    const fsImg = lookupBadgeImage(assets, fsBadge.text);
    if (fsImg) {
      ctx.drawImage(fsImg, 185, 77, 34, 34);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(202, 94, 14, 0, Math.PI * 2);
      ctx.fillStyle = fsBadge.bg;
      ctx.fill();
      ctx.font = `800 8px ${fonts.num}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(fsBadge.text, 202, 94);
      ctx.restore();
    }
  }

  // 10. DX Star Gauge (`UI_GAM_Gauge_DXScoreIcon_0{1..5}.png`) at (217, 80, 47, 26) — exact line 220-225
  const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
  if (showDxScore && stars > 0) {
    const dxStarImg = assets?.dxStars?.[String(stars)];
    if (isDrawableReady(dxStarImg)) {
      ctx.drawImage(dxStarImg, 217, 80, 47, 26);
    } else {
      ctx.save();
      ctx.font = `700 10px ${fonts.sans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = stars >= 5 ? "#f59e0b" : stars >= 3 ? "#fb923c" : "#22c55e";
      ctx.fillText("★".repeat(stars), 240, 93);
      ctx.restore();
    }
  }

  // 11. Song ID at (26, 98), centered, color = ID_COLORS[diffIdx] — exact line 227-231
  ctx.save();
  ctx.font = `700 13px ${fonts.num}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = idColor;
  ctx.fillText(entry.musicId, 26, 98);
  ctx.restore();

  ctx.restore();
}

/**
 * Official Score Hub footer bar (`design.png` + stroked "Generated by MaiScoreHub").
 */
function drawScoreHubFooterBar(
  ctx: SkinCanvasContext,
  assets: SkinLoadedAssets | undefined,
  fonts: { sans: string; num: string },
  x: number,
  y: number,
  w: number,
  h: number,
  creditText = "Generated by MaiScoreHub",
): void {
  ctx.save();
  if (isDrawableReady(assets?.designBarImage)) {
    ctx.drawImage(assets.designBarImage, x, y, w, h);
  } else {
    roundRectPath(ctx, x, y + 6, w, h - 12, (h - 12) / 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2dd4bf";
    ctx.stroke();
  }
  ctx.font = `800 22px ${fonts.sans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#7c81ff";
  drawStyledText(ctx, creditText, x + w / 2, y + h / 2 + 1, "#ffffff", 5);
  ctx.restore();
}

/**
 * Renders the 1:1 maimai Score Hub B50 Card + Profile Nameplate + Comment Box + Credit Bar.
 */
function renderScoreHubBackdropContent(
  ctx: SkinCanvasContext,
  params: RenderClipBackdropParams,
  metrics: SkinStageMetrics,
  fonts: { sans: string; num: string },
  t: B50ThemeConfig,
): void {
  const { entry, user, orderIndex, totalCount, coverImg, manifest, assets } = params;
  const sh = manifest.scorehub ?? {};
  const diffIdx = Math.max(0, Math.min(4, entry.chartIndex ?? 3));
  const diff = resolveDiffMeta(diffIdx, manifest);
  const sectionLabel = entry.section === "b15" ? "NEW B15" : "OLD B35";

  // Subtle pastel outer glow behind the right circular chart stage
  const stage = manifest.chartStage;
  const stageCx = stage.x + stage.size / 2;
  const stageCy = stage.y + stage.size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(stageCx, stageCy, stage.size * 0.504, 0, Math.PI * 2);
  ctx.shadowColor = "rgba(99, 102, 241, 0.35)";
  ctx.shadowBlur = 28;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.restore();

  // 1. Top-Left 1:1 Score Hub Profile Nameplate (姓名框)
  const plateX = sh.plateX ?? 48;
  const plateY = sh.plateY ?? 38;
  const plateScale = sh.plateScale ?? 1.03;
  drawScoreHubNameplate(ctx, user, assets, fonts, plateX, plateY, plateScale);

  // 2. Section & Rank Bar between Nameplate (bottom ~172) and B50 Card (top 244)
  const stripX = 48;
  const stripY = 190;
  const stripW = 824;
  ctx.save();
  const drawTagPill = (px: number, text: string, bg: string, fg: string): number => {
    ctx.font = `800 20px ${fonts.num}`;
    const tw = ctx.measureText(text).width;
    const pw = tw + 30;
    const ph = 38;
    roundRectPath(ctx, px, stripY, pw, ph, 19);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + 15, stripY + ph / 2 + 1);
    return px + pw + 12;
  };
  let curX = stripX;
  curX = drawTagPill(curX, `${sectionLabel}  #${entry.rank}`, metrics.accentColor, "#ffffff");
  drawTagPill(
    curX,
    `${diff.label}  ${entry.detailLevel.toFixed(1)}`,
    SCOREHUB_LEVEL_COLORS[diffIdx] ?? diff.bg,
    diffIdx === 1 || diffIdx === 4 ? "#1e1b4b" : "#ffffff",
  );

  // Right-side B35+B15 & clip counter in crisp white-stroked dark indigo
  ctx.font = `800 21px ${fonts.num}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#1e1b4b";
  drawStyledText(
    ctx,
    `B35 ${user.b35Sum} + B15 ${user.b15Sum}   ·   ${orderIndex} / ${totalCount}`,
    stripX + stripW,
    stripY + 19,
    "rgba(255, 255, 255, 0.92)",
    5,
  );
  ctx.restore();

  // 3. Mid-Left 1:1 Scaled Score Hub B50 Card (264x109 * 3.12 = 824x340)
  const cardX = sh.cardX ?? 48;
  const cardY = sh.cardY ?? 244;
  const cardScale = sh.cardScale ?? 3.12;
  drawScoreHubB50Card(ctx, entry, coverImg, assets, fonts, cardX, cardY, cardScale, t.showDxScore !== false);

  // 4. Bottom-Left Score Hub Frosted Comment & Song Metadata Card
  const commentSlot = manifest.slots.commentBox ?? {};
  if (commentSlot.visible !== false) {
    const cX = commentSlot.x ?? 48;
    const cY = commentSlot.y ?? 608;
    const cW = commentSlot.width ?? 824;
    const cH = commentSlot.height ?? 348;
    const cR = commentSlot.radius ?? 22;

    ctx.save();
    roundRectPath(ctx, cX, cY, cW, cH, cR);
    ctx.shadowColor = "rgba(30, 27, 75, 0.14)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = commentSlot.bgColor || "rgba(255, 255, 255, 0.90)";
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, cX, cY, cW, cH, cR);
    ctx.lineWidth = 2;
    ctx.strokeStyle = commentSlot.borderColor || "rgba(124, 129, 255, 0.36)";
    ctx.stroke();

    // Left difficulty color strip
    ctx.save();
    roundRectPath(ctx, cX, cY, cW, cH, cR);
    ctx.clip();
    ctx.fillStyle = SCOREHUB_LEVEL_COLORS[diffIdx] ?? "#7c81ff";
    ctx.fillRect(cX, cY, 8, cH);
    ctx.restore();

    // Compact metadata header strip inside card
    const padL = cX + 28;
    const innerW = cW - 52;
    const metaY = cY + 20;
    const drawMetaChip = (mx: number, label: string, val: string, maxW: number) => {
      ctx.font = `700 13px ${fonts.num}`;
      ctx.fillStyle = "#6366f1";
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText(label, mx, metaY);
      ctx.font = `700 20px ${fonts.sans}`;
      ctx.fillStyle = "#1e1b4b";
      drawTruncatedText(ctx, val || "—", mx, metaY + 18, maxW);
    };

    const showCharter = t.showCharter !== false;
    if (showCharter) {
      drawMetaChip(padL, "ARTIST", entry.artist, 250);
      drawMetaChip(padL + 266, "VERSION", entry.version, 210);
      drawMetaChip(padL + 492, "BPM", String(entry.bpm), 92);
      drawMetaChip(padL + 596, "NOTES DESIGNER", entry.charter, innerW - 596);
    } else {
      drawMetaChip(padL, "ARTIST", entry.artist, 340);
      drawMetaChip(padL + 360, "VERSION", entry.version, 260);
      drawMetaChip(padL + 640, "BPM", String(entry.bpm), innerW - 640);
    }

    // Subtle divider line
    const divY = cY + 76;
    ctx.fillStyle = "rgba(124, 129, 255, 0.22)";
    ctx.fillRect(padL, divY, innerW, 2);

    const hasComment = Boolean(entry.comment && entry.comment.trim());
    const defaultFs = commentSlot.fontSize ?? 25;
    const commentFs =
      t.commentFontSize && t.commentFontSize !== DEFAULT_THEME.commentFontSize
        ? Math.max(18, Math.min(34, t.commentFontSize))
        : defaultFs;

    if (hasComment && entry.comment) {
      // Indigo vertical quote accent bar
      roundRectPath(ctx, padL, divY + 20, 5, cH - 116, 3);
      ctx.fillStyle = "#7c81ff";
      ctx.fill();

      ctx.font = `600 ${commentFs}px ${fonts.sans}`;
      ctx.fillStyle = commentSlot.color || "#1e293b";
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      const lineH = Math.round(commentFs + 11);
      const maxLines = Math.max(1, Math.floor((cH - 116) / lineH));
      const lines = wrapTextLines(ctx, entry.comment.trim(), innerW - 26, maxLines);
      lines.forEach((line, i) => {
        ctx.fillText(line, padL + 20, divY + 20 + i * lineH);
      });
    } else {
      // Clean Score Hub stat summary when comment is empty
      const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
      const dxPct =
        entry.dxScore != null && entry.dxScoreMax && entry.dxScoreMax > 0
          ? `${((entry.dxScore / entry.dxScoreMax) * 100).toFixed(2)}%`
          : "—";
      const summaryRows = [
        { k: "曲目", v: entry.title },
        { k: "评级 / 单曲 Rating", v: `${getRankInfo(entry.achievement).label}  ·  ${entry.rating}  (${entry.detailLevel.toFixed(1)})` },
        {
          k: "DX 分数",
          v:
            entry.dxScore != null && entry.dxScoreMax != null
              ? `${entry.dxScore} / ${entry.dxScoreMax} (${dxPct})  ${"★".repeat(stars)}${"☆".repeat(5 - stars)}`
              : "—",
        },
        { k: "谱面编号", v: `#${entry.musicId}  ·  ${entry.type === "dx" ? "DX 谱面" : "标准谱面"}` },
      ];
      summaryRows.forEach((row, i) => {
        const ry = divY + 22 + i * 60;
        ctx.font = `700 15px ${fonts.sans}`;
        ctx.fillStyle = "#64748b";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(row.k, padL, ry);
        ctx.font = `700 22px ${fonts.sans}`;
        ctx.fillStyle = "#1e1b4b";
        drawTruncatedText(ctx, row.v, padL, ry + 20, innerW);
      });
    }

    ctx.restore();
  }

  // 5. Official Score Hub `design.png` Credit Bar at bottom-left
  const footerSlot = manifest.slots.footer ?? {};
  if (footerSlot.visible !== false) {
    const fX = footerSlot.x ?? 48;
    const fY = footerSlot.y ?? 976;
    const fW = footerSlot.maxWidth ?? 824;
    drawScoreHubFooterBar(ctx, assets, fonts, fX, fY, fW, 74, "Generated by MaiScoreHub");
  }
}

/**
 * Renders the authentic `Nick-bit233/mai-gen-videob50` content frame, AchievementBase sprite card,
 * stroked B15/B35 header, stroked "心得&感受" comment box, and footer in 1920x1080 base coords.
 */
function renderMaigenBackdropContent(
  ctx: SkinCanvasContext,
  params: RenderClipBackdropParams,
  metrics: SkinStageMetrics,
  fonts: { sans: string; num: string },
  t: B50ThemeConfig,
): void {
  const { entry, user, orderIndex, totalCount, coverImg, manifest, assets } = params;
  const baseW = metrics.baseWidth;
  const baseH = metrics.baseHeight;
  const diffIdx = Math.max(0, Math.min(4, entry.chartIndex ?? 3));
  const diff = resolveDiffMeta(diffIdx, manifest);
  const rankInfo = getRankInfo(entry.achievement);
  const mc = manifest.maigenCard ?? { x: 940, y: 170, scale: 0.55 };

  // 1. Draw 1920x1080 cabinet mascot + "心得&感受" board frame (`content_base_maimai.png`)
  if (isDrawableReady(assets?.contentFrameImage)) {
    ctx.save();
    ctx.drawImage(assets.contentFrameImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

  // 2. Top-right section header ("B15 #1" / "B35 #35" + sequence counter)
  const headerX = mc.headerX ?? 940;
  const headerY = mc.headerY ?? 100;
  const headerFs = mc.headerFontSize ?? 50;
  const headerStroke = mc.headerStrokeColor ?? "#000000";
  const headerStrokeW = mc.headerStrokeWidth ?? 6;
  const sectionTag = entry.section === "b15" ? "B15" : "B35";

  ctx.save();
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.font = `900 ${headerFs}px ${fonts.num}`;
  ctx.fillStyle = "#ffffff";
  drawStyledText(ctx, `${sectionTag} #${entry.rank}`, headerX, headerY, headerStroke, headerStrokeW);

  const seqLabel = `${orderIndex} / ${totalCount}`;
  ctx.font = `800 28px ${fonts.num}`;
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  drawStyledText(ctx, seqLabel, Math.min(baseW - 60, mc.x + Math.round(1609 * mc.scale)), headerY + 18, headerStroke, 4);
  ctx.restore();

  // 3. Authentic 1609x504 AchievementBase Score Card scaled by `mc.scale` (0.55 -> 885x277)
  const cardBgImg =
    (assets?.cardBgByDifficulty?.[String(diffIdx)] &&
    isDrawableReady(assets.cardBgByDifficulty[String(diffIdx)])
      ? assets.cardBgByDifficulty[String(diffIdx)]
      : null) ??
    (isDrawableReady(assets?.cardBgImage) ? assets.cardBgImage : null);

  ctx.save();
  ctx.translate(mc.x, mc.y);
  ctx.scale(mc.scale, mc.scale);

  if (cardBgImg) {
    ctx.drawImage(cardBgImg, 0, 0, 1609, 504);
  } else {
    roundRectPath(ctx, 0, 0, 1609, 504, 28);
    ctx.fillStyle = diff.bg;
    ctx.fill();
    roundRectPath(ctx, 510, 126, 1050, 74, 18);
    ctx.fillStyle = "#0b3569";
    ctx.fill();
    roundRectPath(ctx, 670, 224, 770, 150, 26);
    ctx.fillStyle = "#0b3569";
    ctx.fill();
  }

  // Jacket at (44, 53, 399x399)
  ctx.save();
  roundRectPath(ctx, 44, 53, 399, 399, 8);
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  if (isDrawableReady(coverImg)) {
    ctx.clip();
    ctx.drawImage(coverImg, 44, 53, 399, 399);
  }
  ctx.restore();

  // Chart Type (`DX` / `STD`) at (1200, 75, 180x50)
  const chartTypeCode = entry.type === "dx" ? "DX" : "STD";
  const typeImg = lookupBadgeImage(assets, chartTypeCode);
  if (typeImg) {
    ctx.drawImage(typeImg, 1200, 75, 180, 50);
  } else {
    ctx.save();
    roundRectPath(ctx, 1220, 76, 140, 46, 12);
    ctx.fillStyle = entry.type === "dx" ? "#fb923c" : "#3b82f6";
    ctx.fill();
    ctx.font = `900 28px ${fonts.num}`;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(chartTypeCode, 1290, 99);
    ctx.restore();
  }

  // Difficulty constant (`DsLoader`) at (1405, -55) scaled 1.5x
  const dsStr = Number.isFinite(entry.detailLevel) ? entry.detailLevel.toFixed(1) : "0.0";
  const [dsInt, dsDec = "0"] = dsStr.split(".");
  const lvDigits = assets?.levelDigits;
  const hasLevelSprites =
    lvDigits &&
    isDrawableReady(lvDigits[`${diffIdx}/${dsDec}`]) &&
    (dsInt.length === 1
      ? isDrawableReady(lvDigits[`${diffIdx}/${dsInt}`])
      : isDrawableReady(lvDigits[`${diffIdx}/${dsInt[0]}`]) &&
        isDrawableReady(lvDigits[`${diffIdx}/${dsInt[1]}`]));

  ctx.save();
  ctx.translate(1405, -55);
  ctx.scale(1.5, 1.5);
  if (hasLevelSprites && lvDigits) {
    if (dsInt.length === 1) {
      const img = lvDigits[`${diffIdx}/${dsInt}`];
      const { w, h } = getImageSize(img);
      ctx.drawImage(img, 48, 60, w, h);
    } else {
      const img1 = lvDigits[`${diffIdx}/${dsInt[0]}`];
      const img2 = lvDigits[`${diffIdx}/${dsInt[1]}`];
      const s1 = getImageSize(img1);
      const s2 = getImageSize(img2);
      ctx.drawImage(img1, 18, 60, s1.w, s1.h);
      ctx.drawImage(img2, 48, 60, s2.w, s2.h);
    }
    const decImg = lvDigits[`${diffIdx}/${dsDec}`];
    ctx.drawImage(decImg, 100, 79, 32, 40);
    if (Number(dsDec) >= 6 && isDrawableReady(lvDigits[`${diffIdx}/plus`])) {
      const plusImg = lvDigits[`${diffIdx}/plus`];
      const sp = getImageSize(plusImg);
      ctx.drawImage(plusImg, 75, 50, sp.w, sp.h);
    }
  } else {
    ctx.font = `900 44px ${fonts.num}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    drawStyledText(ctx, dsStr, 78, 92, "#000000", 5);
  }
  ctx.restore();

  // Song title centered at (1042, 165)
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  let titleFs = 38;
  const maxTitleW = 980;
  ctx.font = `800 ${titleFs}px ${fonts.sans}`;
  while (titleFs > 22 && ctx.measureText(entry.title).width > maxTitleW) {
    titleFs -= 2;
    ctx.font = `800 ${titleFs}px ${fonts.sans}`;
  }
  drawTruncatedText(ctx, entry.title, 1042, 165, maxTitleW);
  ctx.restore();

  // Achievement score (`AchievementLoader`) at (770, 245)
  const achStr = (entry.achievement / 10000).toFixed(4);
  const [achInt, achDec = "0000"] = achStr.split(".");
  const achDigits = assets?.achievementDigits;
  const hasAchSprites =
    achDigits &&
    Array.from(achInt + achDec).every((ch) => isDrawableReady(achDigits[ch]));

  ctx.save();
  ctx.translate(770, 245);
  if (hasAchSprites && achDigits) {
    Array.from(achInt).forEach((ch, idx) => {
      const img = achDigits[ch];
      const { w, h } = getImageSize(img);
      ctx.drawImage(img, idx * 78 + (3 - achInt.length) * 78, 0, w, h);
    });
    const decScale = 0.75;
    const decW = Math.floor(86 * decScale);
    const decH = Math.floor(118 * decScale);
    const decStep = Math.floor(86 * decScale - 5);
    const decY = Math.floor(118 * (1 - decScale) - 3);
    Array.from(achDec).forEach((ch, idx) => {
      const img = achDigits[ch];
      ctx.drawImage(img, 270 + idx * decStep, decY, decW, decH);
    });
  } else {
    ctx.font = `900 84px ${fonts.num}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#fde047";
    drawStyledText(ctx, `${achInt}.${achDec}%`, 20, 14, "#7c2d12", 8);
  }
  ctx.restore();

  // Single Rating centered at (670, 458)
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 34px ${fonts.num}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(String(entry.rating), 670, 458);
  ctx.restore();

  // DX Star icon at (820, 439, 45x45) + star count at (886, 458)
  const stars = getDxStars(entry.dxScore, entry.dxScoreMax);
  const starTier = getDxStarAssetTier(stars);
  const starImg = assets?.dxStars?.[starTier];
  if (isDrawableReady(starImg)) {
    ctx.drawImage(starImg, 820, 439, 45, 45);
  } else {
    ctx.save();
    ctx.font = `800 32px ${fonts.sans}`;
    ctx.fillStyle = stars >= 5 ? "#fbbf24" : stars >= 3 ? "#fb923c" : stars >= 1 ? "#4ade80" : "#64748b";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("★", 842, 460);
    ctx.restore();
  }
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 34px ${fonts.num}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(String(stars), 886, 458);
  ctx.restore();

  // FC / AP Combo Status at (960, 425, 70x70)
  const fcBadge = formatFcBadge(entry.fc);
  if (fcBadge) {
    const fcImg = lookupBadgeImage(assets, fcBadge.text);
    if (fcImg) {
      ctx.drawImage(fcImg, 960, 425, 70, 70);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(995, 460, 32, 0, Math.PI * 2);
      ctx.fillStyle = fcBadge.bg;
      ctx.fill();
      ctx.font = `900 22px ${fonts.num}`;
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fcBadge.text, 995, 461);
      ctx.restore();
    }
  }

  // FS / FDX Sync Status at (1040, 425, 70x70)
  const fsBadge = formatFsBadge(entry.fs);
  if (fsBadge) {
    const fsImg = lookupBadgeImage(assets, fsBadge.text);
    if (fsImg) {
      ctx.drawImage(fsImg, 1040, 425, 70, 70);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(1075, 460, 32, 0, Math.PI * 2);
      ctx.fillStyle = fsBadge.bg;
      ctx.fill();
      ctx.font = `900 18px ${fonts.num}`;
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fsBadge.text, 1075, 461);
      ctx.restore();
    }
  }

  // Rank & optional DX Score readout
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `900 42px ${fonts.num}`;
  ctx.fillStyle = rankInfo.color;
  drawStyledText(ctx, rankInfo.label, 1148, 458, "#000000", 6);
  if (t.showDxScore !== false && entry.dxScore != null) {
    const dxLabel =
      entry.dxScoreMax != null ? `DX ${entry.dxScore}/${entry.dxScoreMax}` : `DX ${entry.dxScore}`;
    ctx.font = `800 26px ${fonts.num}`;
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    drawStyledText(ctx, dxLabel, 1582, 460, "#000000", 5);
  }
  ctx.restore();

  ctx.restore();

  // 4. Player Comment inside "心得&感受" board
  const commentSlot = manifest.slots.commentBox ?? {};
  if (commentSlot.visible !== false) {
    const cX = commentSlot.x ?? 1037;
    const cY = commentSlot.y ?? 608;
    const cW = commentSlot.width ?? 710;
    const cH = commentSlot.height ?? 355;
    const defaultFs = commentSlot.fontSize ?? 28;
    const commentFs =
      t.commentFontSize && t.commentFontSize !== DEFAULT_THEME.commentFontSize
        ? Math.max(18, Math.min(36, t.commentFontSize))
        : defaultFs;
    const strokeCol = commentSlot.strokeColor ?? "#000000";
    const strokeW = commentSlot.strokeWidth ?? 4;
    const hasComment = Boolean(entry.comment && entry.comment.trim());

    ctx.save();
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = commentSlot.color || "#ffffff";

    if (hasComment && entry.comment) {
      ctx.font = `700 ${commentFs}px ${fonts.sans}`;
      const lineH = Math.round(commentFs + 11);
      const maxLines = Math.max(1, Math.floor((cH - 46) / lineH));
      const lines = wrapTextLines(ctx, entry.comment.trim(), cW, maxLines);
      lines.forEach((line, i) => {
        drawStyledText(ctx, line, cX, cY + i * lineH, strokeCol, strokeW);
      });

      const metaParts = [entry.artist, entry.version, `BPM ${entry.bpm}`];
      if (t.showCharter !== false && entry.charter) metaParts.push(`谱师: ${entry.charter}`);
      ctx.font = `700 20px ${fonts.sans}`;
      ctx.fillStyle = "rgba(226, 232, 240, 0.95)";
      drawTruncatedText(ctx, metaParts.filter(Boolean).join("  ·  "), cX, cY + cH - 26, cW, strokeCol, 3.5);
    } else {
      ctx.font = `700 ${commentFs}px ${fonts.sans}`;
      const infoLines = [
        `曲师：${entry.artist || "—"}`,
        `版本：${entry.version || "—"}   ·   BPM ${entry.bpm}`,
      ];
      if (t.showCharter !== false) {
        infoLines.push(`谱师：${entry.charter || "—"}`);
      }
      if (t.showDxScore !== false && entry.dxScore != null) {
        const dxText =
          entry.dxScoreMax != null ? `${entry.dxScore} / ${entry.dxScoreMax}` : String(entry.dxScore);
        infoLines.push(`DX 分数：${dxText}  (${"★".repeat(stars)}${"☆".repeat(5 - stars)})`);
      }
      infoLines.push(`曲目 ID：#${entry.musicId}`);
      const lineH = Math.round(commentFs + 18);
      infoLines.forEach((line, i) => {
        drawTruncatedText(ctx, line, cX, cY + 10 + i * lineH, cW, strokeCol, strokeW);
      });
    }
    ctx.restore();
  }

  // 5. Stroked footer watermark
  const footerSlot = manifest.slots.footer ?? {};
  if (footerSlot.visible !== false) {
    const fX = footerSlot.x ?? 960;
    const fY = footerSlot.y ?? 1044;
    const fW = footerSlot.maxWidth ?? 880;
    const fSize = footerSlot.fontSize ?? 21;
    const fStroke = footerSlot.strokeColor ?? "#000000";
    const fStrokeW = footerSlot.strokeWidth ?? 4;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `800 ${fSize}px ${fonts.sans}`;
    ctx.fillStyle = footerSlot.color || "#ffffff";
    drawTruncatedText(
      ctx,
      `${user.displayName}   ·   DX Rating ${user.rating}   (B35 ${user.b35Sum} + B15 ${user.b15Sum})`,
      fX,
      fY,
      fW,
      fStroke,
      fStrokeW,
    );
    ctx.restore();
  }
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
 * Renders the static 1920x1080-scaled backdrop + score panel + comment box + footer.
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

  ctx.save();
  ctx.scale(metrics.scaleX, metrics.scaleY);

  // 1. Background layer (gradient / image / jacket-blur)
  const bgStops = manifest.background.gradientStops ?? ["#0b1020", "#111827", "#090d16"];
  const bgGrad = ctx.createLinearGradient(0, 0, 0, baseH);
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
      const parts: string[] = [];
      if (blurPx > 0) parts.push(`blur(${Math.round(blurPx)}px)`);
      if (brightness !== 1) parts.push(`brightness(${brightness})`);
      if (saturate !== 1) parts.push(`saturate(${saturate})`);
      ctx.filter = parts.join(" ");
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

  // Vignette gradient (disabled for bright pastel skins like maigen-prism & scorehub-card)
  if (manifest.background.vignetteEnabled !== false) {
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
  }

  // 2. Circular dark stage backdrop behind the maimai chart area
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

  // Branch by layoutPreset
  if (manifest.layoutPreset === "maigen") {
    renderMaigenBackdropContent(ctx, params, metrics, fonts, t);
    ctx.restore();
    return metrics;
  }

  if (manifest.layoutPreset === "scorehub") {
    renderScoreHubBackdropContent(ctx, params, metrics, fonts, t);
    ctx.restore();
    return metrics;
  }

  // Classic declarative layout (for custom third-party `.zip` skins)
  if (isDrawableReady(assets?.contentFrameImage)) {
    ctx.save();
    ctx.drawImage(assets.contentFrameImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

  const cardBg = slots.scoreCard?.bgColor || colors.cardBg || "rgba(15, 23, 42, 0.78)";
  const cardBorder = slots.scoreCard?.borderColor || colors.cardBorder || "rgba(255, 255, 255, 0.14)";
  const commentBg = slots.commentBox?.bgColor || colors.commentBg || "rgba(15, 23, 42, 0.66)";
  const commentBorder = slots.commentBox?.borderColor || cardBorder;

  const diff = resolveDiffMeta(entry.chartIndex, manifest);
  const rankInfo = getRankInfo(entry.achievement);
  const sectionLabel = entry.section === "b15" ? "NEW B15" : "OLD B35";
  const hasComment = Boolean(entry.comment && entry.comment.trim());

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

  const titleSlot = { ...DEFAULT_SLOTS.title, ...(slots.title ?? {}) };
  if (titleSlot.visible !== false) {
    ctx.save();
    ctx.textBaseline = "top";
    ctx.font = `700 ${titleSlot.fontSize ?? 40}px ${fonts.sans}`;
    ctx.fillStyle = titleSlot.color || colors.title;
    drawTruncatedText(
      ctx,
      entry.title,
      titleSlot.x ?? 64,
      titleSlot.y ?? 392,
      titleSlot.maxWidth ?? 780,
      titleSlot.strokeColor,
      titleSlot.strokeWidth,
    );
    ctx.restore();
  }

  const artistSlot = { ...DEFAULT_SLOTS.artist, ...(slots.artist ?? {}) };
  if (artistSlot.visible !== false) {
    ctx.save();
    ctx.textBaseline = "top";
    ctx.font = `500 ${artistSlot.fontSize ?? 22}px ${fonts.sans}`;
    ctx.fillStyle = artistSlot.color || colors.subText;
    drawTruncatedText(
      ctx,
      entry.artist,
      artistSlot.x ?? 64,
      artistSlot.y ?? 444,
      artistSlot.maxWidth ?? 780,
      artistSlot.strokeColor,
      artistSlot.strokeWidth,
    );
    ctx.restore();
  }

  const cardSlot = { ...DEFAULT_SLOTS.scoreCard, ...(slots.scoreCard ?? {}) };
  const cardX = cardSlot.x ?? 64;
  const cardY = cardSlot.y ?? 496;
  const cardW = cardSlot.width ?? 780;
  const cardH = cardSlot.height ?? 236;
  const cardRadius = cardSlot.radius ?? 24;

  if (cardSlot.visible !== false) {
    const resolvedCardImg =
      (assets?.cardBgByDifficulty?.[String(entry.chartIndex)] &&
      isDrawableReady(assets.cardBgByDifficulty[String(entry.chartIndex)])
        ? assets.cardBgByDifficulty[String(entry.chartIndex)]
        : null) ??
      (isDrawableReady(assets?.cardBgImage) ? assets.cardBgImage : null);

    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
    if (resolvedCardImg) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(resolvedCardImg, cardX, cardY, cardW, cardH);
      ctx.restore();
    } else {
      ctx.fillStyle = cardBg;
      ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = cardBorder;
    ctx.stroke();

    roundRectPath(ctx, cardX, cardY, 8, cardH, 4);
    ctx.fillStyle = diff.bg;
    ctx.fill();

    const achSlot = { ...DEFAULT_SLOTS.achievement, ...(slots.achievement ?? {}) };
    if (achSlot.visible !== false) {
      ctx.textBaseline = "top";
      const scoreText = entry.score || `${(entry.achievement / 10000).toFixed(4)}%`;
      ctx.font = `800 ${achSlot.fontSize ?? 58}px ${fonts.num}`;
      ctx.fillStyle = achSlot.color || colors.title;
      drawStyledText(
        ctx,
        scoreText,
        achSlot.x ?? cardX + 32,
        achSlot.y ?? cardY + 24,
        achSlot.strokeColor,
        achSlot.strokeWidth,
      );
    }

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
        drawStyledText(ctx, rankInfo.label, rbX + rbW - rw, rbY + 4, rankSlot.strokeColor, rankSlot.strokeWidth);
      }
    }

    const divY = cardY + 102;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(cardX + 32, divY, cardW - 60, 2);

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
      drawStyledText(ctx, String(entry.rating), rx, ry + 22, ratingSlot.strokeColor, ratingSlot.strokeWidth);
    }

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
      drawStyledText(
        ctx,
        line,
        cX + 34,
        cY + 18 + i * lineH,
        commentSlot.strokeColor,
        commentSlot.strokeWidth,
      );
    });
    ctx.restore();
  }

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
      footerSlot.strokeColor,
      footerSlot.strokeWidth,
    );

    ctx.font = `700 ${fSize}px ${fonts.num}`;
    ctx.fillStyle = colors.mutedText;
    drawStyledText(ctx, seqLabel, fX + fW - seqW, fY, footerSlot.strokeColor, footerSlot.strokeWidth);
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

  if (isDrawableReady(assets?.overlayImage)) {
    ctx.save();
    ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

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
 * Renders an OP or ED slide card matching the active skin's `layoutPreset`:
 * - `"maigen"`: mai-gen-videob50 PRiSM sky + intro_base_maimai_prism.png + stroked text
 * - `"scorehub"`: Score Hub pastel sky + 1:1 Profile Nameplate + frosted showcase card + design.png credit bar
 * - `"classic"`: 50-jacket mosaic + dark glass card (for custom third-party skins)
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

  ctx.save();
  ctx.scale(sx, sy);

  // Base gradient
  const bg = ctx.createLinearGradient(0, 0, 0, baseH);
  bg.addColorStop(0, bgStops[0]);
  bg.addColorStop(0.5, bgStops[1]);
  bg.addColorStop(1, bgStops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, baseW, baseH);

  // Score Hub Nameplate OP / ED slide mode
  if (manifest.layoutPreset === "scorehub") {
    if (isDrawableReady(assets?.bgImage)) {
      ctx.save();
      drawCoverImage(ctx, assets.bgImage, baseW, baseH, 1.0);
      ctx.restore();
    }

    // Centered 1:1 Score Hub Profile Nameplate (800x130 * 1.35 = 1080x176)
    drawScoreHubNameplate(ctx, data.user, assets, fonts, 420, 102, 1.35);

    // Centered Frosted Score Hub Showcase Card (1080x530)
    const boxX = 420;
    const boxY = 316;
    const boxW = 1080;
    const boxH = 530;

    ctx.save();
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 28);
    ctx.shadowColor = "rgba(30, 27, 75, 0.16)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "rgba(255, 255, 255, 0.90)";
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 28);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(124, 129, 255, 0.42)";
    ctx.stroke();

    // Top rainbow accent ribbon inside card
    ctx.save();
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 28);
    ctx.clip();
    const rib = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY);
    rib.addColorStop(0, "#7c81ff");
    rib.addColorStop(0.35, "#38bdf8");
    rib.addColorStop(0.68, "#34d399");
    rib.addColorStop(1, "#f472b6");
    ctx.fillStyle = rib;
    ctx.fillRect(boxX, boxY, boxW, 8);
    ctx.restore();

    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    if (!slide) {
      ctx.font = `800 26px ${fonts.num}`;
      ctx.fillStyle = "#6366f1";
      ctx.fillText("MAIMAI DX  ·  BEST 50 SHOWCASE", baseW / 2, boxY + 46);

      ctx.font = `900 72px ${fonts.sans}`;
      ctx.fillStyle = "#1e1b4b";
      drawTruncatedText(ctx, data.user.displayName, baseW / 2, boxY + 100, boxW - 100);

      if (data.user.title) {
        ctx.font = `700 26px ${fonts.sans}`;
        ctx.fillStyle = "#7c3aed";
        drawTruncatedText(ctx, `「${data.user.title}」`, baseW / 2, boxY + 196, boxW - 120);
      }

      const rGrad = ctx.createLinearGradient(baseW / 2 - 260, 0, baseW / 2 + 260, 0);
      rGrad.addColorStop(0, "#ec4899");
      rGrad.addColorStop(0.35, "#8b5cf6");
      rGrad.addColorStop(0.7, "#3b82f6");
      rGrad.addColorStop(1, "#10b981");
      ctx.font = `900 62px ${fonts.num}`;
      ctx.fillStyle = rGrad;
      ctx.fillText(`DX RATING  ${data.user.rating}`, baseW / 2, boxY + 262);

      // B35 / B15 / Date pills
      ctx.font = `800 26px ${fonts.num}`;
      ctx.fillStyle = "#334155";
      ctx.fillText(
        `OLD B35: ${data.user.b35Sum}   |   NEW B15: ${data.user.b15Sum}   |   ${data.generatedAt.slice(0, 10)}`,
        baseW / 2,
        boxY + 362,
      );

      ctx.font = `600 20px ${fonts.sans}`;
      ctx.fillStyle = "#64748b";
      ctx.fillText(
        "maimai Score Hub  ·  1:1 B50 Card & Nameplate Video Edition",
        baseW / 2,
        boxY + 448,
      );
    } else {
      ctx.font = `800 24px ${fonts.num}`;
      ctx.fillStyle = kind === "op" ? "#6366f1" : "#ec4899";
      ctx.fillText(kind === "op" ? "MAIMAI DX  ·  BEST 50" : "THANKS FOR WATCHING", baseW / 2, boxY + 44);

      ctx.font = `900 58px ${fonts.sans}`;
      ctx.fillStyle = "#1e1b4b";
      drawTruncatedText(ctx, slide.title || data.user.displayName, baseW / 2, boxY + 96, boxW - 100);

      if (slide.subtitle) {
        ctx.font = `700 30px ${fonts.sans}`;
        ctx.fillStyle = "#6366f1";
        drawTruncatedText(ctx, slide.subtitle, baseW / 2, boxY + 180, boxW - 120);
      }

      if (slide.body) {
        ctx.font = `600 30px ${fonts.sans}`;
        ctx.fillStyle = "#334155";
        const lines = wrapTextLines(ctx, slide.body, boxW - 140, 6);
        const startY = boxY + (slide.subtitle ? 246 : 204);
        lines.forEach((line, i) => {
          ctx.fillText(line, baseW / 2, startY + i * 44);
        });
      }

      ctx.font = `700 21px ${fonts.num}`;
      ctx.fillStyle = "#64748b";
      ctx.fillText(
        `${data.user.displayName}  ·  DX Rating ${data.user.rating}  (B35 ${data.user.b35Sum} + B15 ${data.user.b15Sum})`,
        baseW / 2,
        boxY + boxH - 48,
      );
    }
    ctx.restore();

    // Official Score Hub footer bar centered at bottom
    drawScoreHubFooterBar(ctx, assets, fonts, 560, 896, 800, 74, "Generated by MaiScoreHub");

    if (isDrawableReady(assets?.overlayImage)) {
      ctx.save();
      ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  // Authentic mai-gen-videob50 OP/ED slide mode
  if (manifest.layoutPreset === "maigen" || isDrawableReady(assets?.introBgImage)) {
    if (isDrawableReady(assets?.bgImage)) {
      ctx.save();
      ctx.filter = "brightness(0.78)";
      drawCoverImage(ctx, assets.bgImage, baseW, baseH, 1.0);
      ctx.restore();
    }

    if (isDrawableReady(assets?.introBgImage)) {
      ctx.save();
      ctx.drawImage(assets.introBgImage, 0, 0, baseW, baseH);
      ctx.restore();
    } else {
      ctx.save();
      roundRectPath(ctx, 175, 100, 1570, 880, 28);
      ctx.fillStyle = "rgba(210, 250, 245, 0.86)";
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.restore();
    }

    const introStyle = manifest.background.introTextStyle ?? {};
    const strokeColor = introStyle.strokeColor ?? "#000000";
    const strokeW = introStyle.strokeWidth ?? 5;
    const textColor = introStyle.color ?? "#ffffff";
    const bodyFs = introStyle.fontSize ?? 44;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    if (!slide) {
      ctx.font = `800 34px ${fonts.num}`;
      ctx.fillStyle = "#ff87a3";
      drawStyledText(ctx, "MAIMAI DX  ·  BEST 50 SHOWCASE", baseW / 2, 220, strokeColor, strokeW);

      ctx.font = `900 84px ${fonts.sans}`;
      ctx.fillStyle = textColor;
      drawTruncatedText(ctx, data.user.displayName, baseW / 2, 295, 1340, strokeColor, strokeW + 2);

      if (data.user.title) {
        ctx.font = `700 32px ${fonts.sans}`;
        ctx.fillStyle = "#fde047";
        drawTruncatedText(ctx, `「${data.user.title}」`, baseW / 2, 415, 1300, strokeColor, strokeW);
      }

      ctx.font = `900 66px ${fonts.num}`;
      const rGrad = ctx.createLinearGradient(baseW / 2 - 280, 0, baseW / 2 + 280, 0);
      rGrad.addColorStop(0, "#ff87a3");
      rGrad.addColorStop(0.33, "#fde047");
      rGrad.addColorStop(0.66, "#34d399");
      rGrad.addColorStop(1, "#38bdf8");
      ctx.fillStyle = rGrad;
      drawStyledText(ctx, `DX RATING  ${data.user.rating}`, baseW / 2, 498, strokeColor, strokeW + 2);

      ctx.font = `800 32px ${fonts.num}`;
      ctx.fillStyle = textColor;
      drawStyledText(
        ctx,
        `OLD B35: ${data.user.b35Sum}   |   NEW B15: ${data.user.b15Sum}   |   ${data.generatedAt.slice(0, 10)}`,
        baseW / 2,
        612,
        strokeColor,
        strokeW,
      );

      ctx.font = `700 24px ${fonts.sans}`;
      ctx.fillStyle = "#f1f5f9";
      drawStyledText(
        ctx,
        `Powered by maimai Score Hub  &  ${manifest.name}`,
        baseW / 2,
        742,
        strokeColor,
        4,
      );
    } else {
      ctx.font = `800 30px ${fonts.num}`;
      ctx.fillStyle = kind === "op" ? "#38bdf8" : "#ff87a3";
      drawStyledText(
        ctx,
        kind === "op" ? "MAIMAI DX  ·  BEST 50" : "THANKS FOR WATCHING",
        baseW / 2,
        200,
        strokeColor,
        strokeW,
      );

      ctx.font = `900 66px ${fonts.sans}`;
      ctx.fillStyle = textColor;
      drawTruncatedText(ctx, slide.title || data.user.displayName, baseW / 2, 266, 1340, strokeColor, strokeW + 2);

      if (slide.subtitle) {
        ctx.font = `800 36px ${fonts.sans}`;
        ctx.fillStyle = "#fde047";
        drawTruncatedText(ctx, slide.subtitle, baseW / 2, 362, 1300, strokeColor, strokeW);
      }

      if (slide.body) {
        ctx.font = `700 ${bodyFs}px ${fonts.sans}`;
        ctx.fillStyle = textColor;
        const lines = wrapTextLines(ctx, slide.body, 1280, 6);
        const startY = slide.subtitle ? 436 : 386;
        const lh = Math.round(bodyFs + 14);
        lines.forEach((line, i) => {
          drawStyledText(ctx, line, baseW / 2, startY + i * lh, strokeColor, strokeW);
        });
      }

      ctx.font = `700 26px ${fonts.num}`;
      ctx.fillStyle = "#f8fafc";
      drawStyledText(
        ctx,
        `${data.user.displayName}  ·  Rating ${data.user.rating}  (B35 ${data.user.b35Sum} + B15 ${data.user.b15Sum})`,
        baseW / 2,
        806,
        strokeColor,
        4,
      );
    }
    ctx.restore();

    if (isDrawableReady(assets?.overlayImage)) {
      ctx.save();
      ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  // Classic OP/ED slide mode (custom third-party skins)
  const cardBg = colors.cardBg || "rgba(15, 23, 42, 0.78)";
  const cardBorder = colors.cardBorder || "rgba(255, 255, 255, 0.14)";

  if (manifest.background.mode === "image" && isDrawableReady(assets?.bgImage)) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawCoverImage(ctx, assets.bgImage, baseW, baseH, 1.0);
    ctx.restore();
  }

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

  if (isDrawableReady(assets?.overlayImage)) {
    ctx.save();
    ctx.drawImage(assets.overlayImage, 0, 0, baseW, baseH);
    ctx.restore();
  }

  ctx.restore();
}
