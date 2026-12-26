export const GH_TOKEN_STORAGE = "msh_b50_gh_token";
export const GH_OAUTH_STATE_KEY = "msh_b50_gh_oauth_state";
export const GH_OAUTH_OPEN_EXPORT_KEY = "msh_b50_open_export_after_oauth";

export interface CustomSkinZipHandle {
  name: string;
  blob: Blob;
  skinId: string;
  skinName: string;
}

export type ExportPageView = "select" | "local" | "cloud" | "github" | "json";
