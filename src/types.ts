import type { SkinSource } from "./skin-types";

export type { SkinSource };
export type MirrorModeOption = "none" | "horizontal" | "vertical" | "rotate180";
export type ThemePresetId = "maigen-prism" | "scorehub-card" | "maigen-circle";

export interface B50User {
  friendCode?: string;
  username?: string;
  displayName: string;
  rating: number;
  b15Sum: number;
  b35Sum: number;
  title?: string;
  avatarUrl?: string | null;
}

export interface B50RenderSettings {
  width: number;
  height: number;
  fps: number;
  clipDurationSec: number;
  introDurationSec: number;
  hiSpeed: number;
  musicVolume: number;
  sfxVolume: number;
  audioFadeSec: number;
  /** Crossfade transition duration between clips in seconds (default 0.6; set 0 for hard cut) */
  transitionDurationSec?: number;
  /** Audio-vs-chart offset in ms (matches Lxns useGameSettingsStore.musicOffset, default 0) */
  musicOffsetMs?: number;
  /** Hit-sound timing offset in ms (matches Lxns useGameSettingsStore.soundOffset, default 0) */
  soundOffsetMs?: number;
  mirrorMode?: MirrorModeOption;
  showFireworks?: boolean;
  showHitEffect?: boolean;
  pinkSlideStart?: boolean;
  highlightExNotes?: boolean;
}

export interface B50ThemeConfig {
  preset: ThemePresetId;
  accentColor?: string;
  showDxScore?: boolean;
  showCharter?: boolean;
  showProgressBar?: boolean;
  commentFontSize?: number;
}

export interface SlideTextBlock {
  id: string;
  text: string;
  /** Font size in px on 1920x1080 base canvas (e.g. 72 for title, 36 for subtitle/body) */
  fontSize: number;
  /** CSS hex color e.g. "#ffffff" */
  color: string;
  /** Default true (800 weight vs 400 weight) */
  bold?: boolean;
  /** Default "center" */
  align?: "left" | "center" | "right";
  /** Optional outline stroke color e.g. "#0f172a" */
  strokeColor?: string;
  /** Outline stroke width in px on 1920x1080 base canvas; 0 or omitted disables stroke */
  strokeWidth?: number;
}

export type SlideBgmMode = "auto" | "opening" | "ending" | "none";

export interface SlideCardConfig {
  id?: string;
  title: string;
  subtitle?: string;
  body?: string;
  accentColor?: string;
  durationSec: number;
  /** Optional slide BGM selection ("auto" | "opening" | "ending" | "none") */
  bgm?: SlideBgmMode;
  /** Unified multi-block text content; when set, supersedes legacy title/subtitle/body */
  blocks?: SlideTextBlock[];
}

export type TimelineItemRef =
  | { type: "slide"; slideId: string }
  | { type: "song"; section: "b35" | "b15"; musicId: number | string; chartIndex: number };

export interface B50Entry {
  section: "b15" | "b35";
  rank: number;
  musicId: string;
  lxnsChartId: number;
  lxnsMusicId: number;
  chartIndex: number; // 0=BASIC, 1=ADV, 2=EXP, 3=MAS, 4=Re:MAS
  type: "standard" | "dx" | string;
  title: string;
  artist: string;
  bpm: number;
  version: string;
  level: string;
  detailLevel: number;
  charter: string;
  score: string;
  achievement: number; // e.g. 1005464 = 100.5464%
  dxScore: number | null;
  dxScoreMax: number | null;
  fc: string | null; // fc | fcp | ap | app
  fs: string | null; // fs | fsp | fsd | fsdp | sync
  rating: number;
  clipStartSec?: number;
  clipDurationSec?: number;
  hiSpeed?: number;
  comment?: string;
  hidden?: boolean;
}

export interface B50Data {
  schemaVersion: number;
  generatedAt: string;
  user: B50User;
  settings: B50RenderSettings;
  theme?: B50ThemeConfig;
  /** Declarative Skin Pack v1 reference (built-in id, remote .zip url, or localPath) */
  skin?: SkinSource;
  /** Unified text slides (referenced by `timeline`) */
  slides?: SlideCardConfig[];
  /** Explicit arbitrary-order playback timeline mixing text slides and songs */
  timeline?: TimelineItemRef[];
  opSlides?: SlideCardConfig[];
  edSlides?: SlideCardConfig[];
  b15: B50Entry[];
  b35: B50Entry[];
}

