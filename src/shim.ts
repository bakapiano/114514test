import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createCanvas, Image as NapiImage, Path2D as NapiPath2D } from "@napi-rs/canvas";

let installed = false;

/**
 * Minimal browser-API shim so `@lxns-network/maimai-chart-engine` runs natively
 * on Node.js + `@napi-rs/canvas` (Skia) without Playwright or a headless browser.
 */
export function installCanvasShims(assetRoot: string): void {
  if (installed) return;
  installed = true;

  const srcDescriptor = Object.getOwnPropertyDescriptor(NapiImage.prototype, "src");

  function LocalImageShim() {
    const img = new NapiImage();
    if (srcDescriptor?.set && srcDescriptor?.get) {
      Object.defineProperty(img, "src", {
        configurable: true,
        enumerable: true,
        get() {
          return srcDescriptor.get!.call(img);
        },
        set(value: string | Buffer | Uint8Array) {
          if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
            srcDescriptor.set!.call(img, value);
            return;
          }
          const candidates = [
            value,
            resolve(assetRoot, value.replace(/^\/+/, "")),
            resolve(assetRoot, "assets/chart", value.split("/").pop() ?? ""),
          ];
          for (const candidate of candidates) {
            if (candidate && existsSync(candidate)) {
              srcDescriptor.set!.call(img, readFileSync(candidate));
              return;
            }
          }
        },
      });
    }
    return img;
  }

  const g = globalThis as Record<string, unknown>;
  g.Path2D = NapiPath2D;
  g.Image = LocalImageShim;
  g.window = {
    devicePixelRatio: 1,
    setTimeout,
    clearTimeout,
  };
  g.document = {
    createElement(tag: string) {
      if (tag === "canvas") {
        return createCanvas(1, 1);
      }
      throw new Error(`Unsupported document.createElement(${tag}) in Node shim`);
    },
  };
}
