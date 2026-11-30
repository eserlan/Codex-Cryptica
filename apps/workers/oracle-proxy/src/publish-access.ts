import { readSuspensionMarker } from "./suspension";
import {
  type PublishEnv,
  getBucketError,
  getCorsHeaders,
  getWriteToken,
  jsonResponse,
  publishError,
} from "./publish-http";

interface AuthorizationMessages {
  notFound: string;
  unauthorized: string;
}

export async function verifyPublishWriteToken(
  env: PublishEnv,
  publishId: string,
  clientToken: string | null,
  cors: Record<string, string>,
  messages: AuthorizationMessages,
): Promise<Response | null> {
  const bundle = await env.BUCKET?.head(`published/${publishId}/bundle.json`);
  if (!bundle) return publishError(messages.notFound, cors, 404);
  const serverToken = bundle.customMetadata?.writeToken;
  if (!serverToken || serverToken !== clientToken)
    return publishError(messages.unauthorized, cors, 401);
  return null;
}

export async function authorizePublishedMutation(
  clientToken: string | null,
  env: PublishEnv,
  publishId: string,
  cors: Record<string, string>,
  messages: AuthorizationMessages,
): Promise<Response | null> {
  if (!clientToken)
    return publishError("Unauthorized: Missing token", cors, 401);
  return verifyPublishWriteToken(env, publishId, clientToken, cors, messages);
}

export async function withPublishedMutation(
  request: Request,
  env: PublishEnv,
  publishId: string,
  messages: AuthorizationMessages & { failure: string },
  operation: (cors: Record<string, string>) => Promise<Response | void>,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  const bucketError = getBucketError(env, cors);
  if (bucketError) return bucketError;
  try {
    const authError = await authorizePublishedMutation(
      getWriteToken(request),
      env,
      publishId,
      cors,
      messages,
    );
    if (authError) return authError;
    const response = await operation(cors);
    return response ?? jsonResponse({ success: true }, cors);
  } catch (err: any) {
    return publishError(err.message || messages.failure, cors, 500);
  }
}

export async function getPublishedReadError(
  env: PublishEnv,
  publishId: string,
  cors: Record<string, string>,
): Promise<Response | null> {
  const bucketError = getBucketError(env, cors);
  if (bucketError) return bucketError;
  const suspension = await readSuspensionMarker(env, publishId);
  if (suspension && suspension.mode === "disable")
    return publishError("This world is temporarily unavailable.", cors, 451);
  return null;
}
