// The read plan: what one read of the CRM changes in the Deals file. Pure: the commands read the CRM, the Partners file
// and the Deals file, then write these changes in one go. A deal Desk already shows as the CRM says plans nothing, so a
// quiet read writes nothing.
import type { CrmDealValues, DealBookChange } from '../deals/changes';
import type { CrmDeskStage, CrmRow } from '../deals/crm-rows';
import { DEAL_CUSTOMER_MAX, DEAL_NAME_MAX, DEAL_OWNER_MAX, DEAL_WEBSITE_MAX } from '../deals/schemas';
import type { Deal, DealBook, DealStage, DealStatus } from '../deals/types';
import { newId } from '../ids';
import { isValidIsoDate } from '../maps/dates';
import type { IsoDate } from '../partners/types';
import type { ChangeStamp } from '../shared/stamp';
import { domainOf } from '../website';
import type { CrmDeal } from './contract';
import { partnerMatchOf, stageMatchOf } from './matches';
import { crmProblemCode } from './problems';

export interface CrmReadInput {
  /** The Deals file as it is now. */
  book: DealBook;
  /** The CRM's deals this read brought: the changed ones, deleted ones too. */
  deals: CrmDeal[];
  /** The Partners file's rows, each a partner type of an account. `active`: not at Exit and not marked exited. */
  partners: { id: string; accountId: string; active: boolean }[];
  /** The company's currency, from Company facts. */
  currency: string;
  today: IsoDate;
  /** On a full pass, every deal the CRM has with a partner: a Desk deal from the CRM that is missing from it is gone. */
  allPartnerDealIds?: string[];
  /** Makes the ids of new CRM rows, as a stamp's does; core's own by default. Every call must give a new id. */
  newId?: ChangeStamp['newId'];
}

interface Context extends CrmReadInput {
  stages: Map<string, CrmDeskStage>;
  companies: Map<string, string>;
  /** A CRM deal's id to the partner type a person picked for it. */
  picks: Map<string, string>;
  makeId: NonNullable<ChangeStamp['newId']>;
}

type PartnerChoice = { ok: true; partnerId: string } | { ok: false; problem: string };

/** The changes one read of the CRM makes to the Deals file. */
export function planCrmRead(input: CrmReadInput): DealBookChange[] {
  const picks = new Map<string, string>();
  for (const row of input.book.crm) if (row.kind === 'pick' && row.desk !== '') picks.set(row.crmId, row.desk);
  const context: Context = {
    ...input, stages: stageMatchOf(input.book), companies: partnerMatchOf(input.book), picks, makeId: input.newId ?? newId,
  };
  // A deal read twice is planned once, from its last copy, the newest.
  const read = new Map<string, CrmDeal>();
  for (const deal of input.deals) read.set(deal.id, deal);
  const changes = [...read.values()].flatMap((deal) => planDeal(deal, context));
  if (input.allPartnerDealIds !== undefined) changes.push(...planGone(input.book, new Set(input.allPartnerDealIds), read));
  return changes;
}

const deleteRow = (row: Deal): DealBookChange => ({ kind: 'crmRemove', id: row.id });
const dropRow = (row: CrmRow): DealBookChange => ({ kind: 'crmDrop', id: row.id });

function planDeal(deal: CrmDeal, context: Context): DealBookChange[] {
  const rows = context.book.deals.filter((row) => row.crmId === deal.id);
  const problems = context.book.crm.filter((row) => row.kind === 'problem' && row.crmId === deal.id);
  // No partner, or in the CRM's trash: the deal leaves the list with its problems. A pick stays, for when it comes back.
  if (deal.deletedAt !== null || deal.partnerCompanyIds.length === 0) return [...rows.map(deleteRow), ...problems.map(dropRow)];

  const partner = partnerOf(deal, rows, context);
  if (!partner.ok) return [...rows.map(deleteRow), ...planProblems(deal, [partner.problem], problems, context)];

  // A row under another partner type goes; the deal comes in for this one with Desk-only fields of its own.
  const current = rows.find((row) => row.partnerId === partner.partnerId) ?? null;
  const changes = rows.filter((row) => row !== current).map(deleteRow);
  const { values, wanted } = valuesOf(deal, partner.partnerId, current, context);
  if (current === null) changes.push({ kind: 'crmSet', values });
  else if (!shows(current, values)) changes.push({ kind: 'crmSet', id: current.id, values });
  return [...changes, ...planProblems(deal, wanted, problems, context)];
}

