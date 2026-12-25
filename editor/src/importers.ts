import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  type B50Data,
  type B50Entry,
} from "@shared-types";

interface LxnsSongMeta {
  id: number;
  title: string;
  artist?: string;
  bpm?: number;
  version?: number;
  difficulties?: {
    standard?: Array<{ level?: string; level_value?: number; note_designer?: string; notes?: { total?: number } }>;
    dx?: Array<{ level?: string; level_value?: number; note_designer?: string; notes?: { total?: number } }>;
  };
}

let cachedLxnsSongs: { byId: Map<number, LxnsSongMeta>; byTitle: Map<string, LxnsSongMeta> } | null = null;

async function getLxnsCatalog() {
  if (cachedLxnsSongs) return cachedLxnsSongs;
  const res = await fetch("https://maimai.lxns.net/api/v0/maimai/song/list");
  if (!res.ok) throw new Error(`拉取落雪曲库失败: HTTP ${res.status}`);
  const data = (await res.json()) as { songs: LxnsSongMeta[] };
  const byId = new Map<number, LxnsSongMeta>();
  const byTitle = new Map<string, LxnsSongMeta>();
  for (const s of data.songs) {
    byId.set(s.id, s);
    byTitle.set(s.title, s);
  }
  cachedLxnsSongs = { byId, byTitle };
  return cachedLxnsSongs;
}

export function normalizeB50Json(raw: unknown): B50Data {
  const parsed = raw as Partial<B50Data> & { skin?: unknown };
  if (!parsed || !parsed.user || !Array.isArray(parsed.b15) || !Array.isArray(parsed.b35)) {
    throw new Error("JSON 格式无效：缺少 user / b15 / b35 字段");
  }
  const b15Sum = parsed.b15.reduce((s, x) => s + (Number(x.rating) || 0), 0);
  const b35Sum = parsed.b35.reduce((s, x) => s + (Number(x.rating) || 0), 0);
  const result: B50Data = {
    schemaVersion: 2,
    generatedAt: parsed.generatedAt || new Date().toISOString(),
    user: {
      ...parsed.user,
      b15Sum: parsed.user.b15Sum ?? b15Sum,
      b35Sum: parsed.user.b35Sum ?? b35Sum,
      rating: parsed.user.rating ?? b15Sum + b35Sum,
    },
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    theme: { ...DEFAULT_THEME, ...(parsed.theme ?? {}) },
    opSlides: parsed.opSlides ?? [],
    edSlides: parsed.edSlides ?? [],
    b15: parsed.b15,
    b35: parsed.b35,
  };
  if (parsed.skin && typeof parsed.skin === "object") {
    (result as B50Data & { skin?: unknown }).skin = parsed.skin;
  }
  return result;
}

export async function importFromUrl(url: string): Promise<B50Data> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`拉取远程 B50 失败: HTTP ${res.status}`);
  return normalizeB50Json(await res.json());
}

/**
 * Import B50 from Diving-Fish (水鱼查分器).
 * Optional `proxyBase` allows routing through a CORS proxy when browser CORS blocks direct access.
 */
export async function importFromDivingFish(
  query: { username?: string; qq?: string },
  proxyUrl?: string,
): Promise<B50Data> {
  const endpoint =
    proxyUrl?.trim() || "https://www.diving-fish.com/api/maimaidxprober/query/player";
  const body: Record<string, unknown> = { b50: true };
  if (query.qq?.trim()) body.qq = query.qq.trim();
  else if (query.username?.trim()) body.username = query.username.trim();
  else throw new Error("请输入水鱼用户名或 QQ 号");

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "浏览器直连水鱼 API 被跨域（CORS）拦截。请填入你的轻量代理地址，或等后端代理上线后直接使用。",
    );
  }
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`水鱼查分器返回 HTTP ${res.status}${msg ? `: ${msg.slice(0, 120)}` : ""}`);
  }

  const payload = (await res.json()) as {
    nickname?: string;
    username?: string;
    rating?: number;
    charts?: {
      dx?: Array<Record<string, unknown>>;
      sd?: Array<Record<string, unknown>>;
    };
  };
  const catalog = await getLxnsCatalog().catch(() => null);

  const mapList = (rows: Array<Record<string, unknown>>, section: "b15" | "b35"): B50Entry[] =>
    rows.map((r, idx) => {
      const dfId = Number(r.song_id) || 0;
      const type = String(r.type || "").toLowerCase() === "dx" ? "dx" : "standard";
      const title = String(r.title || "");
      const lxSong = catalog?.byTitle.get(title) ?? catalog?.byId.get(dfId % 10000);
      const lxMusicId = lxSong ? lxSong.id : dfId % 10000;
      const lxChartId = type === "dx" ? 10000 + lxMusicId : lxMusicId;
      const chartIndex = Number(r.level_index) || 3;
      const diffMeta =
        type === "dx"
          ? lxSong?.difficulties?.dx?.[chartIndex]
          : lxSong?.difficulties?.standard?.[chartIndex];
      const achFloat = Number(r.achievements) || 0;
      const dxMax = diffMeta?.notes?.total ? diffMeta.notes.total * 3 : null;
      return {
        section,
        rank: idx + 1,
        musicId: String(dfId || lxChartId),
        lxnsChartId: lxChartId,
        lxnsMusicId: lxMusicId,
        chartIndex,
        type,
        title,
        artist: lxSong?.artist || "",
        bpm: lxSong?.bpm || 120,
        version: "",
        level: String(r.level || diffMeta?.level || ""),
        detailLevel: Number(r.ds ?? diffMeta?.level_value ?? 0),
        charter: diffMeta?.note_designer || "",
        score: `${achFloat.toFixed(4)}%`,
        achievement: Math.round(achFloat * 10000),
        dxScore: r.dxScore != null ? Number(r.dxScore) : null,
        dxScoreMax: dxMax,
        fc: (r.fc as string) || null,
        fs: (r.fs as string) || null,
        rating: Number(r.ra) || 0,
      };
    });

  const b15 = mapList(payload.charts?.dx ?? [], "b15");
  const b35 = mapList(payload.charts?.sd ?? [], "b35");
  const b15Sum = b15.reduce((s, x) => s + x.rating, 0);
  const b35Sum = b35.reduce((s, x) => s + x.rating, 0);

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    user: {
      username: payload.username || query.username || "",
      displayName: payload.nickname || payload.username || query.username || "Player",
      rating: payload.rating || b15Sum + b35Sum,
      b15Sum,
      b35Sum,
      title: "Imported from Diving-Fish",
    },
    settings: { ...DEFAULT_SETTINGS },
    theme: { ...DEFAULT_THEME, preset: "maigen-prism" },
    skin: { id: "maigen-prism" },
    opSlides: [],
    edSlides: [],
    b15,
    b35,
  };
}

