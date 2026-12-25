export const GITHUB_APP_CLIENT_ID = "Iv23liz0GTs2sD1B2CUc";
export const GITHUB_APP_ID = 6389195;
export const GITHUB_APP_SLUG = "bakapiano-maimai-b50-video-studio";
export const GITHUB_APP_INSTALL_URL = `https://github.com/apps/${GITHUB_APP_SLUG}/installations/new`;
const TEMPLATE_OWNER = "bakapiano";
const TEMPLATE_REPO = "maimai-b50-video-template";

export interface AppInstallationStatus {
  isAppToken: boolean;
  installed: boolean;
  installationId: number | null;
  repositorySelection: "all" | "selected" | null;
  permissions: {
    actions?: string;
    contents?: string;
  };
  authorizedRepos: string[];
  repoAuthorized: boolean;
}

export interface GitHubUser {
  login: string;
  avatar_url: string;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  default_branch: string;
  pushed_at: string;
  created_at: string;
  description?: string | null;
}

export function buildGitHubOAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: GITHUB_APP_CLIENT_ID,
    redirect_uri: redirectUri,
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export interface GitHubRunInfo {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  name?: string;
  path?: string;
}

export interface GitHubRunJobsSummary {
  total: number;
  completed: number;
  inProgress: number;
  failed: number;
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface GitHubReleaseInfo {
  tag_name: string;
  name: string;
  html_url: string;
  published_at: string;
  assets: GitHubReleaseAsset[];
}

export interface RenderWorkflowCheckResult {
  repoExists: boolean;
  hasRenderWorkflow: boolean;
}

export async function checkRenderWorkflowExists(
  token: string,
  owner: string,
  repoName: string,
): Promise<RenderWorkflowCheckResult> {
  const cleanOwner = owner.trim();
  const cleanRepo = repoName.trim();
  if (!token || !cleanOwner || !cleanRepo) {
    return { repoExists: false, hasRenderWorkflow: false };
  }
  try {
    const wfRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/actions/workflows/render-b50.yml`,
      { headers: ghHeaders(token), cache: "no-store" },
    );
    if (wfRes.ok) {
      return { repoExists: true, hasRenderWorkflow: true };
    }
    if (wfRes.status === 404) {
      const repoRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}`,
        { headers: ghHeaders(token), cache: "no-store" },
      );
      return { repoExists: repoRes.ok, hasRenderWorkflow: false };
    }
    return { repoExists: false, hasRenderWorkflow: false };
  } catch {
    return { repoExists: false, hasRenderWorkflow: false };
  }
}

function ghHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export async function getGitHubUser(token: string): Promise<GitHubUser> {
  const res = await fetch("https://api.github.com/user", { headers: ghHeaders(token) });
  if (!res.ok) throw new Error(`GitHub 鉴权失败 (HTTP ${res.status})`);
  return res.json();
}

export async function listUserRepos(token: string): Promise<GitHubRepoItem[]> {
  const res = await fetch(
    "https://api.github.com/user/repos?sort=created&direction=desc&per_page=100&affiliation=owner,collaborator",
    { headers: ghHeaders(token), cache: "no-store" },
  );
  if (!res.ok) return [];
  const list = (await res.json()) as GitHubRepoItem[];
  return Array.isArray(list) ? list : [];
}

