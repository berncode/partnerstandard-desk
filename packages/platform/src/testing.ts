// Test helpers for the other packages: a migrated database, an agent app connected through the real OAuth flow, and a
// fake Twenty.
export { createTestDb } from './db/test-db';
export { connectAgent } from './auth/agent-oauth-testing';
// A Twenty in memory, on 127.0.0.1: the adapter's contract tests, and the end-to-end checks.
export { FAKE_TWENTY_KEY, startFakeTwenty, type FakeTwenty, type FakeTwentyOptions } from './crm/twenty/fake-server';
