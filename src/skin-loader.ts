import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join, posix, resolve } from "node:path";
import { GlobalFonts, loadImage } from "@napi-rs/canvas";
import JSZip from "jszip";
import {
  DEFAULT_SKIN_FONT_NUM,
  DEFAULT_SKIN_FONT_SANS,
  getBuiltinSkinManifest,
  normalizeSkinManifest,
} from "./skin-renderer";
import type {
  LoadedSkin,
  SkinDrawableImage,
  SkinLoadedAssets,
  SkinManifest,
  SkinSource,
} from "./skin-types";
import type { B50ThemeConfig } from "./types";

const registeredFontKeys = new Set<string>();
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg"]);

function isSafeRelativePath(rel: string): boolean {
  const normalized = posix.normalize(rel.replace(/\\/g, "/"));
  if (!normalized || normalized.startsWith("/") || normalized.startsWith("..")) return false;
  return true;
}

function sanitizeFontFamilyName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function registerSkinFontBuffer(buf: Buffer, familyName: string): string | null {
  try {
    const hash = createHash("sha1").update(buf).digest("hex").slice(0, 10);
    const uniqueFamily = `${sanitizeFontFamilyName(familyName)}_${hash}`;
    if (!registeredFontKeys.has(uniqueFamily)) {
      GlobalFonts.register(buf, uniqueFamily);
      registeredFontKeys.add(uniqueFamily);
    }
    return uniqueFamily;
  } catch (err) {
    console.warn(`[SkinLoader] Failed to register font ${familyName}: ${(err as Error).message}`);
    return null;
  }
}

async function decodeImageBuffer(buf: Buffer | null, label: string): Promise<SkinDrawableImage | null> {
  if (!buf || buf.length === 0) return null;
  try {
    const img = await loadImage(buf);
    return img as unknown as SkinDrawableImage;
  } catch (err) {
    console.warn(`[SkinLoader] Failed to decode image ${label}: ${(err as Error).message}`);
    return null;
  }
}

interface SkinArchiveReader {
  readBytes(relPath: string): Promise<Buffer | null>;
  listDir(relDir: string): Promise<string[]>;
  resolveAudioFile?(relPath: string): Promise<string | null>;
}

const AUDIO_EXTS = new Set([".m4a", ".mp3", ".wav", ".aac", ".ogg"]);

function isPathInside(parentDir: string, candidatePath: string): boolean {
  const parent = resolve(parentDir);
  const child = resolve(candidatePath);
  if (child === parent) return false;
  const sep = parent.endsWith("\\") || parent.endsWith("/") ? "" : process.platform === "win32" ? "\\" : "/";
  const pNorm = process.platform === "win32" ? parent.toLowerCase() : parent;
  const cNorm = process.platform === "win32" ? child.toLowerCase() : child;
  return cNorm.startsWith(pNorm + sep);
}

