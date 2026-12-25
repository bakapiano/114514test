import { existsSync } from "node:fs";
import { GlobalFonts } from "@napi-rs/canvas";

let fontsLoaded = false;

export const FONT_FAMILY_SANS =
  '"Noto Sans CJK JP", "Noto Sans CJK SC", "Microsoft YaHei", "Yu Gothic UI", "Segoe UI", "DejaVu Sans", sans-serif';
export const FONT_FAMILY_NUM =
  '"Segoe UI", "Noto Sans", "DejaVu Sans", "Noto Sans CJK JP", "Microsoft YaHei", sans-serif';

export function ensureFontsLoaded(): void {
  if (fontsLoaded) return;
  fontsLoaded = true;

  const fontDirs = [
    "/usr/share/fonts/opentype/noto",
    "/usr/share/fonts/truetype/noto",
    "/usr/share/fonts/truetype/dejavu",
    "/usr/share/fonts/noto-cjk",
    "C:\\Windows\\Fonts",
  ];

  for (const dir of fontDirs) {
    if (existsSync(dir)) {
      try {
        GlobalFonts.loadFontsFromDir(dir);
      } catch {
        // Ignore individual font directory scan failures
      }
    }
  }
}
