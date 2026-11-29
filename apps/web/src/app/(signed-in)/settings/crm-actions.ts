'use server';

// Settings, "CRM" (design-crm-connection, "Connecting"): the admin connects, sets up and matches the company's CRM.
// Each action acts for the signed-in person, on their own company only: the company id comes from the session, never
// from the input. The key goes in once, on connect, and is never sent back.
import {
  crmCandidates, crmConnect, crmDisconnect, crmMatch, crmSearchCompanies, crmSetUp, crmStatus, crmSync, type CrmCandidates, type CrmFirstRead,
} from '@partner-desk/commands';
import type { CrmCompany, CrmSetup } from '@partner-desk/core';
import type { RemoteOutcome } from '@/editor/remote';
import { asOwner, done } from '../actions/context';

/** The input as an object, so the command's own schema judges it; the company is set here, over anything the input says. */
const fields = (input: unknown): Record<string, unknown> => (typeof input === 'object' && input !== null && !Array.isArray(input) ? { ...input } : {});

/**
 * Connects the CRM (Twenty: `{ kind, baseUrl, key }`; HubSpot: `{ kind, key }`): the key is checked before it is kept.
 * Answers what the CRM has, for the preview, and whether the connection is matched (a new key at the same address keeps
 * its match). For HubSpot also its `home`, where the account opens: its address, which nobody typed, read back from our
 * records (`crmStatus`) for the summary; left out when that read fails, and the next visit shows it.
 */
export async function crmConnectAction(input: unknown): Promise<RemoteOutcome<{ setup: CrmSetup; matched: boolean; home?: string }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const company = await companyId();
    const given = fields(input);
    const out = await crmConnect(deps, actor, { ...given, companyId: company });
    if (!out.ok || given.kind !== 'hubspot') return done(out);
    const status = await crmStatus(deps, actor, { companyId: company });
    const home = status.ok ? status.value.connection?.baseUrl : undefined;
    return done({ ok: true as const, value: { ...out.value, ...(home ? { home } : {}) } });
  });
}

/**
 * Adds what Desk needs to the CRM (`{ lostStage, field? }`): Twenty's field Partner, and its stage Lost when asked;
 * HubSpot's field, the account's own dropdown (`field: { use }`) or a new one with this label (`field: { make }`).
 */
export async function crmSetUpAction(input: unknown): Promise<RemoteOutcome<{ setup: CrmSetup }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmSetUp(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/** The stage and partner match to show (`{ after? }`): at most 40 partner accounts a call. */
export async function crmCandidatesAction(input?: unknown): Promise<RemoteOutcome<CrmCandidates>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmCandidates(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/**
 * Saves the match (`{ stages, partners, pipelines? }`, HubSpot's ticked pipelines with the one for new deals), and answers
 * what its first read brought. The file is not sent to the browser.
 */
export async function crmMatchAction(input: unknown): Promise<RemoteOutcome<{ firstRead: CrmFirstRead }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const out = await crmMatch(deps, actor, { ...fields(input), companyId: await companyId() });
    return done(out.ok ? { ok: true as const, value: { firstRead: out.value.firstRead } } : out);
  });
}

/** The match screen's search for a CRM company by name (`{ query }`): at most 20. */
export async function crmSearchCompaniesAction(input: unknown): Promise<RemoteOutcome<{ companies: CrmCompany[] }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmSearchCompanies(deps, actor, { ...fields(input), companyId: await companyId() })));
}

/** Reads the CRM once, now (Read now). A choice CRM's choices are updated with it, as with every save here (Ruling 4). */
export async function crmSyncAction(): Promise<RemoteOutcome<{ changed: number; more: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmSync(deps, actor, { companyId: await companyId(), choices: true })));
}

/** Disconnects the CRM: Desk stops reading it and empties the key; the matches stay, and so does everything in the CRM. */
export async function crmDisconnectAction(): Promise<RemoteOutcome> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const out = await crmDisconnect(deps, actor, { companyId: await companyId() });
    return done(out.ok ? { ok: true as const, value: {} } : out);
  });
}
