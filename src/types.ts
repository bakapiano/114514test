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

export interface SlideCardConfig {
  id?: string;
  title: string;
  subtitle?: string;
  body?: string;
  durationSec: number;
}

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
 * Standard B50 video playback order:
 * Visible B35 (#35 -> #1), then visible B15 (#15 -> #1).
 */
export function buildPlaybackOrder(data: B50Data): PlaybackOrderItem[] {
  const b35Ordered = [...data.b35].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);
  const b15Ordered = [...data.b15].filter((e) => !e.hidden).sort((a, b) => b.rank - a.rank);
  const combined = [...b35Ordered, ...b15Ordered];
  return combined.map((entry, idx) => {
    const orderIndex = idx + 1;
    const seq = String(orderIndex).padStart(2, "0");
    const rankStr = String(entry.rank).padStart(2, "0");
    return {
      orderIndex,
      entry,
      clipFileName: `clip_${seq}_${entry.section}_${rankStr}_${entry.musicId}.mp4`,
    };
  });
}
