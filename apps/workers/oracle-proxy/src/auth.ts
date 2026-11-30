import { getCorsHeaders, getWriteToken } from "./publish";
import { authorizePublishedMutation } from "./publish-access";

export interface DirectoryEnv {
  BUCKET?: any; // R2Bucket
  ALLOWED_ORIGINS?: string;
  ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS?: string;
}

export async function authorizeListingMutation(
  request: Request,
  env: DirectoryEnv,
  publishId: string,
) {
  return authorizePublishedMutation(
    getWriteToken(request),
    env,
    publishId,
    getCorsHeaders(request.headers, env),
    {
      notFound: "Snapshot not found",
      unauthorized: "Unauthorized listing mutation",
    },
  );
}
