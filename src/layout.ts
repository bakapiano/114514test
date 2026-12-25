import { createCanvas, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import {
  BUILTIN_SKIN_MANIFESTS,
  getBuiltinSkinManifest,
  getSkinStageMetrics,
  renderClipBackdrop,
  renderClipForeground,
  renderProgressBar,
  renderSlideFrame,
} from "./skin-renderer";
import type {
  LoadedSkin,
  SkinCanvasContext,
  SkinDrawableImage,
  SkinStageMetrics,
} from "./skin-types";
import {
  DEFAULT_THEME,
  type B50Data,
  type B50Entry,
  type B50ThemeConfig,
  type B50User,
  type SlideCardConfig,
  type ThemePresetId,
} from "./types";

export interface ClipLayoutMetrics {
  width: number;
  height: number;
  chartSize: number;
  chartX: number;
  chartY: number;
  clipCircle: boolean;
  stageRingColor: string;
  accentColor: string;
}

function toClipMetrics(m: SkinStageMetrics): ClipLayoutMetrics {
  return {
    width: m.width,
    height: m.height,
    chartSize: m.chartSize,
    chartX: m.chartX,
    chartY: m.chartY,
    clipCircle: m.clipCircle,
    stageRingColor: m.stageRingColor,
    accentColor: m.accentColor,
  };
}

export const THEME_PALETTES: Record<ThemePresetId, (typeof BUILTIN_SKIN_MANIFESTS)[ThemePresetId]["colors"]> = {
  "maigen-prism": BUILTIN_SKIN_MANIFESTS["maigen-prism"].colors,
  "dark-neon": BUILTIN_SKIN_MANIFESTS["dark-neon"].colors,
  "frost-glass": BUILTIN_SKIN_MANIFESTS["frost-glass"].colors,
  "arcade-prism": BUILTIN_SKIN_MANIFESTS["arcade-prism"].colors,
};

export function getClipLayoutMetrics(
  width: number,
  height: number,
  section: "b15" | "b35" = "b15",
  theme?: B50ThemeConfig,
  skin?: LoadedSkin,
): ClipLayoutMetrics {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const manifest = skin?.manifest ?? getBuiltinSkinManifest(t.preset);
  return toClipMetrics(getSkinStageMetrics(manifest, width, height, section, t));
}

/**
 * Renders the static 1920x1080-scaled backdrop + left score card + optional comment box ONCE per song.
 * Delegates 100% to the isomorphic `skin-renderer.ts`.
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
  skin?: LoadedSkin,
): Promise<{ canvas: Canvas; metrics: ClipLayoutMetrics; coverImg: Image | null }> {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const manifest = skin?.manifest ?? getBuiltinSkinManifest(t.preset);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  let coverImg: Image | null = null;
  if (coverBuf) {
    try {
      coverImg = await loadImage(coverBuf);
    } catch {
      coverImg = null;
    }
  }

  const stageMetrics = renderClipBackdrop(ctx as unknown as SkinCanvasContext, {
    entry,
    user,
    orderIndex,
    totalCount,
    coverImg: coverImg as unknown as SkinDrawableImage | null,
    width,
    height,
    manifest,
    assets: skin?.assets,
    theme: t,
  });

  return {
    canvas,
    metrics: toClipMetrics(stageMetrics),
    coverImg,
  };
}

/**
 * Draws per-frame foreground overlays (stage ring, stage_bezel.png, frame_overlay.png, progress bar).
 */
export function drawClipForeground(
  ctx: SKRSContext2D,
  opts: {
    width: number;
    height: number;
    progress: number;
    section?: "b15" | "b35";
    theme?: B50ThemeConfig;
    skin?: LoadedSkin;
    drawStageRing?: boolean;
  },
): void {
  const t = { ...DEFAULT_THEME, ...(opts.theme ?? {}) };
  const manifest = opts.skin?.manifest ?? getBuiltinSkinManifest(t.preset);
  renderClipForeground(ctx as unknown as SkinCanvasContext, {
    manifest,
    assets: opts.skin?.assets,
    width: opts.width,
    height: opts.height,
    progress: opts.progress,
    section: opts.section,
    theme: t,
    drawStageRing: opts.drawStageRing,
  });
}

export function drawProgressBar(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  progress: number,
  color: string,
): void {
  renderProgressBar(ctx as unknown as SkinCanvasContext, width, height, progress, color);
}

/**
 * Renders an OP or ED slide card over the 50-jacket mosaic backdrop using the isomorphic skin renderer.
 */
export async function buildSlideFrameCanvas(
  data: B50Data,
  covers: Map<number, Image>,
  width: number,
  height: number,
  slide?: SlideCardConfig,
  kind: "op" | "ed" = "op",
  skin?: LoadedSkin,
): Promise<Canvas> {
  const t = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const manifest = skin?.manifest ?? getBuiltinSkinManifest(t.preset);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  renderSlideFrame(ctx as unknown as SkinCanvasContext, {
    data,
    width,
    height,
    manifest,
    assets: skin?.assets,
    covers: covers as unknown as Map<number, SkinDrawableImage>,
    slide: slide ?? null,
    kind,
  });

  return canvas;
}
