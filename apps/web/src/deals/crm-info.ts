import type { CrmKind, CrmProblem, CrmRow } from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';

/**
 * What the Deals page and a partner's Deals tab know of the connected CRM, read with the deals (`dealsCrm`, server side).
 * Our own records and the Deals file's CRM tab only: the page makes no call to the CRM to draw it.
 */
export interface DealsCrm {
  /** Which CRM: its name, its word for the place deleted records go, and its own texts follow from it. */
  kind: CrmKind;
  /** The CRM's name as a person reads it ("Twenty"). */
  name: string;
  /** needs_key: the CRM refused the key, and nothing is read until a new one is saved in Settings. */
  status: 'active' | 'needs_key';
  /** Whether the stages and partners are matched: before that nothing is read. */
  matched: boolean;
  lastReadAt: string | null;
  /** Where a deal opens in the CRM, with `{id}` where its CRM id goes. */
  openUrl: string;
  problems: CrmProblem[];
  /** The CRM's own name of each stage, by the stage's value: the problem "no match" names it. */
  stageLabels: Record<string, string>;
  /** The owner's time zone (Settings): the time of the last read is shown in it. */
  timeZone: string;
  /** The CRM ids of the deals PartnerStandard Desk added to the CRM (the CRM tab's made rows): Remove's question says so. */
  made: string[];
}

/** The CRM's stages' names by value, from the CRM tab's stage rows. */
export const stageLabelsOf = (rows: readonly CrmRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((row) => row.kind === 'stage').map((row) => [row.crmId, row.crmName]));

/** The CRM ids of the deals Desk added to the CRM, from the CRM tab's made rows. */
export const madeOf = (rows: readonly CrmRow[]): string[] => [...new Set(rows.filter((row) => row.kind === 'made').map((row) => row.crmId))];

/**
 * The CRM couldn't be reached, as the commands say it (crm-shared.ts): Twenty at its address; HubSpot, which has no
 * address to type, in its own words (Ruling 25). A screen tells this apart from a CRM that answered too slowly.
 */
export const crmUnreachable = (kind: CrmKind): string => (kind === 'hubspot' ? COPY.HUBSPOT_UNREACHABLE : COPY.CRM_UNREACHABLE(CRM_NAMES[kind]));

/** A deal's link in the CRM: the connection's address with the deal's id in its place. */
export const crmDealLink = (openUrl: string, crmId: string): string => openUrl.replace('{id}', encodeURIComponent(crmId));
