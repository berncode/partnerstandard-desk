import { buildAuth, parseEnv, schema } from '@partner-desk/platform';
import { createTestDb } from '@partner-desk/platform/testing';
import { SHEETS_API } from '@partner-desk/storage/google';
import { describe, expect, it, vi } from 'vitest';
import { googleClientFor } from './google-client';

async function setup(withAccount = true) {
  const db = await createTestDb();
  const auth = buildAuth({ db, env: parseEnv({ DATABASE_URL: 'file:unused', BETTER_AUTH_SECRET: 'x'.repeat(32), GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' }) });
  await db.insert(schema.user).values({ id: 'u_1', name: 'Anna Keller', email: 'anna@example.com' });
  if (withAccount) {
    await db.insert(schema.account).values({
      id: 'acc_1', accountId: 'google-sub-1', providerId: 'google', userId: 'u_1',
      accessToken: 'test-access-token', refreshToken: 'test-refresh-token',
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000), scope: 'openid,email,profile,https://www.googleapis.com/auth/drive.file',
    });
  }
  return { db, auth };
}

describe('googleClientFor', () => {
  it('logs a failed Google call with the user id and numbers only', async () => {
    const { db, auth } = await setup();
    const log = vi.fn();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('{}', { status: 503 }));
    const client = googleClientFor({ auth, db, userId: 'u_1', log, fetch });
    await expect(client.post(`${SHEETS_API}/abc/values:append`, {})).rejects.toMatchObject({ kind: 'unavailable' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('google_call_failed', expect.objectContaining({ userId: 'u_1', api: 'sheets', method: 'POST', status: '503', kind: 'unavailable', tries: '1' }));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/abc|test-access-token|googleapis/);
  });

  it('logs the step when the Google key can’t be had', async () => {
    const { db, auth } = await setup();
    vi.spyOn(db, 'select').mockImplementation((): never => { throw new Error('Turso is down'); });
    const log = vi.fn();
    const client = googleClientFor({ auth, db, userId: 'u_1', log, fetch: vi.fn() });
    await expect(client.get(`${SHEETS_API}/abc`)).rejects.toMatchObject({ kind: 'unavailable', status: 0 });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenNthCalledWith(1, 'google_token_unavailable', { userId: 'u_1', step: 'account_row' });
    expect(log).toHaveBeenNthCalledWith(2, 'google_call_failed', expect.objectContaining({ userId: 'u_1', api: 'sheets', status: '0', tries: '0', kind: 'unavailable' }));
  });
});
