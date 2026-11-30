// The read plan: what one read of the CRM changes in the Deals file. Pure: the commands read the CRM, the Partners file
// and the Deals file, then write these changes in one go. A deal Desk already shows as the CRM says plans nothing, so a
// quiet read writes nothing.
import type { CrmDealValues, CrmKeptFields, DealBookChange } from '../deals/changes';
import type { CrmDeskStage, CrmRow, CrmRowKind } from '../deals/crm-rows';
import { keptDesk, keptOf } from '../deals/kept';
import { DEAL_CUSTOMER_MAX, DEAL_NAME_MAX, DEAL_OWNER_MAX, DEAL_WEBSITE_MAX } from '../deals/schemas';
import { openStage } from '../deals/stages';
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
  /**
   * On a full pass, every deal the CRM has with a partner: a Desk deal from the CRM that is missing from it leaves the
   * list, kept (`kept` row) as a deal that can't be placed is, unless the CRM said it is gone (`goneDealIds`).
   */
  allPartnerDealIds?: string[];
  /**
   * On a full pass, CRM deals not listed there that the CRM said it no longer has (asked one by one, in the trash too):
   * their Desk rows leave the list for good, and their kept and made rows go.
   */
  goneDealIds?: string[];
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
  const listed = input.allPartnerDealIds === undefined ? null : new Set(input.allPartnerDealIds);
  if (listed !== null) changes.push(...planGone(context, listed, new Set(input.goneDealIds ?? []), read));
  changes.push(...planEnded(context, (crmId) => read.has(crmId) || (listed !== null && !listed.has(crmId))));
  return changes;
}

const deleteRow = (row: Deal): DealBookChange => ({ kind: 'crmRemove', id: row.id });
const dropRow = (row: CrmRow): DealBookChange => ({ kind: 'crmDrop', id: row.id });

/** What the Deals file has of one CRM deal: its Desk rows, and its problem, kept and made rows on the CRM tab. */
interface Held {
  rows: Deal[];
  problems: CrmRow[];
  kept: CrmRow[];
  made: CrmRow[];
}

function heldOf(book: DealBook, crmId: string): Held {
  const tab = (kind: CrmRowKind) => book.crm.filter((row) => row.kind === kind && row.crmId === crmId);
  return { rows: book.deals.filter((row) => row.crmId === crmId), problems: tab('problem'), kept: tab('kept'), made: tab('made') };
}

/**
 * A CRM deal in the CRM's trash, or gone for good: it leaves the list with its problems, its kept row and the row that
 * says Desk made it. A pick stays, for when it comes back.
 */
const forget = (held: Held): DealBookChange[] => [
  ...held.rows.map(deleteRow), ...held.problems.map(dropRow), ...held.kept.map(dropRow), ...held.made.map(dropRow),
];

/**
 * Desk rows of a deal leave the list (A1, replacing Task 4's ruling): the Desk id and Desk-only fields of each go on the
 * CRM tab first, as a `kept` row of its partner type (the first row of each type, a second typed by hand being a copy),
 * so they come back when the deal is placed again under that type. The kept row a type has is written over, and a second
 * one of that type (a copy) goes; the kept rows of other partner types stay (ruling F2), and so do those that can't be
 * read, for the next placing to drop. A deal with no row here keeps the kept rows it has.
 */
function park(deal: Pick<CrmDeal, 'id' | 'name'>, rows: Deal[], kept: CrmRow[], context: Context): DealBookChange[] {
  const changes: DealBookChange[] = [];
  const types = new Set<string>();
  for (const row of rows) {
    if (types.has(row.partnerId)) continue;
    types.add(row.partnerId);
    const own = kept.filter((k) => keptOf(k)?.partnerId === row.partnerId);
    const id = own[0]?.id ?? context.makeId('crmRow');
    changes.push({ kind: 'crmPut', row: { id, kind: 'kept', crmId: deal.id, crmName: deal.name, desk: keptDesk(row) } }, ...own.slice(1).map(dropRow));
  }
  return [...changes, ...rows.map(deleteRow)];
}

/**
 * What a deal coming back under `partnerId` gets from its kept row: the Desk id and Desk-only fields it had under that
 * partner type, its lead only at the stage it was set for. None from a row of another partner type (a move to another
 * partner starts fresh, as the design says), or one that can't be read.
 */
