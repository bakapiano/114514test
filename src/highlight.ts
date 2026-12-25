import {
  TimingTimeline,
  type Chart,
  type Note,
} from "../vendor/maimai-chart-engine/src/index";

export interface ClipWindow {
  startChartMs: number;
  endChartMs: number;
  /** Exact music playback start time in seconds (may be negative if clip starts during lead-in; audio mixer pads silence) */
  musicStartSec: number;
  leadInMs: number;
  firstMs: number;
  musicOffsetMs: number;
}

export interface DensityProfile {
  bucketSec: number;
  totalDurationSec: number;
  buckets: number[];
  maxDensity: number;
}

function noteWeight(note: Note): number {
  switch (note.type) {
    case "break":
      return 2.2;
    case "slide":
      return note.isStartBreak ? 2.4 : 1.5;
    case "hold-start":
    case "hold-start-simultaneous":
      return note.isBreakHold ? 2.0 : 1.25;
    case "touch":
      return note.hasFirework ? 1.5 : 1.1;
    case "touch-hold-start":
      return 1.3;
    case "tap":
    case "simultaneous":
      return note.isEx ? 1.3 : 1.0;
    default:
      return 0.2;
  }
}

/**
 * Exact Lxns lead-in duration (4 beats at initial chart BPM).
 * Matches `SimaiParser.ts` (which prepends `{ timing: 0, bpm: firstBpm }` and shifts all events by +4 beats)
 * and `Lxns-Network/maimai-prober-frontend/src/pages/public/Chart/utils/timeConversion.ts`.
 */
export function getLeadInMs(bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return (60_000 * 4) / safeBpm;
}

/**
 * Canonical Lxns conversion: chart timeline ms -> MP3 audio time in seconds.
 * Formula: `(chartTimeMs - leadInMs - musicOffsetMs + firstMs) / 1000`.
 */
export function chartMsToMusicSec(
  chartTimeMs: number,
  leadInMs: number,
  firstMs = 0,
  musicOffsetMs = 0,
): number {
  return (chartTimeMs - leadInMs - musicOffsetMs + firstMs) / 1000;
}

/**
 * Canonical Lxns conversion: MP3 audio time in seconds -> chart timeline ms.
 * Formula: `musicTimeSec * 1000 + leadInMs + musicOffsetMs - firstMs`.
 */
export function musicSecToChartMs(
  musicTimeSec: number,
  leadInMs: number,
  firstMs = 0,
  musicOffsetMs = 0,
): number {
  return musicTimeSec * 1000 + leadInMs + musicOffsetMs - firstMs;
}

/**
 * Computes weighted note density per bucket in **audio seconds** (for waveform UI).
 */
export function computeDensityProfile(
  chart: Chart,
  bucketSec = 1.0,
  musicOffsetMs = 0,
): DensityProfile {
  const leadInMs = getLeadInMs(chart.bpm);
  const firstMs = chart.firstMs ?? 0;
  const safeOffsetMs = Number.isFinite(musicOffsetMs) ? musicOffsetMs : 0;
  const timeline = new TimingTimeline(chart.bpm, chart.bpmEvents);

  let maxChartMs = timeline.msFromBeat(Math.max(4, chart.measures * 4));
  for (const note of chart.notes) {
    if (note.timingMs > maxChartMs) maxChartMs = note.timingMs;
  }
  const totalDurationSec = Math.max(
    15,
    chartMsToMusicSec(maxChartMs, leadInMs, firstMs, safeOffsetMs) + 2,
  );
  const numBuckets = Math.max(1, Math.ceil(totalDurationSec / bucketSec));
  const buckets = new Array<number>(numBuckets).fill(0);

  for (const note of chart.notes) {
    const audioSec = chartMsToMusicSec(note.timingMs, leadInMs, firstMs, safeOffsetMs);
    const idx = Math.floor(audioSec / bucketSec);
    if (idx >= 0 && idx < numBuckets) {
      buckets[idx] += noteWeight(note);
    }
  }

  let maxDensity = 1;
  for (const v of buckets) {
    if (v > maxDensity) maxDensity = v;
  }

  return { bucketSec, totalDurationSec, buckets, maxDensity };
}

