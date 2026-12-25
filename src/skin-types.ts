export type SkinBackgroundMode = "jacket-blur" | "image" | "gradient";

export interface SkinSource {
  /** Built-in skin ID under skins/<id>/ (e.g. "dark-neon", "frost-glass", "arcade-prism") */
  id?: string;
  /** Remote .zip skin pack URL (e.g. "https://b50.bakapiano.com/api/skins/xxx.zip") */
  url?: string;
  /** Local filesystem path to a skin directory or .zip file (Node / Desktop only) */
  localPath?: string;
}

export interface SkinFontsConfig {
  /** Relative path to sans font file inside skin pack (e.g. "assets/fonts/main.otf") */
  sans?: string;
  /** Relative path to number/display font file inside skin pack (e.g. "assets/fonts/num.ttf") */
  number?: string;
  /** Optional explicit CSS/Canvas font-family string for sans text */
  sansFamily?: string;
  /** Optional explicit CSS/Canvas font-family string for numeric text */
  numberFamily?: string;
}

export interface SkinColorsConfig {
  title: string;
  subText: string;
  mutedText: string;
  rating: string;
  b15Accent: string;
  b35Accent: string;
  cardBg?: string;
  cardBorder?: string;
  commentBg?: string;
  stageRing?: string;
  /** Difficulty badge colors keyed by chartIndex ("0".."4") */
  difficulties?: Record<string, string>;
}

export interface SkinBackgroundConfig {
  mode: SkinBackgroundMode;
  /** Relative path to static background image inside skin pack (e.g. "assets/bg_default.png") */
  image?: string;
  blurPx?: number;
  brightness?: number;
  saturate?: number;
  /** Relative path to top-level decorative overlay PNG (e.g. "assets/frame_overlay.png") */
  overlayImage?: string;
  /** Base 3-stop background gradient */
  gradientStops?: [string, string, string];
  /** Left-to-right 3-stop vignette overlay gradient */
  vignetteStops?: [string, string, string];
}

export interface SkinChartStageConfig {
  x: number;
  y: number;
  size: number;
  clipCircle?: boolean;
  backdropColor?: string;
  ringColor?: string;
  ringWidth?: number;
  /** Relative path to decorative bezel PNG around chart stage (e.g. "assets/stage_bezel.png") */
  bezelImage?: string;
  /** Extra padding (in 1920x1080 base px) around chartStage for the bezel image */
  bezelPadding?: number;
}

export interface SkinSlotConfig {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  size?: number;
  maxWidth?: number;
  fontSize?: number;
  radius?: number;
  visible?: boolean;
  color?: string;
  bgColor?: string;
  borderColor?: string;
  bgImage?: string;
  frameImage?: string;
  imageDir?: string;
}

export interface SkinSlotsConfig {
  topBadges?: SkinSlotConfig;
  jacket?: SkinSlotConfig;
  meta?: SkinSlotConfig;
  title?: SkinSlotConfig;
  artist?: SkinSlotConfig;
  scoreCard?: SkinSlotConfig;
  achievement?: SkinSlotConfig;
  rankBadge?: SkinSlotConfig;
  rating?: SkinSlotConfig;
  dxScore?: SkinSlotConfig;
  statusBadges?: SkinSlotConfig;
  commentBox?: SkinSlotConfig;
  footer?: SkinSlotConfig;
  progressBar?: SkinSlotConfig;
}

export interface SkinManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  author?: string;
  version?: string;
  description?: string;
  baseWidth: number;
  baseHeight: number;
  fonts?: SkinFontsConfig;
  colors: SkinColorsConfig;
  background: SkinBackgroundConfig;
  chartStage: SkinChartStageConfig;
  slots: SkinSlotsConfig;
}

/**
 * Isomorphic image interface compatible with both browser HTMLImageElement / ImageBitmap /
 * HTMLCanvasElement and Node @napi-rs/canvas Image / Canvas.
 */
export interface SkinDrawableImage {
  readonly width: number;
  readonly height: number;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
  readonly complete?: boolean;
}

/**
 * Structural Canvas 2D context interface satisfied by both browser CanvasRenderingContext2D
 * and @napi-rs/canvas SKRSContext2D without importing any platform-specific package.
 */
export interface SkinCanvasContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  globalAlpha: number;
  filter: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;

  save(): void;
  restore(): void;
  scale(x: number, y: number): void;
  translate(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { readonly width: number };
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): CanvasGradient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  drawImage(image: any, dx: number, dy: number): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  drawImage(image: any, dx: number, dy: number, dw: number, dh: number): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  drawImage(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    image: any,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

export interface SkinLoadedAssets {
  bgImage?: SkinDrawableImage | null;
  overlayImage?: SkinDrawableImage | null;
  cardBgImage?: SkinDrawableImage | null;
  commentBgImage?: SkinDrawableImage | null;
  jacketFrameImage?: SkinDrawableImage | null;
  stageBezelImage?: SkinDrawableImage | null;
  /**
   * Optional custom badge images keyed by uppercase token:
   * Ranks: "SSS+", "SSS", "SS+", "SS", "S+", "S", "AAA", "AA", "A"
   * FC/AP: "AP+", "AP", "FC+", "FC"
   * FS/FDX: "FDX+", "FDX", "FS+", "FS", "SYNC"
   * Chart Type: "DX", "STD"
   */
  badges?: Record<string, SkinDrawableImage>;
  /** Resolved font families registered from the skin pack */
  fontFamilies?: {
    sans?: string;
    number?: string;
  };
}

export interface LoadedSkin {
  manifest: SkinManifest;
  assets: SkinLoadedAssets;
  sourceLabel?: string;
}

export interface SkinStageMetrics {
  width: number;
  height: number;
  baseWidth: number;
  baseHeight: number;
  scaleX: number;
  scaleY: number;
  chartX: number;
  chartY: number;
  chartSize: number;
  clipCircle: boolean;
  stageRingColor: string;
  accentColor: string;
}