function createDirReader(rootDir: string, siblingAllowedRoot?: string): SkinArchiveReader {
  return {
    async readBytes(relPath: string): Promise<Buffer | null> {
      if (!isSafeRelativePath(relPath)) return null;
      const fullPath = join(rootDir, ...relPath.replace(/\\/g, "/").split("/"));
      if (!existsSync(fullPath)) return null;
      try {
        const st = await stat(fullPath);
        if (!st.isFile()) return null;
        return await readFile(fullPath);
      } catch {
        return null;
      }
    },
    async listDir(relDir: string): Promise<string[]> {
      if (!isSafeRelativePath(relDir)) return [];
      const cleaned = relDir.replace(/\\/g, "/").replace(/\/+$/, "");
      const fullDir = join(rootDir, ...cleaned.split("/"));
      if (!existsSync(fullDir)) return [];
      try {
        const entries = await readdir(fullDir, { withFileTypes: true });
        return entries
          .filter((e) => e.isFile())
          .map((e) => `${cleaned}/${e.name}`);
      } catch {
        return [];
      }
    },
    async resolveAudioFile(relPath: string): Promise<string | null> {
      const normalized = relPath.replace(/\\/g, "/").trim();
      if (!normalized || normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return null;
      const allowedRoot = siblingAllowedRoot ?? rootDir;
      const candidate = resolve(rootDir, normalized);
      if (!isPathInside(allowedRoot, candidate)) return null;
      if (!AUDIO_EXTS.has(extname(candidate).toLowerCase())) return null;
      if (!existsSync(candidate)) return null;
      try {
        const st = await stat(candidate);
        return st.isFile() ? candidate : null;
      } catch {
        return null;
      }
    },
  };
}

async function createZipReader(zipBuf: Buffer, audioCacheDir?: string): Promise<SkinArchiveReader> {
  const zip = await JSZip.loadAsync(zipBuf);

  // Detect optional single top-level wrapper folder (e.g. "my-skin/skin.json")
  let prefix = "";
  if (!zip.file("skin.json")) {
    const manifestEntry = Object.keys(zip.files).find(
      (k) => !zip.files[k].dir && (k === "skin.json" || k.endsWith("/skin.json")),
    );
    if (manifestEntry) {
      prefix = manifestEntry.slice(0, manifestEntry.length - "skin.json".length);
    }
  }

  return {
    async readBytes(relPath: string): Promise<Buffer | null> {
      if (!isSafeRelativePath(relPath)) return null;
      const normalized = posix.normalize(relPath.replace(/\\/g, "/")).replace(/^\/+/, "");
      const entry = zip.file(prefix + normalized) ?? zip.file(normalized);
      if (!entry || entry.dir) return null;
      try {
        return await entry.async("nodebuffer");
      } catch {
        return null;
      }
    },
    async listDir(relDir: string): Promise<string[]> {
      if (!isSafeRelativePath(relDir)) return [];
      const cleaned = posix.normalize(relDir.replace(/\\/g, "/")).replace(/^\/+|\/+$/g, "");
      const targetPrefix = prefix + cleaned + "/";
      const out: string[] = [];
      for (const [key, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;
        if (!key.startsWith(targetPrefix)) continue;
        const remainder = key.slice(targetPrefix.length);
        if (!remainder || remainder.includes("/")) continue;
        out.push(`${cleaned}/${remainder}`);
      }
      return out;
    },
    async resolveAudioFile(relPath: string): Promise<string | null> {
      if (!audioCacheDir || !isSafeRelativePath(relPath)) return null;
      const ext = extname(relPath).toLowerCase();
      if (!AUDIO_EXTS.has(ext)) return null;
      const normalized = posix.normalize(relPath.replace(/\\/g, "/")).replace(/^\/+/, "");
      const entry = zip.file(prefix + normalized) ?? zip.file(normalized);
      if (!entry || entry.dir) return null;
      try {
        const buf = await entry.async("nodebuffer");
        if (!buf.length) return null;
        await mkdir(audioCacheDir, { recursive: true });
        const hash = createHash("sha1").update(buf).digest("hex").slice(0, 16);
        const outPath = join(audioCacheDir, `${hash}${ext}`);
        if (!existsSync(outPath)) {
          await writeFile(outPath, buf);
        }
        return outPath;
      } catch {
        return null;
      }
    },
  };
}

async function loadOptionalImage(
  reader: SkinArchiveReader,
  relPath: string | undefined,
): Promise<SkinDrawableImage | null> {
  if (!relPath) return null;
  const buf = await reader.readBytes(relPath);
  return decodeImageBuffer(buf, relPath);
}

async function hydrateSkinFromReader(
  reader: SkinArchiveReader,
  fallbackPreset: string,
  sourceLabel: string,
): Promise<LoadedSkin> {
  const manifestBuf = await reader.readBytes("skin.json");
  let rawManifest: Partial<SkinManifest> | null = null;
  if (manifestBuf) {
    rawManifest = JSON.parse(manifestBuf.toString("utf8")) as Partial<SkinManifest>;
  }
  const manifest = normalizeSkinManifest(rawManifest, fallbackPreset);
  const assets: SkinLoadedAssets = {};

  // 1. Load optional frame & slot images concurrently
  const [
    bgImg,
    contentFrameImg,
    introBgImg,
    overlayImg,
    cardBgImg,
    commentBgImg,
    jacketFrameImg,
    stageBezelImg,
  ] = await Promise.all([
    loadOptionalImage(reader, manifest.background.image),
    loadOptionalImage(reader, manifest.background.contentFrameImage),
    loadOptionalImage(reader, manifest.background.introBgImage),
    loadOptionalImage(reader, manifest.background.overlayImage),
    loadOptionalImage(reader, manifest.slots.scoreCard?.bgImage),
    loadOptionalImage(reader, manifest.slots.commentBox?.bgImage),
    loadOptionalImage(reader, manifest.slots.jacket?.frameImage),
    loadOptionalImage(reader, manifest.chartStage.bezelImage),
  ]);

  if (bgImg) assets.bgImage = bgImg;
  if (contentFrameImg) assets.contentFrameImage = contentFrameImg;
  if (introBgImg) assets.introBgImage = introBgImg;
  if (overlayImg) assets.overlayImage = overlayImg;
  if (cardBgImg) assets.cardBgImage = cardBgImg;
  if (commentBgImg) assets.commentBgImage = commentBgImg;
  if (jacketFrameImg) assets.jacketFrameImage = jacketFrameImg;
  if (stageBezelImg) assets.stageBezelImage = stageBezelImg;

  // 2. Load per-difficulty card backgrounds, DX stars, achievement digits, and level digits (maigen-prism)
  const mc = manifest.maigenCard;
  const cardBgSources = mc?.cardBgByDifficulty ?? manifest.scorehub?.cardBgByDifficulty;
  if (cardBgSources) {
    const map: Record<string, SkinDrawableImage> = {};
    await Promise.all(
      Object.entries(cardBgSources).map(async ([key, relPath]) => {
        const img = await loadOptionalImage(reader, relPath);
        if (img) map[key] = img;
      }),
    );
    if (Object.keys(map).length > 0) assets.cardBgByDifficulty = map;
  }

  if (mc?.starImages) {
    const stars: Record<string, SkinDrawableImage> = {};
    await Promise.all(
      Object.entries(mc.starImages).map(async ([key, relPath]) => {
        const img = await loadOptionalImage(reader, relPath);
        if (img) stars[key] = img;
      }),
    );
    if (Object.keys(stars).length > 0) assets.dxStars = stars;
  }

  // 2b. Load Score Hub 1:1 nameplate, rating bars, rating digits, and DX star gauges
  const sh = manifest.scorehub;
  if (sh) {
    const [plateImg, avatarImg, nameBgImg, shougouImg, classRankImg, designBarImg, brandLogoImg] = await Promise.all([
      loadOptionalImage(reader, sh.plateImage),
      loadOptionalImage(reader, sh.avatarPlaceholderImage),
      loadOptionalImage(reader, sh.nameBgImage),
      loadOptionalImage(reader, sh.shougouImage),
      loadOptionalImage(reader, sh.classRankImage),
      loadOptionalImage(reader, sh.designBarImage),
      loadOptionalImage(reader, sh.brandLogoImage),
    ]);
    if (plateImg) assets.plateImage = plateImg;
    if (avatarImg) assets.avatarPlaceholderImage = avatarImg;
    if (nameBgImg) assets.nameBgImage = nameBgImg;
    if (shougouImg) assets.shougouImage = shougouImg;
    if (classRankImg) assets.classRankImage = classRankImg;
    if (designBarImg) assets.designBarImage = designBarImg;
    if (brandLogoImg) assets.brandLogoImage = brandLogoImg;

    if (sh.ratingBarDir) {
      const dir = sh.ratingBarDir.replace(/\/+$/, "");
      const bars: Record<string, SkinDrawableImage> = {};
      await Promise.all(
        Array.from({ length: 11 }, (_, idx) => String(idx + 1).padStart(2, "0")).map(async (k) => {
          const img = await loadOptionalImage(reader, `${dir}/${k}.png`);
          if (img) bars[k] = img;
        }),
      );
      if (Object.keys(bars).length > 0) assets.ratingBars = bars;
    }

    if (sh.ratingDigitDir) {
      const dir = sh.ratingDigitDir.replace(/\/+$/, "");
      const digits: Record<string, SkinDrawableImage> = {};
      await Promise.all(
        ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map(async (d) => {
          const img = await loadOptionalImage(reader, `${dir}/${d}.png`);
          if (img) digits[d] = img;
        }),
      );
      if (Object.keys(digits).length > 0) assets.ratingDigits = digits;
    }

    if (sh.dxStarDir) {
      const dir = sh.dxStarDir.replace(/\/+$/, "");
      const stars: Record<string, SkinDrawableImage> = { ...(assets.dxStars ?? {}) };
      await Promise.all(
        ["1", "2", "3", "4", "5"].map(async (s) => {
          const img = await loadOptionalImage(reader, `${dir}/${s}.png`);
          if (img) stars[s] = img;
        }),
      );
      if (Object.keys(stars).length > 0) assets.dxStars = stars;
    }
  }

  if (mc?.achievementNumberDir) {
    const dir = mc.achievementNumberDir.replace(/\/+$/, "");
    const digits: Record<string, SkinDrawableImage> = {};
    await Promise.all(
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map(async (d) => {
        const img = await loadOptionalImage(reader, `${dir}/${d}.png`);
        if (img) digits[d] = img;
      }),
    );
    if (Object.keys(digits).length > 0) assets.achievementDigits = digits;
  }

  if (mc?.levelNumberDir) {
    const root = mc.levelNumberDir.replace(/\/+$/, "");
    const lvDigits: Record<string, SkinDrawableImage> = {};
    const tokens = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "plus"];
    const jobs: Array<Promise<void>> = [];
    for (let diff = 0; diff <= 4; diff++) {
      for (const tok of tokens) {
        jobs.push(
          loadOptionalImage(reader, `${root}/${diff}/${tok}.png`).then((img) => {
            if (img) lvDigits[`${diff}/${tok}`] = img;
          }),
        );
      }
    }
    await Promise.all(jobs);
    if (Object.keys(lvDigits).length > 0) assets.levelDigits = lvDigits;
  }

  // 3. Load custom badges from badge image directory
  const badgeDirs = new Set<string>();
  if (manifest.slots.rankBadge?.imageDir) badgeDirs.add(manifest.slots.rankBadge.imageDir);
  if (manifest.slots.statusBadges?.imageDir) badgeDirs.add(manifest.slots.statusBadges.imageDir);
  badgeDirs.add("assets/badges");

  const badges: Record<string, SkinDrawableImage> = {};
  for (const dir of badgeDirs) {
    const files = await reader.listDir(dir);
    await Promise.all(
      files.map(async (filePath) => {
        const ext = extname(filePath).toLowerCase();
        if (!IMAGE_EXTS.has(ext)) return;
        const token = basename(filePath, ext).toUpperCase();
        if (badges[token]) return;
        const buf = await reader.readBytes(filePath);
        const img = await decodeImageBuffer(buf, filePath);
        if (img) {
          badges[token] = img;
        }
      }),
    );
  }
  if (Object.keys(badges).length > 0) {
    assets.badges = badges;
  }

  // 4. Register custom fonts if bundled in skin pack
  const fontFamilies: { sans?: string; number?: string } = {};
  if (manifest.fonts?.sans) {
    const buf = await reader.readBytes(manifest.fonts.sans);
    if (buf) {
      const fam = registerSkinFontBuffer(buf, `Skin_${manifest.id}_Sans`);
      if (fam) fontFamilies.sans = `"${fam}", ${DEFAULT_SKIN_FONT_SANS}`;
    }
  }
  if (manifest.fonts?.number) {
    const buf = await reader.readBytes(manifest.fonts.number);
    if (buf) {
      const fam = registerSkinFontBuffer(buf, `Skin_${manifest.id}_Num`);
      if (fam) fontFamilies.number = `"${fam}", ${DEFAULT_SKIN_FONT_NUM}`;
    }
  }
  if (fontFamilies.sans || fontFamilies.number) {
    assets.fontFamilies = fontFamilies;
  }

  // 5. Resolve optional OP/ED slide BGM audio file paths
  if (manifest.slideAudio && reader.resolveAudioFile) {
    const [openingPath, endingPath] = await Promise.all([
      manifest.slideAudio.opening ? reader.resolveAudioFile(manifest.slideAudio.opening) : Promise.resolve(null),
      manifest.slideAudio.ending ? reader.resolveAudioFile(manifest.slideAudio.ending) : Promise.resolve(null),
    ]);
    if (openingPath || endingPath) {
      assets.slideAudio = {
        ...(openingPath ? { opening: openingPath } : {}),
        ...(endingPath ? { ending: endingPath } : {}),
      };
    }
  }

  return { manifest, assets, sourceLabel };
}

async function downloadRemoteSkinZip(url: string, cacheDir: string): Promise<Buffer> {
  await mkdir(cacheDir, { recursive: true });
  const hash = createHash("sha256").update(url).digest("hex").slice(0, 24);
  const cachePath = join(cacheDir, `${hash}.zip`);
  if (existsSync(cachePath)) {
    return readFile(cachePath);
  }

  const res = await fetch(url, {
    headers: { "User-Agent": "maimai-b50-video-template/1.0" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching skin pack from ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 22) {
    throw new Error(`Invalid zip skin pack from ${url} (${buf.length} bytes)`);
  }
  await writeFile(cachePath, buf);
  return buf;
}

export interface LoadSkinOptions {
  /** Project root where `skins/` and `.cache/skins/` live (defaults to process.cwd()) */
  assetRoot?: string;
  /** Declarative skin reference from b50.json or CLI */
  skin?: SkinSource;
  /** Legacy theme preset fallback (maigen-prism | dark-neon | frost-glass | arcade-prism) */
  theme?: B50ThemeConfig;
}

/**
 * Node-side Skin Pack v1 loader.
 * Resolution priority:
 * 1. `skin.localPath` (local folder or `.zip` archive)
 * 2. `skin.url` (remote `https://.../skin.zip`, cached in `.cache/skins/`)
 * 3. `skin.id` -> `skins/<id>/` directory
 * 4. `theme.preset` -> `skins/<preset>/` directory
 * 5. Built-in in-memory fallback manifest (`getBuiltinSkinManifest`)
 */
export async function loadSkinPack(opts: LoadSkinOptions = {}): Promise<LoadedSkin> {
  const assetRoot = opts.assetRoot ? resolve(opts.assetRoot) : process.cwd();
  const fallbackPreset = opts.skin?.id || opts.theme?.preset || "maigen-prism";
  const skin = opts.skin;

  const skinsRoot = join(assetRoot, "skins");
  const audioCacheDir = join(assetRoot, ".cache", "skins", "audio");

  // 1. Local path (folder or .zip)
  if (skin?.localPath && skin.localPath.trim()) {
    const resolvedPath = isAbsolute(skin.localPath)
      ? skin.localPath
      : resolve(assetRoot, skin.localPath);
    if (existsSync(resolvedPath)) {
      const st = await stat(resolvedPath);
      if (st.isDirectory()) {
        return hydrateSkinFromReader(
          createDirReader(resolvedPath, isPathInside(skinsRoot, resolvedPath) ? skinsRoot : undefined),
          fallbackPreset,
          `local-dir:${resolvedPath}`,
        );
      }
      if (st.isFile() && resolvedPath.toLowerCase().endsWith(".zip")) {
        const buf = await readFile(resolvedPath);
        const reader = await createZipReader(buf, audioCacheDir);
        return hydrateSkinFromReader(reader, fallbackPreset, `local-zip:${resolvedPath}`);
      }
    } else {
      console.warn(`[SkinLoader] Local skin path not found: ${resolvedPath}, falling back.`);
    }
  }

  // 2. Remote URL (.zip) with .cache/skins/ caching
  if (skin?.url && /^https?:\/\//i.test(skin.url.trim())) {
    const url = skin.url.trim();
    try {
      const cacheDir = join(assetRoot, ".cache", "skins");
      const zipBuf = await downloadRemoteSkinZip(url, cacheDir);
      const reader = await createZipReader(zipBuf, audioCacheDir);
      return hydrateSkinFromReader(reader, fallbackPreset, `remote-zip:${url}`);
    } catch (err) {
      console.warn(`[SkinLoader] Failed to load remote skin ${url}: ${(err as Error).message}, falling back.`);
    }
  }

  // 3 & 4. Built-in folder under skins/<id>/ (gracefully falls back to skins/maigen-prism/ for legacy IDs)
  const skinId = (skin?.id || opts.theme?.preset || "maigen-prism").trim();
  const safeId = skinId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (safeId) {
    const builtinDir = join(skinsRoot, safeId);
    if (existsSync(join(builtinDir, "skin.json"))) {
      return hydrateSkinFromReader(createDirReader(builtinDir, skinsRoot), safeId, `builtin:${safeId}`);
    }
  }
  const defaultBuiltinDir = join(skinsRoot, "maigen-prism");
  if (existsSync(join(defaultBuiltinDir, "skin.json"))) {
    return hydrateSkinFromReader(
      createDirReader(defaultBuiltinDir, skinsRoot),
      "maigen-prism",
      `builtin:maigen-prism(fallback:${safeId || "default"})`,
    );
  }

  // 5. Pure in-memory fallback (guarantees zero failures even if skins/ dir is absent)
  return {
    manifest: getBuiltinSkinManifest(fallbackPreset),
    assets: {},
    sourceLabel: `fallback:${fallbackPreset}`,
  };
}