export async function checkAppInstallation(
  token: string,
  owner: string,
  repoName: string,
): Promise<AppInstallationStatus> {
  const isAppToken = token.startsWith("ghu_");
  if (!isAppToken) {
    return {
      isAppToken: false,
      installed: true,
      installationId: null,
      repositorySelection: "all",
      permissions: { actions: "write", contents: "write" },
      authorizedRepos: [],
      repoAuthorized: true,
    };
  }

  const instRes = await fetch("https://api.github.com/user/installations?per_page=100", {
    headers: ghHeaders(token),
    cache: "no-store",
  });
  if (!instRes.ok) {
    return {
      isAppToken: true,
      installed: false,
      installationId: null,
      repositorySelection: null,
      permissions: {},
      authorizedRepos: [],
      repoAuthorized: false,
    };
  }

  const instPayload = (await instRes.json()) as {
    installations?: Array<{
      id: number;
      app_id?: number;
      app_slug?: string;
      repository_selection?: "all" | "selected";
      account?: { login?: string };
      permissions?: { actions?: string; contents?: string };
    }>;
  };
  const allMatches = (instPayload.installations ?? []).filter(
    (item) => item.app_slug === GITHUB_APP_SLUG || item.app_id === GITHUB_APP_ID,
  );
  const inst =
    allMatches.find((item) => item.account?.login?.toLowerCase() === owner.toLowerCase()) ??
    allMatches[0];

  if (!inst) {
    return {
      isAppToken: true,
      installed: false,
      installationId: null,
      repositorySelection: null,
      permissions: {},
      authorizedRepos: [],
      repoAuthorized: false,
    };
  }

  const repositorySelection = inst.repository_selection ?? null;
  let authorizedRepos: string[] = [];
  if (repositorySelection === "selected") {
    const repoRes = await fetch(
      `https://api.github.com/user/installations/${inst.id}/repositories?per_page=100`,
      { headers: ghHeaders(token), cache: "no-store" },
    );
    if (repoRes.ok) {
      const repoPayload = (await repoRes.json()) as {
        repositories?: Array<{ name?: string; full_name?: string }>;
      };
      authorizedRepos = (repoPayload.repositories ?? [])
        .map((r) => r.name || "")
        .filter((name) => name.length > 0);
    }
  }

  const targetLower = repoName.trim().toLowerCase();
  const repoAuthorized =
    repositorySelection === "all"
      ? true
      : targetLower.length > 0 && authorizedRepos.some((name) => name.toLowerCase() === targetLower);

  return {
    isAppToken: true,
    installed: true,
    installationId: inst.id,
    repositorySelection,
    permissions: {
      actions: inst.permissions?.actions,
      contents: inst.permissions?.contents,
    },
    authorizedRepos,
    repoAuthorized,
  };
}

export async function ensureRepoFromTemplate(
  token: string,
  owner: string,
  repoName: string,
  isPrivate: boolean,
): Promise<{ created: boolean; htmlUrl: string }> {
  const check = await fetch(`https://api.github.com/repos/${owner}/${repoName}`, {
    headers: ghHeaders(token),
  });
  if (check.ok) {
    const existing = (await check.json()) as { html_url: string };
    return { created: false, htmlUrl: existing.html_url };
  }

  if (token.startsWith("ghu_")) {
    throw new Error(
      `未找到或未授权仓库 ${owner}/${repoName}。GitHub App 登录 Token 无法直接通过接口从模板新建仓库，请先点击「从模板新建仓库」创建，再点击「安装 / 授权 GitHub App」勾选该仓库。`,
    );
  }

  const res = await fetch(
    `https://api.github.com/repos/${TEMPLATE_OWNER}/${TEMPLATE_REPO}/generate`,
    {
      method: "POST",
      headers: { ...ghHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        owner,
        name: repoName,
        private: isPrivate,
        description: "My maimai DX B50 video renderer",
      }),
    },
  );
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        `当前 Token 无权从模板新建仓库 (HTTP 403)。请先点击「从模板新建仓库」手动创建 ${owner}/${repoName}，再点击「安装 / 授权 GitHub App」勾选该仓库。`,
      );
    }
    const text = await res.text();
    throw new Error(`从模板创建仓库失败 (HTTP ${res.status}): ${text.slice(0, 180)}`);
  }
  const created = (await res.json()) as { html_url: string };
  // Give GitHub a moment to finish hydrating template files
  await new Promise((r) => setTimeout(r, 2500));
  return { created: true, htmlUrl: created.html_url };
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * Writes `data/b50.json` directly into the user's repo (automatically triggers push render).
 */
export async function commitB50Json(
  token: string,
  owner: string,
  repoName: string,
  jsonText: string,
  message: string,
): Promise<void> {
  const pathUrl = `https://api.github.com/repos/${owner}/${repoName}/contents/data/b50.json`;
  let sha: string | undefined;
  const getRes = await fetch(pathUrl, { headers: ghHeaders(token) });
  if (getRes.ok) {
    const existing = (await getRes.json()) as { sha?: string };
    sha = existing.sha;
  }

  const putRes = await fetch(pathUrl, {
    method: "PUT",
    headers: { ...ghHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      content: utf8ToBase64(jsonText),
      ...(sha ? { sha } : {}),
    }),
  });
  if (!putRes.ok) {
    if (putRes.status === 403) {
      throw new Error(
        `写入 data/b50.json 被拒绝 (HTTP 403)：请确认 GitHub App (${GITHUB_APP_SLUG}) 已安装到 ${owner}/${repoName} 且已授权 Contents: Read and write 权限（或改用「通过 24h 快照触发云渲染」）。`,
      );
    }
    const text = await putRes.text();
    throw new Error(`写入 data/b50.json 失败 (HTTP ${putRes.status}): ${text.slice(0, 180)}`);
  }
}