function restoreOf(kept: CrmRow[], partnerId: string, values: CrmDealValues): CrmKeptFields | null {
  for (const row of kept) {
    const fields = keptOf(row);
    if (fields === null || fields.partnerId !== partnerId) continue;
    const lead = fields.lead !== null && fields.leadStage !== null && openStage(values) === fields.leadStage ? fields.lead : null;
    return { id: fields.id, broughtBy: fields.broughtBy, lead, partnerOwnerId: fields.partnerOwnerId, nextStep: fields.nextStep };
  }
  return null;
}

function planDeal(deal: CrmDeal, context: Context): DealBookChange[] {
  const held = heldOf(context.book, deal.id);
  const { rows, problems, kept } = held;
  if (deal.deletedAt !== null) return forget(held);
  // No partner: it leaves the list with its problems, its Desk-only fields kept. Off the list, a registration that
  // still protects it is a problem of its own, as it is beside the reason when the deal can't be placed.
  const offList = () => protectionCodes(held, [], context);
  if (deal.partnerCompanyIds.length === 0) return [...park(deal, rows, kept, context), ...planProblems(deal, offList(), problems, context)];

  const partner = partnerOf(deal, rows, context);
  if (!partner.ok) return [...park(deal, rows, kept, context), ...planProblems(deal, [partner.problem, ...offList()], problems, context)];

  // A row under another partner type leaves the list, kept for the deal's return under that type (ruling F2), and a
  // second row of this type (a copy) goes; the deal comes in for this one with Desk-only fields of its own, or those it
  // had under this type before it left the list. On the list under a type, it has no kept row of that type; kept rows
  // that can't be read go too.
  const current = rows.find((row) => row.partnerId === partner.partnerId) ?? null;
  const others = rows.filter((row) => row !== current);
  const changes = [
    ...park(deal, others.filter((row) => row.partnerId !== partner.partnerId), kept, context),
    ...others.filter((row) => row.partnerId === partner.partnerId).map(deleteRow),
  ];
  const { values, wanted } = valuesOf(deal, partner.partnerId, current, context);
  if (current === null) {
    const restore = restoreOf(kept, partner.partnerId, values);
    changes.push(restore === null ? { kind: 'crmSet', values } : { kind: 'crmSet', values, restore });
  } else if (!shows(current, values)) changes.push({ kind: 'crmSet', id: current.id, values });
  changes.push(...kept.filter((row) => (keptOf(row)?.partnerId ?? partner.partnerId) === partner.partnerId).map(dropRow));
  return [...changes, ...planProblems(deal, [...wanted, ...protectionCodes(held, [partner.partnerId], context)], problems, context)];
}

/** What every protection problem's code starts with: its registration's id follows. */
const PROTECTED = crmProblemCode('protected');

/**
 * The protection problems a CRM deal should have once the read is applied (the spec's "The deals list"): one for each
 * accepted registration that protects it today, its last day included, while the deal is not on the list under that
 * registration's partner type (`under`: the types it is on the list under then). A registration is found by its deal,
 * a Desk row of this CRM deal or the Desk id a kept row holds, or by the protection problem the deal has already: a
 * deal moved to another partner keeps neither its row nor a kept row. A deal a person removed has none of these, so its
 * leaving raises nothing.
 */
function protectionCodes(held: Held, under: readonly string[], context: Context): string[] {
  const deskIds = new Set([...held.rows.map((row) => row.id), ...held.kept.flatMap((row) => keptOf(row)?.id ?? [])]);
  const named = new Set(held.problems.map((row) => row.desk));
  const codes: string[] = [];
  for (const registration of context.book.registrations) {
    const { state, protectedUntil, partnerId, dealId } = registration;
    if (state !== 'accepted' || protectedUntil === null || protectedUntil < context.today || under.includes(partnerId)) continue;
    const code = crmProblemCode('protected', registration.id);
    if ((dealId !== null && deskIds.has(dealId)) || named.has(code)) codes.push(code);
  }
  return codes;
}