export interface PlaybackOrderItem {
  orderIndex: number; // 1..N in video playback order
  entry: B50Entry;
  clipFileName: string;
}

export type UnifiedTimelineItem =
  | {
      kind: "slide";
      slide: SlideCardConfig;
      slideId: string;
      slideFileName: string;
    }
  | {
      kind: "song";
      entry: B50Entry;
      clipIndex: number;
      totalSongs: number;
      clipFileName: string;
    };

export const DEFAULT_SETTINGS: B50RenderSettings = {
  width: 1920,
  height: 1080,
  fps: 60,
  clipDurationSec: 12,
  introDurationSec: 5,
  hiSpeed: 7.0,
  musicVolume: 0.78,
  sfxVolume: 0.42,
  audioFadeSec: 0.8,
  transitionDurationSec: 0.6,
  musicOffsetMs: 0,
  soundOffsetMs: 0,
  mirrorMode: "none",
  showFireworks: true,
  showHitEffect: true,
  pinkSlideStart: false,
  highlightExNotes: true,
};

export const DEFAULT_THEME: B50ThemeConfig = {
  preset: "maigen-prism",
  accentColor: "",
  showDxScore: true,
  showCharter: true,
  showProgressBar: true,
  commentFontSize: 22,
};

/**
 * Sanitizes a slide id into a safe cross-platform filename segment for `slide-<safeId>.mp4`.
 */
export function sanitizeSlideId(slideId: string): string {
  const cleaned = slideId.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "slide";
}

/**
 * Returns `slide.blocks` if present, otherwise converts legacy `title` / `subtitle` / `body`
 * fields into equivalent `SlideTextBlock[]`.
 */
export function normalizeSlideBlocks(slide: SlideCardConfig): SlideTextBlock[] {
  if (Array.isArray(slide.blocks)) {
    return slide.blocks;
  }
  const blocks: SlideTextBlock[] = [];
  if (slide.title && slide.title.trim()) {
    blocks.push({
      id: "title",
      text: slide.title,
      fontSize: 72,
      color: "#ffffff",
      bold: true,
      align: "center",
      strokeColor: "#0f172a",
      strokeWidth: 8,
    });
  }
  if (slide.subtitle && slide.subtitle.trim()) {
    blocks.push({
      id: "subtitle",
      text: slide.subtitle,
      fontSize: 38,
      color: slide.accentColor || "#fde047",
      bold: true,
      align: "center",
      strokeColor: "#0f172a",
      strokeWidth: 5,
    });
  }
  if (slide.body && slide.body.trim()) {
    blocks.push({
      id: "body",
      text: slide.body,
      fontSize: 36,
      color: "#f8fafc",
      bold: false,
      align: "center",
      strokeColor: "#0f172a",
      strokeWidth: 5,
    });
  }
  return blocks;
}

/**
 * Resolves which slide BGM track (`"opening"`, `"ending"`, or `"none"`) should play for a slide
 * given its explicit `bgm` setting and position in the unified timeline.
 */
export function resolveSlideBgmKind(
  slide: Pick<SlideCardConfig, "id" | "bgm"> | undefined,
  timelineIndex: number,
  timelineLength: number,
): "opening" | "ending" | "none" {
  const mode = slide?.bgm;
  if (mode === "opening" || mode === "ending" || mode === "none") {
    return mode;
  }
  const id = slide?.id?.trim().toLowerCase() ?? "";
  if (id === "slide_outro" || id.startsWith("ed_")) {
    return "ending";
  }
  if (timelineLength > 1 && timelineIndex === timelineLength - 1) {
    return "ending";
  }
  return "opening";
}

/**
 * Creates the polished default OP text slide (`slide_intro`, 5s, opening BGM, zero middle dots).
 */
export function createDefaultOpSlide(user: Pick<B50User, "displayName" | "username" | "rating" | "b15Sum" | "b35Sum">): SlideCardConfig {
  const displayName = user.displayName?.trim() || user.username?.trim() || "Player";
  return {
    id: "slide_intro",
    title: `${displayName} 的 maimai DX B50`,
    durationSec: 5,
    bgm: "opening",
    blocks: [
      {
        id: "slide_intro_title",
        text: `${displayName} 的 maimai DX B50`,
        fontSize: 68,
        color: "#ffffff",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 8,
      },
      {
        id: "slide_intro_rating",
        text: `DX Rating ${user.rating}   B35 ${user.b35Sum} + B15 ${user.b15Sum}`,
        fontSize: 34,
        color: "#fde047",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 5,
      },
      {
        id: "slide_intro_brand",
        text: "maimai score hub B50 Studio",
        fontSize: 24,
        color: "#e2e8f0",
        bold: false,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 4,
      },
    ],
  };
}

