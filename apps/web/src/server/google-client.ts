import { googleTokenProvider, type Auth, type Db } from '@partner-desk/platform';
import { GoogleClient } from '@partner-desk/storage/google';
import type { Log } from './log';

/**
 * A Google client for one user that writes one log line for every call that fails for good and for every Google key
 * that can't be had. Ids and numbers only: the user id, the API's name, the status, the kind, the tries and the time.
 */
export function googleClientFor({ auth, db, userId, log, fetch }: {
  auth: Auth; db: Db; userId: string; log: Log; fetch?: typeof globalThis.fetch;
}): GoogleClient {
  return new GoogleClient({
    getAccessToken: googleTokenProvider({ auth, db, userId, onUnavailable: (step) => log('google_token_unavailable', { userId, step }) }),
    onFailure: (failure) => log('google_call_failed', { userId, ...failure }),
    ...(fetch ? { fetch } : {}),
  });
}
