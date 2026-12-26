import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createDefaultSlidesAndTimeline,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  type B50Data,
  type B50RenderSettings,
  type B50ThemeConfig,
  type SkinSource,
} from "./types";

export function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      out[arg.slice(2)] = argv[++i];
    } else {
      out[arg.slice(2)] = "true";
    }
  }
  return out;
}

export async function loadB50Data(args: Record<string, string>): Promise<B50Data> {
  const inputUrl = args["b50-url"] || process.env.B50_INPUT_URL || "";
  let raw: string;

  if (inputUrl && /^https?:\/\//i.test(inputUrl)) {
    const res = await fetch(inputUrl, {
      headers: { "User-Agent": "maimai-b50-video-template/1.0" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch B50 JSON from ${inputUrl}: HTTP ${res.status}`);
    }
    raw = await res.text();
  } else {
    const inputPath = resolve(process.cwd(), args.input || args.b50 || "data/b50.json");
    raw = await readFile(inputPath, "utf8");
  }

  const parsed = JSON.parse(raw) as Partial<B50Data>;
  if (!parsed.user || !Array.isArray(parsed.b15) || !Array.isArray(parsed.b35)) {
    throw new Error("Invalid b50.json: missing user, b15, or b35");
  }

  const settings: B50RenderSettings = {
    ...DEFAULT_SETTINGS,
    ...(parsed.settings ?? {}),
  };

  const theme: B50ThemeConfig = {
    ...DEFAULT_THEME,
    ...(parsed.theme ?? {}),
  };

  // Merge Skin Pack v1 reference (CLI overrides > b50.json > undefined -> falls back to theme.preset)
  let skin: SkinSource | undefined = parsed.skin ? { ...parsed.skin } : undefined;
  if (args.skin || args["skin-url"] || args["skin-path"]) {
    skin = {
      ...(skin ?? {}),
      ...(args.skin ? { id: args.skin } : {}),
      ...(args["skin-url"] ? { url: args["skin-url"] } : {}),
      ...(args["skin-path"] ? { localPath: args["skin-path"] } : {}),
    };
  }

  if (args.width) settings.width = Number(args.width) || settings.width;
  if (args.height) settings.height = Number(args.height) || settings.height;
  if (args.fps) settings.fps = Number(args.fps) || settings.fps;
  if (args.duration) settings.clipDurationSec = Number(args.duration) || settings.clipDurationSec;
  if (args["hi-speed"]) settings.hiSpeed = Number(args["hi-speed"]) || settings.hiSpeed;
  if (args["music-offset"] !== undefined) {
    const v = Number(args["music-offset"]);
    if (Number.isFinite(v)) settings.musicOffsetMs = v;
  }
  if (args["sound-offset"] !== undefined) {
    const v = Number(args["sound-offset"]);
    if (Number.isFinite(v)) settings.soundOffsetMs = v;
  }
  if (args.transition !== undefined) {
    const v = Number(args.transition);
    if (Number.isFinite(v) && v >= 0) settings.transitionDurationSec = v;
  }

  const hasExplicitSlidesOrTimeline =
    Array.isArray(parsed.slides) ||
    Array.isArray(parsed.timeline) ||
    (Array.isArray(parsed.opSlides) && parsed.opSlides.length > 0) ||
    (Array.isArray(parsed.edSlides) && parsed.edSlides.length > 0);

  const defaultSlidesAndTimeline = hasExplicitSlidesOrTimeline
    ? null
    : createDefaultSlidesAndTimeline({
        user: parsed.user,
        b15: parsed.b15,
        b35: parsed.b35,
      });

  return {
    schemaVersion: parsed.schemaVersion ?? 2,
    generatedAt: parsed.generatedAt ?? new Date().toISOString(),
    user: parsed.user,
    settings,
    theme,
    ...(skin ? { skin } : {}),
    ...(Array.isArray(parsed.slides)
      ? { slides: parsed.slides }
      : defaultSlidesAndTimeline
        ? { slides: defaultSlidesAndTimeline.slides }
        : {}),
    ...(Array.isArray(parsed.timeline)
      ? { timeline: parsed.timeline }
      : defaultSlidesAndTimeline
        ? { timeline: defaultSlidesAndTimeline.timeline }
        : {}),
    opSlides: parsed.opSlides ?? [],
    edSlides: parsed.edSlides ?? [],
    b15: parsed.b15,
    b35: parsed.b35,
  };
}