/**
 * Import B50 from Lxns (落雪查分器).
 * Supports Personal API Token (`X-User-Token`) or Developer Token (`Authorization`), or custom proxy.
 */
export async function importFromLxns(opts: {
  friendCode?: string;
  userToken?: string;
  proxyUrl?: string;
  defaultEndpoint?: string;
}): Promise<B50Data> {
  const headers: Record<string, string> = {};
  let url = "";

  if (opts.proxyUrl?.trim()) {
    url = opts.proxyUrl
      .trim()
      .replace("{friendCode}", encodeURIComponent(opts.friendCode?.trim() || ""));
    if (opts.userToken?.trim()) {
      headers["X-User-Token"] = opts.userToken.trim();
    }
  } else if (opts.userToken?.trim()) {
    const base = opts.defaultEndpoint?.trim() || "https://maimai.lxns.net/api/v0/user/maimai/player/bests";
    url = opts.friendCode?.trim()
      ? `${base}${base.includes("?") ? "&" : "?"}friendCode=${encodeURIComponent(opts.friendCode.trim())}`
      : base;
    headers["X-User-Token"] = opts.userToken.trim();
  } else {
    throw new Error("请填写落雪个人 API 密钥（X-User-Token）或配置自定义落雪代理地址");
  }

  let res: Response;
  try {
    res = await fetch(url, { headers });
  } catch {
    throw new Error("请求落雪 API 失败（可能受网络或代理连接限制）。");
  }
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`落雪查分器返回 HTTP ${res.status}${msg ? `: ${msg.slice(0, 120)}` : ""}`);
  }

  const json = (await res.json()) as {
    data?: {
      dx?: Array<Record<string, unknown>>;
      standard?: Array<Record<string, unknown>>;
    };
  };
  const catalog = await getLxnsCatalog().catch(() => null);

  const mapScores = (rows: Array<Record<string, unknown>>, section: "b15" | "b35"): B50Entry[] =>
    rows.map((r, idx) => {
      const songId = Number(r.id) || 0;
      const type = String(r.type || "dx") === "dx" ? "dx" : "standard";
      const chartId = type === "dx" ? 10000 + songId : songId;
      const chartIndex = Number(r.level_index) || 3;
      const song = catalog?.byId.get(songId);
      const diffMeta =
        type === "dx"
          ? song?.difficulties?.dx?.[chartIndex]
          : song?.difficulties?.standard?.[chartIndex];
      const achFloat = Number(r.achievements) || 0;
      const dxMax = diffMeta?.notes?.total ? diffMeta.notes.total * 3 : null;
      return {
        section,
        rank: idx + 1,
        musicId: String(chartId),
        lxnsChartId: chartId,
        lxnsMusicId: songId,
        chartIndex,
        type,
        title: String(r.song_name || song?.title || `#${songId}`),
        artist: song?.artist || "",
        bpm: song?.bpm || 120,
        version: "",
        level: String(r.level || diffMeta?.level || ""),
        detailLevel: Number(diffMeta?.level_value ?? 0),
        charter: diffMeta?.note_designer || "",
        score: `${achFloat.toFixed(4)}%`,
        achievement: Math.round(achFloat * 10000),
        dxScore: r.dx_score != null ? Number(r.dx_score) : null,
        dxScoreMax: dxMax,
        fc: (r.fc as string) || null,
        fs: (r.fs as string) || null,
        rating: Math.floor(Number(r.dx_rating) || 0),
      };
    });

  const b15 = mapScores(json.data?.dx ?? [], "b15");
  const b35 = mapScores(json.data?.standard ?? [], "b35");
  const b15Sum = b15.reduce((s, x) => s + x.rating, 0);
  const b35Sum = b35.reduce((s, x) => s + x.rating, 0);

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    user: {
      friendCode: opts.friendCode?.trim() || "",
      displayName: opts.friendCode?.trim() || "Lxns Player",
      rating: b15Sum + b35Sum,
      b15Sum,
      b35Sum,
      title: "Imported from Lxns",
    },
    settings: { ...DEFAULT_SETTINGS },
    theme: { ...DEFAULT_THEME, preset: "maigen-prism" },
    skin: { id: "maigen-prism" },
    opSlides: [],
    edSlides: [],
    b15,
    b35,
  };
}