/**
 * Triggers `render-b50.yml` via `workflow_dispatch` (requires only Actions: Write).
 */
export async function triggerWorkflowDispatch(
  token: string,
  owner: string,
  repoName: string,
  inputs: {
    b50_url?: string;
    resolution: "1080p" | "720p";
    fps: "60" | "30";
    clip_duration: string;
    hi_speed: string;
  },
): Promise<void> {
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/actions/workflows/render-b50.yml/dispatches`,
    {
      method: "POST",
      headers: { ...ghHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          b50_url: inputs.b50_url ?? "",
          resolution: inputs.resolution,
          fps: inputs.fps,
          clip_duration: inputs.clip_duration,
          hi_speed: inputs.hi_speed,
          publish_release: "true",
        },
      }),
    },
  );
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        `触发云渲染被拒绝 (HTTP 403)：GitHub App (${GITHUB_APP_SLUG}) 需要安装到 ${owner}/${repoName} 并具备 Actions: Read and write 权限。请点击「安装 / 授权 GitHub App」授权该仓库后再试。`,
      );
    }
    if (res.status === 404) {
      throw new Error(
        `未找到渲染工作流 render-b50.yml (HTTP 404)：请确认仓库 ${owner}/${repoName} 已基于模板创建，且已授权给 GitHub App (${GITHUB_APP_SLUG})。`,
      );
    }
    const text = await res.text();
    throw new Error(`触发 workflow_dispatch 失败 (HTTP ${res.status}): ${text.slice(0, 180)}`);
  }
}

export async function listRecentRuns(
  token: string,
  owner: string,
  repoName: string,
): Promise<GitHubRunInfo[]> {
  const cleanOwner = encodeURIComponent(owner.trim());
  const cleanRepo = encodeURIComponent(repoName.trim());
  const wfRes = await fetch(
    `https://api.github.com/repos/${cleanOwner}/${cleanRepo}/actions/workflows/render-b50.yml/runs?per_page=10`,
    { headers: ghHeaders(token), cache: "no-store" },
  );
  if (wfRes.ok) {
    const data = (await wfRes.json()) as { workflow_runs?: GitHubRunInfo[] };
    return data.workflow_runs ?? [];
  }
  const fallbackRes = await fetch(
    `https://api.github.com/repos/${cleanOwner}/${cleanRepo}/actions/runs?per_page=20`,
    { headers: ghHeaders(token), cache: "no-store" },
  );
  if (!fallbackRes.ok) return [];
  const fallbackData = (await fallbackRes.json()) as { workflow_runs?: GitHubRunInfo[] };
  return (fallbackData.workflow_runs ?? []).filter((r) =>
    r.path ? r.path.endsWith("render-b50.yml") : true,
  );
}

export async function listRunJobs(
  token: string,
  owner: string,
  repoName: string,
  runId: number,
): Promise<GitHubRunJobsSummary | null> {
  const cleanOwner = encodeURIComponent(owner.trim());
  const cleanRepo = encodeURIComponent(repoName.trim());
  const res = await fetch(
    `https://api.github.com/repos/${cleanOwner}/${cleanRepo}/actions/runs/${runId}/jobs?per_page=30`,
    { headers: ghHeaders(token), cache: "no-store" },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    jobs?: Array<{ status?: string; conclusion?: string | null }>;
  };
  const jobs = data.jobs ?? [];
  const total = jobs.length;
  const completed = jobs.filter((j) => j.status === "completed").length;
  const inProgress = jobs.filter(
    (j) =>
      j.status === "in_progress" ||
      j.status === "queued" ||
      j.status === "waiting" ||
      j.status === "pending",
  ).length;
  const failed = jobs.filter(
    (j) =>
      j.status === "completed" &&
      Boolean(j.conclusion) &&
      j.conclusion !== "success" &&
      j.conclusion !== "skipped" &&
      j.conclusion !== "neutral",
  ).length;
  return { total, completed, inProgress, failed };
}

export async function listLatestReleases(
  token: string,
  owner: string,
  repoName: string,
): Promise<GitHubReleaseInfo[]> {
  const cleanOwner = encodeURIComponent(owner.trim());
  const cleanRepo = encodeURIComponent(repoName.trim());
  const res = await fetch(
    `https://api.github.com/repos/${cleanOwner}/${cleanRepo}/releases?per_page=5`,
    { headers: ghHeaders(token), cache: "no-store" },
  );
  if (!res.ok) return [];
  return res.json();
}