/**
 * Creates the polished default ED text slide (`slide_outro`, 5s, ending BGM, zero middle dots).
 */
export function createDefaultEdSlide(user: Pick<B50User, "displayName" | "username">): SlideCardConfig {
  const displayName = user.displayName?.trim() || user.username?.trim() || "Player";
  return {
    id: "slide_outro",
    title: "感谢观看！",
    durationSec: 5,
    bgm: "ending",
    blocks: [
      {
        id: "slide_outro_title",
        text: "感谢观看！",
        fontSize: 68,
        color: "#ffffff",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 8,
      },
      {
        id: "slide_outro_sub",
        text: `${displayName} 的舞萌 DX 旅程仍在继续`,
        fontSize: 34,
        color: "#fde047",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 5,
      },
      {
        id: "slide_outro_brand",
        text: "由 maimai score hub B50 Studio 生成",
        fontSize: 24,
        color: "#e2e8f0",
        bold: false,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 4,
      },
    ],
  };
}

/**
 * Builds the default `[OP slide, ...b35(desc), ...b15(desc), ED slide]` slides + timeline
 * for fresh B50 data without explicit slides/timeline.
 */
export function createDefaultSlidesAndTimeline(
  data: Pick<B50Data, "user" | "b15" | "b35">,
): { slides: SlideCardConfig[]; timeline: TimelineItemRef[] } {
  const opSlide = createDefaultOpSlide(data.user);
  const edSlide = createDefaultEdSlide(data.user);
  const b35Ordered = [...data.b35].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);
  const b15Ordered = [...data.b15].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);

  const timeline: TimelineItemRef[] = [
    { type: "slide", slideId: opSlide.id! },
    ...b35Ordered.map(
      (e): TimelineItemRef => ({
        type: "song",
        section: "b35",
        musicId: e.musicId,
        chartIndex: e.chartIndex,
      }),
    ),
    ...b15Ordered.map(
      (e): TimelineItemRef => ({
        type: "song",
        section: "b15",
        musicId: e.musicId,
        chartIndex: e.chartIndex,
      }),
    ),
    { type: "slide", slideId: edSlide.id! },
  ];

  return {
    slides: [opSlide, edSlide],
    timeline,
  };
}

/**
 * Creates a clean 5-second text slide with 2 pre-filled centered blocks (title + subtitle).
 */