/**
 * The partner type a deal goes to, of the account its partner company is matched to. A deal Desk already shows under
 * one of the account's types stays there, whether that type still runs or has ended (ruling, fix round 1): its
 * Desk-only fields and its history stay with it, and a second type or an exit changes nothing. A new row goes to the
 * account's one active type; with several, to the one picked; else a person must say.
 */
function partnerOf(deal: CrmDeal, rows: Deal[], context: Context): PartnerChoice {
  const companies = [...new Set(deal.partnerCompanyIds)];
  if (companies.length > 1) return { ok: false, problem: crmProblemCode('two_partners') };
  const company = companies[0]!;
  const accountId = context.companies.get(company);
  if (accountId === undefined) return { ok: false, problem: crmProblemCode('partner', company) };
  const types = context.partners.filter((partner) => partner.accountId === accountId);
  const kept = rows.find((row) => types.some((partner) => partner.id === row.partnerId));
  if (kept !== undefined) return { ok: true, partnerId: kept.partnerId };

  const active = types.filter((partner) => partner.active).map((partner) => partner.id);
  // [builder's call] A new row of an account with no active type left counts as no partner: no type there can take it.
  // Costs if wrong: an exited partner's new CRM deal stays off the list, with a problem.
  if (active.length === 0) return { ok: false, problem: crmProblemCode('partner', company) };
  if (active.length === 1) return { ok: true, partnerId: active[0]! };
  const picked = context.picks.get(deal.id);
  if (picked !== undefined && active.includes(picked)) return { ok: true, partnerId: picked };
  return { ok: false, problem: crmProblemCode('type', accountId) };
}

/** What Desk shows for a CRM deal under `partnerId`, from its row as it is (null: a new row), and the problems it has. */
function valuesOf(deal: CrmDeal, partnerId: string, current: Deal | null, context: Context): { values: CrmDealValues; wanted: string[] } {
  const { today } = context;
  const wanted: string[] = [];
  const desk = context.stages.get(deal.stage);
  let status: DealStatus;
  let stage: DealStage | null;
  let stageSince: IsoDate | null;
  if (desk === undefined) {
    // A stage with no match: the deal keeps the stage it has (a new one starts at the first), until a person matches it.
    wanted.push(crmProblemCode('stage', deal.stage));
    status = current?.status ?? 'open';
    stage = current === null ? 'registered' : current.stage;
    stageSince = current === null ? today : current.stageSince;
  } else {
    status = desk === 'won' || desk === 'lost' ? desk : 'open';
    stage = desk === 'won' || desk === 'lost' ? null : desk;
    const moved = current === null || current.status !== status || current.stage !== stage;
    // [builder's call] Never later than today: a CRM's clock or time zone may be ahead. Costs if wrong: none known.
    const changedOn = dayOf(deal.stageChangedAt);
    stageSince = changedOn !== null ? earlier(changedOn, today) : moved || current === null ? today : current.stageSince;
  }

  let value: number | null = null;
  if (deal.amount !== null) {
    // [builder's call] The code in any case, and a negative or broken amount as none. Costs if wrong: none known.
    if (deal.amount.currency.trim().toUpperCase() !== context.currency.trim().toUpperCase()) wanted.push(crmProblemCode('currency', deal.amount.currency));
    else if (Number.isFinite(deal.amount.value) && deal.amount.value >= 0) value = deal.amount.value;
  }

  const name = cut(deal.name, DEAL_NAME_MAX);
  // [builder's call] A deal with neither a company name nor a name of its own shows under its CRM id: a deal must name
  // a customer, and one unnamed deal must not stop the whole read. Costs if wrong: an id on the list until it is named.
  const customer = cut(deal.company?.name ?? '', DEAL_CUSTOMER_MAX) || cut(deal.name, DEAL_CUSTOMER_MAX) || cut(deal.id, DEAL_CUSTOMER_MAX);
  const customerWebsite = cut(deal.company?.website ?? '', DEAL_WEBSITE_MAX);
  const values: CrmDealValues = {
    partnerId, crmId: deal.id, customer, customerWebsite, name, value, status, stage, stageSince,
    closedOn: status === 'open' ? null : closedOnOf(deal, current, today), ourOwner: cut(deal.ownerName, DEAL_OWNER_MAX),
  };

  // [builder's call] Checked on every read, not only when the row is new, so the problem stays while it holds. Costs if
  // wrong: none known; a way to dismiss it comes with part 2.
  const domain = domainOf(customerWebsite);
  if (domain !== null && status !== 'open') {
    for (const other of context.book.deals) {
      if (other.crmId === null && other.partnerId === partnerId && other.status === status && domainOf(other.customerWebsite) === domain) {
        wanted.push(crmProblemCode('same', other.id));
      }
    }
  }
  return { values, wanted };
}

