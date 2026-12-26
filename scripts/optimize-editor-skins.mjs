#!/usr/bin/env node
/**
 * Reproducible web-editor asset optimizer (`editor/public/` ONLY).
 * Leaves root `skins/` and `assets/` (used by Node CLI video rendering) 100% untouched!
 *
 * 1. Transcodes the 11 maimai hit-sound WAVs from `assets/chart/*.wav` into compact
 *    96k mono 48kHz AAC `.m4a` (`+faststart`) under `editor/public/assets/maimai/chart/`
 *    and removes the bloated `.wav` copies from `editor/public/assets/maimai/chart/`.
 * 2. Converts all PNG/JPG assets under `editor/public/skins/{maigen-prism,maigen-circle,scorehub-card}/`
 *    (sourced idempotently from root `skins/<id>/`) to high-quality WebP with full alpha,
 *    rewrites explicit image paths in `editor/public/skins/<id>/skin.json` to `.webp`,
 *    and removes the `.png`/`.jpg` copies under `editor/public/skins/<id>/`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SKIN_IDS = ["maigen-prism", "maigen-circle", "scorehub-card"];
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg"]);

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function rewriteImagePathsToWebp(val) {
  if (typeof val === "string") {
    return val.replace(/\.(png|jpe?g)$/i, ".webp");
  }
  if (Array.isArray(val)) {
    return val.map(rewriteImagePathsToWebp);
  }
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = rewriteImagePathsToWebp(v);
    }
    return out;
  }
  return val;
}

function optimizeHitSounds() {
  const srcDir = path.join(ROOT, "assets", "chart");
  const dstDir = path.join(ROOT, "editor", "public", "assets", "maimai", "chart");
  fs.mkdirSync(dstDir, { recursive: true });

  const wavFiles = fs
    .readdirSync(srcDir)
    .filter((f) => f.toLowerCase().endsWith(".wav"))
    .sort();

  let beforeBytes = 0;
  let afterBytes = 0;
  const converted = [];

  for (const wavName of wavFiles) {
    const srcPath = path.join(srcDir, wavName);
    const m4aName = wavName.replace(/\.wav$/i, ".m4a");
    const dstPath = path.join(dstDir, m4aName);
    const srcSize = fs.statSync(srcPath).size;
    beforeBytes += srcSize;

    execFileSync("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      srcPath,
      "-c:a",
      "aac",
      "-b:a",
      "64k",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-movflags",
      "+faststart",
      dstPath,
    ]);

    const dstSize = fs.statSync(dstPath).size;
    afterBytes += dstSize;
    converted.push({ m4aName, srcSize, dstSize });

    // Remove the bloated .wav copy from editor/public/ ONLY
    const oldWavInPublic = path.join(dstDir, wavName);
    if (fs.existsSync(oldWavInPublic)) {
      fs.unlinkSync(oldWavInPublic);
    }
  }

  console.log(
    `[HitSounds] Transcoded ${converted.length} files -> editor/public/assets/maimai/chart/*.m4a: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${((1 - afterBytes / beforeBytes) * 100).toFixed(1)}%)`,
  );
  for (const c of converted) {
    console.log(
      `  - ${c.m4aName}: ${(c.srcSize / 1024).toFixed(1)} KB -> ${(c.dstSize / 1024).toFixed(1)} KB`,
    );
  }
  return { count: converted.length, beforeBytes, afterBytes };
}

function optimizeEditorSkins() {
  const summary = [];

  for (const skinId of SKIN_IDS) {
    const srcSkinDir = path.join(ROOT, "skins", skinId);
    const dstSkinDir = path.join(ROOT, "editor", "public", "skins", skinId);
    fs.mkdirSync(dstSkinDir, { recursive: true });

    // 1. Convert all PNG/JPG assets from skins/<id>/ into editor/public/skins/<id>/**/*.webp
    const srcFiles = walkFiles(srcSkinDir);
    let beforeBytes = 0;
    let afterBytes = 0;
    let imgCount = 0;

    for (const srcPath of srcFiles) {
      const rel = path.relative(srcSkinDir, srcPath);
      const ext = path.extname(srcPath).toLowerCase();

      if (rel === "skin.json") continue; // handled below with rewritten .webp paths

      if (IMAGE_EXTS.has(ext)) {
        const relWebp = rel.replace(/\.(png|jpe?g)$/i, ".webp");
        const dstPath = path.join(dstSkinDir, relWebp);
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });

        const srcSize = fs.statSync(srcPath).size;
        beforeBytes += srcSize;

        const isSprite = /[/\\](badges|numbers|stars|dx_stars|rating_digits)[/\\]/i.test(rel);
        const quality = ext === ".png" ? (isSprite ? "92" : "90") : "88";

        execFileSync("ffmpeg", [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          srcPath,
          "-c:v",
          "libwebp",
          "-quality",
          quality,
          "-compression_level",
          "6",
          dstPath,
        ]);

        const dstSize = fs.statSync(dstPath).size;
        afterBytes += dstSize;
        imgCount++;
      } else {
        // Mirror non-image files (LICENSE.md, audio/*.m4a, etc.)
        const dstPath = path.join(dstSkinDir, rel);
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });
        fs.copyFileSync(srcPath, dstPath);
      }
    }

    // 2. Remove ALL leftover .png/.jpg/.jpeg files inside editor/public/skins/<id>/
    for (const existing of walkFiles(dstSkinDir)) {
      const ext = path.extname(existing).toLowerCase();
      if (IMAGE_EXTS.has(ext)) {
        fs.unlinkSync(existing);
      }
    }

    // 3. Rewrite skin.json image paths to .webp in editor/public/skins/<id>/skin.json
    const rawManifest = JSON.parse(fs.readFileSync(path.join(srcSkinDir, "skin.json"), "utf8"));
    const webpManifest = rewriteImagePathsToWebp(rawManifest);
    fs.writeFileSync(
      path.join(dstSkinDir, "skin.json"),
      JSON.stringify(webpManifest, null, 2) + "\n",
      "utf8",
    );

    console.log(
      `[Skin:${skinId}] Converted ${imgCount} images -> .webp: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${((1 - afterBytes / beforeBytes) * 100).toFixed(1)}%)`,
    );
    summary.push({ skinId, imgCount, beforeBytes, afterBytes });
  }

  return summary;
}

const hitStats = optimizeHitSounds();
const skinStats = optimizeEditorSkins();

const totalImgBefore = skinStats.reduce((s, x) => s + x.beforeBytes, 0);
const totalImgAfter = skinStats.reduce((s, x) => s + x.afterBytes, 0);
console.log(
  `\n[Summary] Total editor/public asset savings: Hit-sounds ${(hitStats.beforeBytes / 1024).toFixed(1)} KB -> ${(hitStats.afterBytes / 1024).toFixed(1)} KB | Skin images ${(totalImgBefore / 1024).toFixed(1)} KB -> ${(totalImgAfter / 1024).toFixed(1)} KB`,
);