/**
 * The protection problems of CRM deals this read didn't see (`seen`: read now, or on a full pass not listed): each goes
 * once its registration no longer protects the deal (its last day passed, or it was removed) or the deal is on the list
 * under that partner type again. Only a read of the deal raises one. [builder's call] So a problem doesn't outlive its
 * protection on a deal the CRM doesn't change again (one moved to another partner stays listed). Costs if wrong: none
 * known.
 */
function planEnded(context: Context, seen: (crmId: string) => boolean): DealBookChange[] {
  const changes: DealBookChange[] = [];
  for (const row of context.book.crm) {
    if (row.kind !== 'problem' || !row.desk.startsWith(PROTECTED) || seen(row.crmId)) continue;
    const held = heldOf(context.book, row.crmId);
    if (!protectionCodes(held, held.rows.map((deal) => deal.partnerId), context).includes(row.desk)) changes.push(dropRow(row));
  }
  return changes;
}

/**
 * The partner type a deal goes to, of the account its partner company is matched to. A deal Desk already shows under
 * one of the account's types stays there, whether that type still runs or has ended (ruling, fix round 1): its
 * Desk-only fields and its history stay with it, and a second type or an exit changes nothing. So does one under a
 * partner type the read can't see (A2). A new row goes to the account's one active type; with several, to the one
 * picked; else a person must say.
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
  // A row under a partner type the read can't see (its Partners row couldn't be read) keeps it (final review, A2): a
  // stray edit in the Partners file never moves or removes a deal in the Deals file. Only its CRM-held values change.
  const unseen = rows.find((row) => !context.partners.some((partner) => partner.id === row.partnerId));
  if (unseen !== undefined) return { ok: true, partnerId: unseen.partnerId };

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
    // Won with no close date in the CRM, or a later one: it counts in none of the CRM's numbers until a person sets it
    // there (owner, 2026-11-30). Its day here stays as `closedOnOf` gives it.
    const closeDate = dayOf(deal.closeDate);
    if (desk === 'won' && (closeDate === null || closeDate > today)) wanted.push(crmProblemCode('close_date'));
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
 * it close (a won one has the `close_date` problem then). [builder's call] That day is kept on later reads, so it
 * doesn't move every day. Costs if wrong: none known.
 */
function closedOnOf(deal: CrmDeal, current: Deal | null, today: IsoDate): IsoDate {
  const closeDate = dayOf(deal.closeDate);
  if (closeDate !== null && closeDate <= today) return closeDate;
  return current !== null && current.status !== 'open' && current.closedOn !== null ? current.closedOn : today;
}

/** The problem rows a deal should have: one per code, in the deal's name; others go. */
function planProblems(deal: Pick<CrmDeal, 'id' | 'name'>, wanted: string[], rows: CrmRow[], context: Context): DealBookChange[] {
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

/**
 * On a full pass: the Desk deals and problems of CRM deals the CRM no longer lists with a partner, unless read just now.
 * Such a deal's Desk-only fields are kept, as a deal's whose partner was cleared, and so is a registration's
 * protection, unless the CRM said the deal is gone (`gone`); then everything of it goes but a pick.
 */
function planGone(context: Context, listed: Set<string>, gone: Set<string>, read: Map<string, CrmDeal>): DealBookChange[] {
  const { book } = context;
  const unlisted = (crmId: string) => !listed.has(crmId) && !read.has(crmId);
  // Each such CRM deal once, in the file's order: of its Desk rows first, then of the CRM tab.
  const crmIds = new Set([
    ...book.deals.flatMap((row) => (row.crmId === null ? [] : [row.crmId])),
    ...book.crm.filter((row) => row.kind === 'problem' || row.kind === 'kept' || row.kind === 'made').map((row) => row.crmId),
  ].filter(unlisted));
  return [...crmIds].flatMap((crmId) => {
    const held = heldOf(book, crmId);
    if (gone.has(crmId)) return forget(held);
    // The deal's name as the file has it, the CRM's own from its last read first.
    const deal = { id: crmId, name: held.problems[0]?.crmName ?? held.kept[0]?.crmName ?? held.rows[0]?.name ?? crmId };
    return [...park(deal, held.rows, held.kept, context), ...planProblems(deal, protectionCodes(held, [], context), held.problems, context)];
  });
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
