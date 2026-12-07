import { createClerkClient } from "@clerk/backend";
import type { Context as ApiContext } from "@reelory/api/context";
import { resolveUserLocale } from "@reelory/api/preferences";
import { createTmdbClient } from "@reelory/api/tmdb/client";
import type { TmdbClientOptions } from "@reelory/api/tmdb/client";
import { createDb } from "@reelory/db";

export const createContext = async (
  request: Request,
  env: Env,
  waitUntil: TmdbClientOptions["waitUntil"],
): Promise<ApiContext> => {
  const clerk = createClerkClient({
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });
  const requestState = await clerk.authenticateRequest(request, {
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });
  const { userId } = requestState.toAuth() ?? {};
  const db = createDb(env.DB);
  let tmdb: Promise<ReturnType<typeof createTmdbClient>> | undefined;
  const loadTmdb = async () => {
    const locale = await resolveUserLocale({
      acceptLanguage: request.headers.get("accept-language"),
      db,
      userId,
    });
    return createTmdbClient({ apiKey: env.TMDB_API_KEY, cache: env.TMDB_CACHE, locale, waitUntil });
  };

  return {
    auth: userId ? { userId } : null,
    db,
    // Only TMDB consumers need a locale. Reuse the lookup within this request,
    // not across requests, so a preference change takes effect immediately.
    getTmdb: () => (tmdb ??= loadTmdb()),
  };
};
