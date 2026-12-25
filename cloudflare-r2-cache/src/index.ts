export interface Env {
  BUCKET: R2Bucket;
  ORIGIN_ACCESS_KEY?: string;
}

const CHART_RE = /^\/maimai\/chart\/(\d{1,6})\.txt$/;
const MUSIC_RE = /^\/maimai\/music\/(\d{1,5})\.mp3$/;
const JACKET_RE = /^\/maimai\/jacket\/(\d{1,5})\.png$/;

const MAX_CHART_BYTES = 512 * 1024; // 512 KB
const MAX_MUSIC_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_JACKET_BYTES = 3 * 1024 * 1024; // 3 MB

const CACHE_CONTROL = "public, max-age=2592000, s-maxage=2592000, immutable";

const ALLOWED_WEB_HOSTS = new Set([
  "b50.bakapiano.com",
  "bakapiano.github.io",
  "127.0.0.1",
  "localhost",
]);

function corsHeaders(extra: Record<string, string> = {}): Headers {
  const headers = new Headers(extra);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Range, If-None-Match, If-Modified-Since");
  headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, X-Cache-Source");
  return headers;
}

function isAllowedWebHeader(rawUrl: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_WEB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isRequestAuthorized(request: Request, env: Env): boolean {
  // 1. Aliyun CDN back-to-origin shared secret header
  const originKey = request.headers.get("X-B50-Origin-Key");
  if (env.ORIGIN_ACCESS_KEY && originKey && originKey === env.ORIGIN_ACCESS_KEY) {
    return true;
  }

  // 2. Browser Origin / Referer anti-hotlink check
  const origin = request.headers.get("Origin");
  const referer = request.headers.get("Referer");
  if (origin || referer) {
    if (origin && !isAllowedWebHeader(origin)) return false;
    if (referer && !isAllowedWebHeader(referer)) return false;
    return true;
  }

  // 3. CLI / Desktop / GitHub Actions direct fetch
  const ua = request.headers.get("User-Agent") || "";
  if (ua.startsWith("maimai-b50-video-studio/")) {
    return true;
  }

  return false;
}

type AssetSpec = {
  key: string;
  contentType: string;
  maxBytes: number;
  minBytes: number;
  origins: string[];
  validateContentType: (ct: string) => boolean;
};

function resolveAssetSpec(pathname: string): AssetSpec | null {
  let m = CHART_RE.exec(pathname);
  if (m) {
    const id = m[1];
    return {
      key: `maimai/chart/${id}.txt`,
      contentType: "text/plain; charset=utf-8",
      minBytes: 1,
      maxBytes: MAX_CHART_BYTES,
      origins: [`https://assets2.lxns.net/maimai/chart/${id}.txt`],
      validateContentType: (ct) => !ct.toLowerCase().includes("text/html"),
    };
  }
  m = MUSIC_RE.exec(pathname);
  if (m) {
    const id = m[1];
    return {
      key: `maimai/music/${id}.mp3`,
      contentType: "audio/mpeg",
      minBytes: 1000,
      maxBytes: MAX_MUSIC_BYTES,
      origins: [`https://assets2.lxns.net/maimai/music/${id}.mp3`],
      validateContentType: (ct) => {
        const low = ct.toLowerCase();
        return low.startsWith("audio/") || low.includes("octet-stream");
      },
    };
  }
  m = JACKET_RE.exec(pathname);
  if (m) {
    const id = m[1];
    const baseId = String(Number(id) % 10000);
    const padded = id.padStart(5, "0");
    return {
      key: `maimai/jacket/${id}.png`,
      contentType: "image/png",
      minBytes: 256,
      maxBytes: MAX_JACKET_BYTES,
      origins: [
        `https://assets2.lxns.net/maimai/jacket/${baseId}.png`,
        `https://assets.lxns.net/maimai/jacket/${baseId}.png`,
        `https://www.diving-fish.com/covers/${padded}.png`,
      ],
      validateContentType: (ct) => ct.toLowerCase().startsWith("image/"),
    };
  }
  return null;
}

function buildResponse(
  body: BodyInit | null,
  contentType: string,
  cacheSource: "edge" | "r2" | "origin",
  method: string,
  contentLength?: number,
): Response {
  const headers = corsHeaders({
    "Content-Type": contentType,
    "Cache-Control": CACHE_CONTROL,
    "Accept-Ranges": "bytes",
    "X-Cache-Source": cacheSource,
  });
  if (typeof contentLength === "number" && Number.isFinite(contentLength)) {
    headers.set("Content-Length", String(contentLength));
  }
  return new Response(method === "HEAD" ? null : body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const method = request.method.toUpperCase();
    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders({ "Access-Control-Max-Age": "86400" }),
      });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && (method === "GET" || method === "HEAD")) {
      return new Response(
        method === "HEAD" ? null : JSON.stringify({ ok: true, r2: Boolean(env.BUCKET) }),
        {
          status: 200,
          headers: corsHeaders({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          }),
        },
      );
    }

    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: corsHeaders() });
    }

    const spec = resolveAssetSpec(url.pathname);
    if (!spec) {
      return new Response("Not Found", { status: 404, headers: corsHeaders() });
    }

    if (!isRequestAuthorized(request, env)) {
      return new Response("Forbidden", { status: 403, headers: corsHeaders() });
    }

    // Tier 1: Cloudflare Edge Cache (protects R2 Class B reads)
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    const edgeHit = await cache.match(cacheKey);
    if (edgeHit) {
      const headers = new Headers(edgeHit.headers);
      headers.set("X-Cache-Source", "edge");
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("Accept-Ranges", "bytes");
      return new Response(method === "HEAD" ? null : edgeHit.body, {
        status: edgeHit.status,
        headers,
      });
    }

    // Tier 2: Cloudflare R2 Bucket
    const r2Obj = await env.BUCKET.get(spec.key);
    if (r2Obj) {
      const ct = r2Obj.httpMetadata?.contentType || spec.contentType;
      const [bodyForClient, bodyForEdge] = r2Obj.body.tee();
      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(bodyForEdge, {
            status: 200,
            headers: corsHeaders({
              "Content-Type": ct,
              "Cache-Control": CACHE_CONTROL,
              "Accept-Ranges": "bytes",
            }),
          }),
        ),
      );
      return buildResponse(bodyForClient, ct, "r2", method, r2Obj.size);
    }

    // Tier 3: Cold miss -> Origin lazy-fetch with strict size & MIME guard before R2 write
    for (const originUrl of spec.origins) {
      try {
        const upstream = await fetch(originUrl, {
          headers: { "User-Agent": "maimai-b50-assets-worker/1.0" },
        });
        if (!upstream.ok) continue;

        const rawCt = upstream.headers.get("content-type") || spec.contentType;
        if (!spec.validateContentType(rawCt)) continue;

        const declaredLen = Number(upstream.headers.get("content-length") || 0);
        if (declaredLen > spec.maxBytes) continue;

        const buf = await upstream.arrayBuffer();
        if (buf.byteLength < spec.minBytes || buf.byteLength > spec.maxBytes) continue;

        const contentType =
          rawCt.includes("charset") || !spec.contentType.includes("charset")
            ? rawCt
            : spec.contentType;

        ctx.waitUntil(
          env.BUCKET.put(spec.key, buf.slice(0), {
            httpMetadata: { contentType, cacheControl: CACHE_CONTROL },
          }),
        );
        ctx.waitUntil(
          cache.put(
            cacheKey,
            new Response(buf.slice(0), {
              status: 200,
              headers: corsHeaders({
                "Content-Type": contentType,
                "Cache-Control": CACHE_CONTROL,
                "Accept-Ranges": "bytes",
              }),
            }),
          ),
        );
        return buildResponse(buf, contentType, "origin", method, buf.byteLength);
      } catch {
        // Try next fallback origin
      }
    }

    return new Response("Asset Not Found", { status: 404, headers: corsHeaders() });
  },
};