export function createDefaultTextSlide(id?: string): SlideCardConfig {
  const slideId =
    id?.trim() || `slide_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: slideId,
    title: "文字卡片",
    durationSec: 5,
    bgm: "auto",
    blocks: [
      {
        id: `${slideId}_title`,
        text: "我的 maimai DX Best 50",
        fontSize: 72,
        color: "#ffffff",
        bold: true,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 8,
      },
      {
        id: `${slideId}_subtitle`,
        text: "在这里输入副标题或正文",
        fontSize: 36,
        color: "#f8fafc",
        bold: false,
        align: "center",
        strokeColor: "#0f172a",
        strokeWidth: 5,
      },
    ],
  };
}

function makeSongKey(section: "b35" | "b15", musicId: string | number, chartIndex: number): string {
  return `${section}:${String(musicId)}:${chartIndex}`;
}

/**
 * Builds the canonical unified playback timeline mixing text slides and enabled songs:
 * - When `data.timeline` is present, follows `data.timeline` in exact order (resolving slides
 *   from `data.slides` / `opSlides` / `edSlides` and enabled songs from `b35`/`b15`, appending
 *   any unreferenced enabled songs at the end so nothing is ever lost).
 * - When `data.timeline` is absent (legacy `b50.json`), emits
 *   `[...(opSlides ?? []), ...b35(desc), ...b15(desc), ...(edSlides ?? [])]`.
 */
export function buildUnifiedTimeline(data: B50Data): UnifiedTimelineItem[] {
  const b35Ordered = [...data.b35].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);
  const b15Ordered = [...data.b15].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);
  const defaultSongs = [...b35Ordered, ...b15Ordered];

  const slideById = new Map<string, SlideCardConfig>();
  const registerSlides = (list: SlideCardConfig[] | undefined, prefix: string) => {
    if (!list) return;
    list.forEach((s, idx) => {
      const id = s.id?.trim() || `${prefix}_${idx}`;
      if (!slideById.has(id)) {
        slideById.set(id, { ...s, id });
      }
    });
  };
  registerSlides(data.slides, "slide");
  registerSlides(data.opSlides, "op");
  registerSlides(data.edSlides, "ed");

  type RawItem =
    | { kind: "slide"; slide: SlideCardConfig; slideId: string }
    | { kind: "song"; entry: B50Entry };

  const rawItems: RawItem[] = [];

  if (Array.isArray(data.timeline)) {
    const songByPrimaryKey = new Map<string, B50Entry>();
    const songByLxnsKey = new Map<string, B50Entry>();
    for (const entry of defaultSongs) {
      songByPrimaryKey.set(makeSongKey(entry.section, entry.musicId, entry.chartIndex), entry);
      if (Number.isFinite(entry.lxnsMusicId)) {
        songByLxnsKey.set(makeSongKey(entry.section, entry.lxnsMusicId, entry.chartIndex), entry);
      }
    }
    const usedEntries = new Set<B50Entry>();

    for (const ref of data.timeline) {
      if (ref.type === "slide") {
        const slide = slideById.get(ref.slideId);
        if (slide) {
          rawItems.push({ kind: "slide", slide, slideId: slide.id || ref.slideId });
        }
      } else if (ref.type === "song") {
        const key = makeSongKey(ref.section, ref.musicId, ref.chartIndex);
        const entry = songByPrimaryKey.get(key) ?? songByLxnsKey.get(key);
        if (entry && !usedEntries.has(entry)) {
          usedEntries.add(entry);
          rawItems.push({ kind: "song", entry });
        }
      }
    }

    // Append any enabled songs not yet referenced in timeline so nothing is ever lost
    for (const entry of defaultSongs) {
      if (!usedEntries.has(entry)) {
        usedEntries.add(entry);
        rawItems.push({ kind: "song", entry });
      }
    }
  } else {
    const opSlides = data.opSlides ?? [];
    opSlides.forEach((s, idx) => {
      const slideId = s.id?.trim() || `op_${idx}`;
      rawItems.push({ kind: "slide", slide: { ...s, id: slideId }, slideId });
    });
    if (opSlides.length === 0 && data.slides && data.slides.length > 0) {
      data.slides.forEach((s, idx) => {
        const slideId = s.id?.trim() || `slide_${idx}`;
        rawItems.push({ kind: "slide", slide: { ...s, id: slideId }, slideId });
      });
    }
    for (const entry of defaultSongs) {
      rawItems.push({ kind: "song", entry });
    }
    (data.edSlides ?? []).forEach((s, idx) => {
      const slideId = s.id?.trim() || `ed_${idx}`;
      rawItems.push({ kind: "slide", slide: { ...s, id: slideId }, slideId });
    });
  }

  const totalSongs = rawItems.reduce((acc, item) => acc + (item.kind === "song" ? 1 : 0), 0);
  let songCounter = 0;

  return rawItems.map((item): UnifiedTimelineItem => {
    if (item.kind === "slide") {
      return {
        kind: "slide",
        slide: item.slide,
        slideId: item.slideId,
        slideFileName: `slide-${sanitizeSlideId(item.slideId)}.mp4`,
      };
    }
    songCounter += 1;
    const seq = String(songCounter).padStart(2, "0");
    const rankStr = String(item.entry.rank).padStart(2, "0");
    return {
      kind: "song",
      entry: item.entry,
      clipIndex: songCounter,
      totalSongs,
      clipFileName: `clip_${seq}_${item.entry.section}_${rankStr}_${item.entry.musicId}.mp4`,
    };
  });
}

/**
 * Standard B50 video playback order for songs — matches `buildUnifiedTimeline(data)` song order.
 */
export function buildPlaybackOrder(data: B50Data): PlaybackOrderItem[] {
  return buildUnifiedTimeline(data)
    .filter((item): item is Extract<UnifiedTimelineItem, { kind: "song" }> => item.kind === "song")
    .map((item) => ({
      orderIndex: item.clipIndex,
      entry: item.entry,
      clipFileName: item.clipFileName,
    }));
}
