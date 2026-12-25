import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { CloudDb, CloudSessionRow } from "./cloud-db.js";

export const CLOUD_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEFAULT_MSH_USERINFO_URL = "https://maiscorehub.bakapiano.com/api/v1/oauth/userinfo";

export interface CloudUserInfo {
  sub: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export interface CloudAuthDeps {
  db: CloudDb;
  sendJson: (
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    payload: unknown,
    allowWildcard?: boolean,
  ) => void;
  readJsonBody: <T = Record<string, unknown>>(req: IncomingMessage, maxBytes: number) => Promise<T>;
  fetchWithTimeout: (url: string, init?: RequestInit, timeoutMs?: number) => Promise<Response>;
  createHttpError: (status: number, message: string) => Error;
  mshUserInfoUrl?: string;
}

export function hashCloudSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function extractCloudSessionToken(
  req: IncomingMessage,
  url?: URL,
  allowQueryToken = false,
): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === "string") {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m && m[1].trim()) {
      return m[1].trim();
    }
  }
  if (allowQueryToken && url) {
    const q = url.searchParams.get("token")?.trim();
    if (q) return q;
  }
  return null;
}

export function authenticateCloudSession(
  req: IncomingMessage,
  db: CloudDb,
  url?: URL,
  allowQueryToken = false,
): CloudSessionRow | null {
  const token = extractCloudSessionToken(req, url, allowQueryToken);
  if (!token || !token.startsWith("b50_cs_") || token.length > 160) {
    return null;
  }
  return db.getSessionByTokenHash(hashCloudSessionToken(token));
}

export function sessionRowToUser(row: CloudSessionRow): CloudUserInfo {
  return {
    sub: row.user_sub,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  };
}

/**
 * Pure helper to generate Aliyun CDN EdgeScript IP-bound download URL (and optional Type-A aliauth).
 * EdgeScript checks: md5(uri + '-' + exp + '-' + clientIp + '-' + edgeSecret)
 * Type-A aliauth checks: auth_key = {ts}-{rand}-0-{md5(uri + '-' + ts + '-' + rand + '-0-' + aliauthKey)}
 */
