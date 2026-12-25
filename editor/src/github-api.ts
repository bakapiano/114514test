export const GITHUB_APP_CLIENT_ID = "Iv23liz0GTs2sD1B2CUc";
const TEMPLATE_OWNER = "bakapiano";
const TEMPLATE_REPO = "maimai-b50-video-template";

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
    "https://api.github.com/user/repos?sort=pushed&per_page=100&affiliation=owner,collaborator",
    { headers: ghHeaders(token) },
  );
  if (!res.ok) return [];
  const list = (await res.json()) as GitHubRepoItem[];
  return Array.isArray(list) ? list : [];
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
          publish_release: true,
        },
      }),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`触发 workflow_dispatch 失败 (HTTP ${res.status}): ${text.slice(0, 180)}`);
  }
}

export async function listRecentRuns(
  token: string,
  owner: string,
  repoName: string,
): Promise<GitHubRunInfo[]> {
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/actions/runs?per_page=5`,
    { headers: ghHeaders(token) },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { workflow_runs?: GitHubRunInfo[] };
  return data.workflow_runs ?? [];
}

export async function listLatestReleases(
  token: string,
  owner: string,
  repoName: string,
): Promise<GitHubReleaseInfo[]> {
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/releases?per_page=5`,
    { headers: ghHeaders(token) },
  );
  if (!res.ok) return [];
  return res.json();
}
