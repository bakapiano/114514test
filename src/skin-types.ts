export type SkinBackgroundMode = "jacket-blur" | "image" | "gradient";
export type SkinLayoutPreset = "classic" | "maigen" | "scorehub";

export interface SkinSource {
  /** Built-in skin ID under skins/<id>/ (e.g. "maigen-prism", "scorehub-card") */
  id?: string;
  /** Remote .zip skin pack URL (e.g. "https://b50.bakapiano.com/api/skins/xxx.zip") */
  url?: string;
  /** Local filesystem path to a skin directory or .zip file (Node / Desktop only) */
  localPath?: string;
}

export interface SkinTextStyleConfig {
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  fontSize?: number;
  lineHeight?: number;
  align?: "left" | "center" | "right";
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
  /** Relative path to static background image inside skin pack (e.g. "assets/bg_prism.jpg") */
  image?: string;
  blurPx?: number;
  brightness?: number;
  saturate?: number;
  /** Whether to apply left-to-right vignette gradient over background (default true) */
  vignetteEnabled?: boolean;
  /** Relative path to 1920x1080 mid-layer UI frame PNG drawn behind comment/score text (e.g. "assets/content_base_maimai.png") */
  contentFrameImage?: string;
  /** Relative path to 1920x1080 OP/ED decorative overlay PNG (e.g. "assets/intro_base_maimai_prism.png") */
  introBgImage?: string;
  /** Optional OP/ED slide text style override (stroke, color, fontSize) */
  introTextStyle?: SkinTextStyleConfig;
  /** Relative path to top-level decorative overlay PNG drawn above chart & cards (e.g. "assets/frame_overlay.png") */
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

export interface SkinMaigenCardConfig {
  /** Top-left X of the 1609x504 achievement card in 1920x1080 base coords (default 940) */
  x: number;
  /** Top-left Y of the 1609x504 achievement card in 1920x1080 base coords (default 170) */
  y: number;
  /** Scale multiplier for the 1609x504 card (default 0.55 -> 885x277) */
  scale: number;
  /** Section header text ("B15 #1") position & stroke style */
  headerX?: number;
  headerY?: number;
  headerFontSize?: number;
  headerStrokeColor?: string;
  headerStrokeWidth?: number;
  /** Per-difficulty AchievementBase PNGs keyed by "0".."4" (Basic..Re:Master) */
  cardBgByDifficulty?: Record<string, string>;
  /** Directory containing 0.png..9.png for achievement digits */
  achievementNumberDir?: string;
  /** Directory containing 0/..4/ subdirs with 0.png..9.png and plus.png */
  levelNumberDir?: string;
  /** DX star sprites keyed by "0", "1", "3", "5" */
  starImages?: Record<string, string>;
}

export interface SkinScoreHubConfig {
  /** Nameplate position & scale (base 800x130) */
  plateX?: number;
  plateY?: number;
  plateScale?: number;
  /** B50 card position & scale (base 264x109) */
  cardX?: number;
  cardY?: number;
  cardScale?: number;
  /** Relative asset paths inside skin pack */
  plateImage?: string;
  avatarPlaceholderImage?: string;
  nameBgImage?: string;
  shougouImage?: string;
  classRankImage?: string;
  designBarImage?: string;
  brandLogoImage?: string;
  cardBgByDifficulty?: Record<string, string>;
  ratingBarDir?: string;
  ratingDigitDir?: string;
  dxStarDir?: string;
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
  strokeColor?: string;
  strokeWidth?: number;
  align?: "left" | "center" | "right";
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

export interface SkinSlideAudioConfig {
  /** Relative path to OP/opening slide BGM inside skin pack (or sibling built-in path like "../maigen-circle/assets/audio/opening.m4a") */
  opening?: string;
  /** Relative path to ED/ending slide BGM inside skin pack (or sibling built-in path like "../maigen-circle/assets/audio/ending.m4a") */
  ending?: string;
}

export interface SkinManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  author?: string;
  version?: string;
  description?: string;
  /** Layout composition mode: "maigen" (mai-gen-videob50), "scorehub" (Score Hub 1:1 card+nameplate), or "classic" */
  layoutPreset?: SkinLayoutPreset;
  baseWidth: number;
  baseHeight: number;
  fonts?: SkinFontsConfig;
  colors: SkinColorsConfig;
  background: SkinBackgroundConfig;
  chartStage: SkinChartStageConfig;
  maigenCard?: SkinMaigenCardConfig;
  scorehub?: SkinScoreHubConfig;
  /** Optional OP/ED text slide background music tracks */
  slideAudio?: SkinSlideAudioConfig;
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
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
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
  clip(fillRule?: CanvasFillRule): void;
  fill(fillRule?: CanvasFillRule): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  strokeText(text: string, x: number, y: number, maxWidth?: number): void;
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
  createConicGradient?(startAngle: number, x: number, y: number): CanvasGradient;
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
  /** 1920x1080 mid-layer UI frame PNG (e.g. content_base_maimai.png) */
  contentFrameImage?: SkinDrawableImage | null;
  /** 1920x1080 OP/ED decorative overlay frame PNG (e.g. intro_base_maimai_prism.png) */
  introBgImage?: SkinDrawableImage | null;
  overlayImage?: SkinDrawableImage | null;
  cardBgImage?: SkinDrawableImage | null;
  /** Per-difficulty score card background images keyed by "0".."4" */
  cardBgByDifficulty?: Record<string, SkinDrawableImage>;
  commentBgImage?: SkinDrawableImage | null;
  jacketFrameImage?: SkinDrawableImage | null;
  stageBezelImage?: SkinDrawableImage | null;
  /**
   * Optional custom badge images keyed by uppercase token:
   * Ranks: "SSS+", "SSS", "SS+", "SS", "S+", "S", "AAA", "AA", "A"
   * FC/AP: "AP+"/"APP", "AP", "FC+"/"FCP", "FC"
   * FS/FDX: "FDX+"/"FDXP", "FDX", "FS+"/"FSP", "FS", "SYNC"
   * Chart Type: "DX", "STD"
   */
  badges?: Record<string, SkinDrawableImage>;
  /** Achievement score digit sprites keyed by "0".."9" */
  achievementDigits?: Record<string, SkinDrawableImage>;
  /** Level/constant digit sprites keyed by `${diffIndex}/${token}` e.g. "3/1", "3/4", "3/plus" */
  levelDigits?: Record<string, SkinDrawableImage>;
  /** DX star sprites keyed by "0", "1", "2", "3", "4", "5" */
  dxStars?: Record<string, SkinDrawableImage>;
  /** Score Hub 1:1 nameplate & footer assets */
  plateImage?: SkinDrawableImage | null;
  avatarPlaceholderImage?: SkinDrawableImage | null;
  nameBgImage?: SkinDrawableImage | null;
  shougouImage?: SkinDrawableImage | null;
  classRankImage?: SkinDrawableImage | null;
  designBarImage?: SkinDrawableImage | null;
  brandLogoImage?: SkinDrawableImage | null;
  /** DX Rating tier bar sprites keyed by "01".."11" */
  ratingBars?: Record<string, SkinDrawableImage>;
  /** DX Rating digit sprites keyed by "0".."9" */
  ratingDigits?: Record<string, SkinDrawableImage>;
  /** Resolved font families registered from the skin pack */
  fontFamilies?: {
    sans?: string;
    number?: string;
  };
  /** Resolved OP/ED slide BGM paths (absolute filesystem paths in Node, or URLs in browser) */
  slideAudio?: SkinSlideAudioConfig;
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