export function signEdgeDownloadUrl(input: {
  baseUrl: string;
  objectKey: string;
  clientIp: string;
  edgeSecret: string;
  aliauthKey?: string;
  ttlSeconds?: number;
  aliauthDeltaSeconds?: number;
  nowMs?: number;
  randHex?: string;
}): { url: string; expiresAt: string; exp: number; sig: string } {
  const cleanBase = input.baseUrl.replace(/\/+$/, "");
  const cleanKey = input.objectKey.replace(/^\/+/, "");
  if (!cleanKey.startsWith("exports/b50-video/")) {
    throw new Error(`Refusing to sign download URL outside exports/b50-video/: ${cleanKey}`);
  }
  const pathname = `/${cleanKey}`;
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const ttl = Math.max(60, Math.min(900, input.ttlSeconds ?? 600));
  const exp = nowSec + ttl;
  const sig = crypto
    .createHash("md5")
    .update(`${pathname}-${exp}-${input.clientIp}-${input.edgeSecret}`, "utf8")
    .digest("hex");

  const params = new URLSearchParams();
  params.set("exp", String(exp));
  params.set("sig", sig);

  const aliauthKey = input.aliauthKey?.trim();
  if (aliauthKey) {
    // Aliyun Type-A aliauth with ali_auth_delta=300 accepts requests until ts + delta.
    // Set ts = exp - delta so Type-A expires in sync with EdgeScript `exp`.
    const delta = Math.max(0, input.aliauthDeltaSeconds ?? 300);
    const ts = Math.max(nowSec, exp - delta);
    const rand = input.randHex || crypto.randomBytes(8).toString("hex");
    const uid = "0";
    const authHash = crypto
      .createHash("md5")
      .update(`${pathname}-${ts}-${rand}-${uid}-${aliauthKey}`, "utf8")
      .digest("hex");
    params.set("auth_key", `${ts}-${rand}-${uid}-${authHash}`);
  }

  return {
    url: `${cleanBase}${pathname}?${params.toString()}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    exp,
    sig,
  };
}

export async function handleCloudAuthRequest(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string,
  deps: CloudAuthDeps,
): Promise<boolean> {
  if (method === "POST" && pathname === "/api/cloud-auth/session") {
    const body = await deps.readJsonBody<{ accessToken?: unknown; access_token?: unknown }>(
      req,
      16 * 1024,
    );
    const rawToken =
      typeof body.accessToken === "string"
        ? body.accessToken.trim()
        : typeof body.access_token === "string"
          ? body.access_token.trim()
          : "";
    if (!rawToken || !rawToken.startsWith("msh_oa_") || rawToken.length > 512) {
      throw deps.createHttpError(400, "缺少有效的 maimai score hub OAuth accessToken");
    }

    const userInfoUrl =
      deps.mshUserInfoUrl ||
      process.env.MSH_OAUTH_USERINFO_URL?.trim() ||
      DEFAULT_MSH_USERINFO_URL;

    let upstream: Response;
    try {
      upstream = await deps.fetchWithTimeout(
        userInfoUrl,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${rawToken}`,
            Accept: "application/json",
            "User-Agent": "maimai-b50-studio-bff/1.0",
          },
        },
        10_000,
      );
    } catch {
      throw deps.createHttpError(502, "无法连接到 maimai score hub 验证登录状态");
    }

    if (upstream.status === 401 || upstream.status === 403) {
      throw deps.createHttpError(401, "maimai score hub 登录凭证无效或已过期，请重新登录");
    }
    if (!upstream.ok) {
      throw deps.createHttpError(502, `maimai score hub 校验异常 (HTTP ${upstream.status})`);
    }

    let info: Record<string, unknown>;
    try {
      info = (await upstream.json()) as Record<string, unknown>;
    } catch {
      throw deps.createHttpError(502, "maimai score hub 返回格式异常");
    }

    const sub = typeof info.sub === "string" ? info.sub.trim() : "";
    if (!sub) {
      throw deps.createHttpError(502, "maimai score hub 未返回有效用户标识");
    }
    const username =
      typeof info.username === "string" && info.username.trim() ? info.username.trim() : null;
    const displayName =
      (typeof info.displayName === "string" && info.displayName.trim()) ||
      username ||
      `Player-${sub.slice(-6)}`;
    const avatarUrl =
      typeof info.avatarUrl === "string" && info.avatarUrl.trim() ? info.avatarUrl.trim() : null;

    const sessionToken = `b50_cs_${crypto.randomBytes(24).toString("base64url")}`;
    const now = Date.now();
    const expiresAtMs = now + CLOUD_SESSION_TTL_MS;

    const row = deps.db.createSession({
      tokenHash: hashCloudSessionToken(sessionToken),
      userSub: sub,
      username,
      displayName,
      avatarUrl,
      expiresAt: expiresAtMs,
      now,
    });

    deps.sendJson(req, res, 200, {
      token: sessionToken,
      expiresAt: new Date(row.expires_at).toISOString(),
      user: sessionRowToUser(row),
    });
    return true;
  }

  if ((method === "GET" || method === "HEAD") && pathname === "/api/cloud-auth/me") {
    const session = authenticateCloudSession(req, deps.db);
    if (!session) {
      throw deps.createHttpError(401, "未登录云端渲染会话或会话已过期");
    }
    const quota = deps.db.getUserQuota(session.user_sub);
    deps.sendJson(req, res, 200, {
      user: sessionRowToUser(session),
      expiresAt: new Date(session.expires_at).toISOString(),
      quota,
    });
    return true;
  }

  if (method === "POST" && pathname === "/api/cloud-auth/logout") {
    const token = extractCloudSessionToken(req);
    if (token) {
      deps.db.deleteSession(hashCloudSessionToken(token));
    }
    deps.sendJson(req, res, 200, { ok: true });
    return true;
  }

  return false;
}