/**
 * A won or lost deal's day: the CRM's close date, unless it has none or a later one than today; then the day Desk saw
 * it close. [builder's call] That day is kept on later reads, so it doesn't move every day. Costs if wrong: none known.
 */
function closedOnOf(deal: CrmDeal, current: Deal | null, today: IsoDate): IsoDate {
  const closeDate = dayOf(deal.closeDate);
  if (closeDate !== null && closeDate <= today) return closeDate;
  return current !== null && current.status !== 'open' && current.closedOn !== null ? current.closedOn : today;
}

/** The problem rows a deal should have: one per code, in the deal's name; others go. */
function planProblems(deal: CrmDeal, wanted: string[], rows: CrmRow[], context: Context): DealBookChange[] {
  const changes: DealBookChange[] = [];
  const kept = new Set<string>();
  for (const row of rows) {
    if (!wanted.includes(row.desk) || kept.has(row.desk)) {
      changes.push(dropRow(row));
      continue;
    }
    kept.add(row.desk);
    if (row.crmName !== deal.name) changes.push({ kind: 'crmPut', row: { id: row.id, kind: 'problem', crmId: deal.id, crmName: deal.name, desk: row.desk } });
  }
  for (const code of new Set(wanted)) {
    if (!kept.has(code)) changes.push({ kind: 'crmPut', row: { id: context.makeId('crmRow'), kind: 'problem', crmId: deal.id, crmName: deal.name, desk: code } });
  }
  return changes;
}

/** On a full pass: the Desk deals and problems of CRM deals the CRM no longer lists with a partner, unless read just now. */
function planGone(book: DealBook, listed: Set<string>, read: Map<string, CrmDeal>): DealBookChange[] {
  const gone = (crmId: string) => !listed.has(crmId) && !read.has(crmId);
  return [
    ...book.deals.filter((row) => row.crmId !== null && gone(row.crmId)).map(deleteRow),
    ...book.crm.filter((row) => row.kind === 'problem' && gone(row.crmId)).map(dropRow),
  ];
}

/** The row already shows these values: the partner type aside, which a row keeps. */
function shows(row: Deal, values: CrmDealValues): boolean {
  return (Object.keys(values) as (keyof CrmDealValues)[]).every((key) => key === 'partnerId' || row[key] === values[key]);
}

/** The day of a date or a time, or null when it has none. */
function dayOf(value: string | null): IsoDate | null {
  const day = value?.slice(0, 10) ?? '';
  return isValidIsoDate(day) ? day : null;
}

const earlier = (a: IsoDate, b: IsoDate): IsoDate => (a <= b ? a : b);

/** Trimmed, and cut to at most `max` characters without splitting one. */
function cut(text: string, max: number): string {
  let out = '';
  for (const char of text.trim()) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out.trim();
}
