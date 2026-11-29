'use server';

// Settings, "CRM" (design-crm-connection, "Connecting"): the admin connects, sets up and matches the company's CRM.
// Each action acts for the signed-in person, on their own company only: the company id comes from the session, never
// from the input. The key goes in once, on connect, and is never sent back.
import { crmCandidates, crmConnect, crmMatch, crmSetUp, crmSync, type CrmCandidates } from '@partner-desk/commands';
import type { CrmSetup } from '@partner-desk/core';
import type { RemoteOutcome } from '@/editor/remote';
import { asOwner, done } from '../actions/context';

/** The input as an object, so the command's own schema judges it; the company is set here, over anything the input says. */
const fields = (input: unknown): Record<string, unknown> => (typeof input === 'object' && input !== null && !Array.isArray(input) ? { ...input } : {});

/** Connects the CRM (`{ kind, baseUrl, key }`): the key is checked before it is kept. Answers what the CRM has, for the preview. */
export async function crmConnectAction(input: unknown): Promise<RemoteOutcome<{ setup: CrmSetup }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmConnect(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/** Adds the field Partner, and the stage Lost when asked (`{ lostStage }`). */
export async function crmSetUpAction(input: unknown): Promise<RemoteOutcome<{ setup: CrmSetup }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmSetUp(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/** The stage and partner match to show (`{ after? }`): at most 40 partner accounts a call. */
export async function crmCandidatesAction(input?: unknown): Promise<RemoteOutcome<CrmCandidates>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmCandidates(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/** Saves the match (`{ stages, partners }`). The file it made is not sent to the browser. */
export async function crmMatchAction(input: unknown): Promise<RemoteOutcome> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const out = await crmMatch(deps, actor, { ...fields(input), companyId: await companyId() });
    return done(out.ok ? { ok: true as const, value: {} } : out);
  });
}

/** Reads the CRM once, now. */
export async function crmSyncAction(): Promise<RemoteOutcome<{ changed: number; more: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmSync(deps, actor, { companyId: await companyId() })));
}