/**
 * Picks the highest-density climax window of `durationSec` from the chart.
 * Excludes intro/outro margins and snaps start to the nearest measure boundary.
 * Uses the exact Lxns `leadInMs` / `firstMs` / `musicOffsetMs` mapping so browser
 * preview and offline FFmpeg rendering agree to 0.0ms.
 */
export function selectHighlightWindow(
  chart: Chart,
  durationSec: number,
  explicitMusicStartSec?: number,
  musicOffsetMs = 0,
): ClipWindow {
  const leadInMs = getLeadInMs(chart.bpm);
  const firstMs = chart.firstMs ?? 0;
  const safeOffsetMs = Number.isFinite(musicOffsetMs) ? musicOffsetMs : 0;
  const durationMs = durationSec * 1000;
  const timeline = new TimingTimeline(chart.bpm, chart.bpmEvents);

  if (typeof explicitMusicStartSec === "number" && Number.isFinite(explicitMusicStartSec)) {
    const startChartMs = musicSecToChartMs(explicitMusicStartSec, leadInMs, firstMs, safeOffsetMs);
    return {
      startChartMs,
      endChartMs: startChartMs + durationMs,
      musicStartSec: explicitMusicStartSec,
      leadInMs,
      firstMs,
      musicOffsetMs: safeOffsetMs,
    };
  }

  let maxChartMs = timeline.msFromBeat(Math.max(4, chart.measures * 4));
  for (const note of chart.notes) {
    if (note.timingMs > maxChartMs) maxChartMs = note.timingMs;
  }

  const bucketMs = 500;
  const numBuckets = Math.max(1, Math.ceil((maxChartMs + 2000) / bucketMs));
  const weights = new Float64Array(numBuckets);

  for (const note of chart.notes) {
    const idx = Math.floor(note.timingMs / bucketMs);
    if (idx >= 0 && idx < numBuckets) {
      weights[idx] += noteWeight(note);
    }
  }

  const prefix = new Float64Array(numBuckets + 1);
  for (let i = 0; i < numBuckets; i++) {
    prefix[i + 1] = prefix[i] + weights[i];
  }

  const minAllowedChartMs = musicSecToChartMs(0, leadInMs, firstMs, safeOffsetMs);
  const minStartMs = Math.max(leadInMs + 12_000, minAllowedChartMs);
  const maxStartMs = Math.max(minStartMs, maxChartMs - durationMs - 4_000);

  const windowBuckets = Math.max(1, Math.round(durationMs / bucketMs));
  const minBucket = Math.min(numBuckets - 1, Math.floor(minStartMs / bucketMs));
  const maxBucket = Math.min(
    Math.max(minBucket, numBuckets - windowBuckets),
    Math.floor(maxStartMs / bucketMs),
  );

  let bestBucket = minBucket;
  let bestScore = -1;
  for (let b = minBucket; b <= maxBucket; b++) {
    const endB = Math.min(numBuckets, b + windowBuckets);
    const sum = prefix[endB] - prefix[b];
    const progressRatio = (b - minBucket) / Math.max(1, maxBucket - minBucket);
    const score = sum * (1 + 0.08 * progressRatio);
    if (score > bestScore) {
      bestScore = score;
      bestBucket = b;
    }
  }

  const rawStartMs = bestBucket * bucketMs;
  const rawBeat = timeline.beatFromMs(rawStartMs);
  const snappedBeat = Math.max(4, Math.round(rawBeat / 4) * 4);
  let startChartMs = timeline.msFromBeat(snappedBeat);

  if (startChartMs < minAllowedChartMs) {
    startChartMs = minAllowedChartMs;
  }
  if (startChartMs + durationMs > maxChartMs + 2000 && maxChartMs > durationMs) {
    startChartMs = Math.max(minAllowedChartMs, maxChartMs - durationMs);
  }

  const musicStartSec = chartMsToMusicSec(startChartMs, leadInMs, firstMs, safeOffsetMs);
  return {
    startChartMs,
    endChartMs: startChartMs + durationMs,
    musicStartSec,
    leadInMs,
    firstMs,
    musicOffsetMs: safeOffsetMs,
  };
}
