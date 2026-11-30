// The Overview of all partners (plan strategy overview, Task 4): the inputs of `overviewOf`, gathered from the files, for
// the Overview page and for agents (`get_overview`). It only reads: it makes no file, records no event and writes nothing.
import {
  CRM_TOTALS_FRESH_MS, inRange, joinPlan, levelNames, localTime, newCompanyFacts, newMapPlan, OVERVIEW_PERIODS, overviewOf, periodRange,
  quietPartners, type Currency, type DealBook, type IsoDate, type MapReview, type Overview, type OverviewInput, type OverviewMarket, type OverviewPeriod,
  type OverviewProgram, type OverviewReview, type PartnerBook, type PeriodRange, type QuietMap,
} from '@partner-desk/core';
import { CRM_NAMES } from '@partner-desk/copy';
import type { PartnerType } from '@partner-desk/method';
import { z } from 'zod';
import { can } from './access';
import type { Actor } from './actor';
import type { Deps } from './deps';
import { lastProgress, ownerTimeZone, recordIn, startedOn } from './map-shared';
import { ownCompanyOnly } from './own-company';
import { signedInDesk } from './quiet';
import { FORBIDDEN, fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, type CommandResult } from './result';
import { caseOptionsOf, pickedCase } from './reviews';
import { factsCurrency, logQuietly } from './shared';

const input = z.object({ companyId: z.string().regex(/^co_[0-9a-z]{10}$/), period: z.enum(OVERVIEW_PERIODS).optional() }).strict();

/** The Overview, and the names the screen and an agent need for the ids in it. */
export interface OverviewRead {
  overview: Overview;
  /** Names for every partner id the Overview holds. */
  partners: Record<string, { accountId: string; company: string; partnerType: PartnerType }>;
  /** Names for every deal id the Overview holds. */
  deals: Record<string, { customer: string; name: string; partnerId: string; value: number | null }>;
  /**
   * The Company facts currency the deal values are in; null when not known. With the CRM's totals kept, the one they
   * were counted in (the starting one before Company facts are made), so their values always show their sign.
   */
  dealsCurrency: Currency | null;
  /**
   * Whether the reader may read the CRM's totals now (`crmTotals`): the connection is theirs and they may run it, as
   * Read now (Ruling 3). False without a CRM block, while its key is refused (Ruling R), for an agent, and for a viewer,
   * who see the kept totals.
   */
  canRefresh: boolean;
}

/** A file the Overview could not read: left out of its numbers, and logged with its id and the store's code only. */
const failed = (deps: Deps, fileId: string, error: string) => logQuietly(deps, 'overview_read_failed', { fileId, error });

const emptyBook = (companyId: string): PartnerBook => ({
  companyId, accounts: [], partners: [], people: [], calls: [], qualifications: [], marketLinks: [], proposalItems: [],
});

/**
 * The Overview of every partner: how they stand today, what happened in the period, and the checks on it (plan decisions
 * 6 to 18). One read of the Partners file, of the Deals file when there is one, of each market that is not archived, of
 * each program, of each signed partner's MAP and of each case a review held in the period checks against, once however
 * many reviews use it; Company facts for the currency only when the Deals file holds a deal or the CRM's totals; and our
 * record of the company's CRM connection, for the CRM's block (its totals are the Deals file's). A new company with no
 * Partners file gets the empty Overview, and nothing is made. A file that can't be read is left out and counted, never the whole
 * read's failure, except the Partners file, whose failure is the answer. Records no event (a read, the owner 2026-11-14).
 * Owner, admin, partner manager, viewer and their agents at every level; nobody at a partner. [builder's call] A store
 * that throws (Google access to reconnect) is thrown on, as This week's MAP reads are, so the app asks to reconnect.
 * Costs if wrong: the whole Overview fails for one file that throws, instead of leaving it out.
 */
export const readOverview = ownCompanyOnly(async function readOverview(
  deps: Deps, actor: Actor, raw: unknown,
): Promise<CommandResult<OverviewRead>> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return invalid();
  if (!can(actor, 'overview.read', { ownerUserId: actor.userId })) return FORBIDDEN;
  const { companyId: company, period = 'quarter' } = parsed.data;
  // [builder's call] The time zone is read once and gives both today and each close's date (`ownerToday` would read it
  // a second time). Costs if wrong: nothing; the same zone either way.
  const timeZone = await ownerTimeZone(deps, actor.userId);
  const today = localTime(new Date(deps.clock()), timeZone).date;
  const bookEntry = await deps.directory.partnerBook(company);
  if (!bookEntry) return ok(emptyOverview(company, today, period));
  if (!isOwner(actor, bookEntry)) return NOT_FOUND_FILE;
  const bookRead = await deps.partnerBooks.read({ fileId: bookEntry.fileId });
  if (!bookRead.ok) return fromStore(bookRead);
  const book = bookRead.snapshot.value;
  const range = periodRange(period, today);

  const { deals, dealsUnread } = await dealsOf(deps, actor, company);
  const [markets, programs] = await Promise.all([marketsOf(deps, actor, company), programsOf(deps, actor, company)]);
  const { reviews, unreadMaps, quietMaps } = await reviewsOf(deps, actor, company, book, range);
  const closes = await deps.events.latestByEntity(bookEntry.fileId, 'close');
  const closedOn = Object.fromEntries(Object.entries(closes).map(([partnerId, at]) => [partnerId, localTime(new Date(at), timeZone).date]));
  // The paper partnership watch (plan 16): the Deals file and the MAPs are the ones already read above, and the signing
  // events are one read of the log (a database read, no Google read).
  const quiet = quietPartners({ book, maps: quietMaps, deals, dealsUnread, signedInDesk: await signedInDesk(deps, bookEntry.fileId), today })
    .map((line) => line.partnerId);
  const { crm, canRefresh } = await crmOf(deps, actor, company);
  const overview = overviewOf({ book, deals, dealsUnread, markets, programs, reviews, closedOn, unreadMaps, quiet, today, period, crm });
  const mayRead = (facts: { ownerUserId: string }) => isOwner(actor, facts) && can(actor, 'companyFacts.read', facts);
  const totals = overview.crm !== null && (overview.crm.won.total !== null || overview.crm.open.total !== null);
  let dealsCurrency: Currency | null = null;
  if (totals) dealsCurrency = await totalsCurrency(deps, company, mayRead);
  else if (deals !== null && deals.deals.length > 0) dealsCurrency = await factsCurrency(deps, company, mayRead);
  return ok({ overview, ...namesOf(overview, book, deals), dealsCurrency, canRefresh });
});

/**
 * The currency the CRM's kept totals were counted in, as the totals read takes it (`currencyOf`): Company facts', else,
 * before that file is made, the starting one (final wave F1: never values without their sign). Null when the file
 * isn't the reader's or can't be read, as `factsCurrency` answers.
 */
async function totalsCurrency(
  deps: Deps, company: string, owns: (entry: { ownerUserId: string }) => boolean,
): Promise<Currency | null> {
  try {
    if (!(await deps.directory.companyFacts(company))) return newCompanyFacts('').currency;
  } catch {
    return null;
  }
  return factsCurrency(deps, company, owns);
}

/**
 * The CRM the Overview's block is about (design "The Overview, with a CRM connected"): the company's connection when it
 * is the reader's, matched and not disconnected, named as the screens name it, fresh as long as its one limit says
 * (`CRM_TOTALS_FRESH_MS`, Ruling P: no key is needed, a team member reads it too). A refused key keeps the block with the
 * kept totals and says so, with nothing to refresh until a new key (Ruling R). Its totals are the Deals file's, read
 * above. None without one, or disconnected: no block. A database read, no Google read.
 */
async function crmOf(deps: Deps, actor: Actor, company: string): Promise<{ crm: OverviewInput['crm']; canRefresh: boolean }> {
  const connection = await deps.crmConnections.forCompany(company);
  if (!connection || connection.userId !== actor.userId || connection.status === 'off' || connection.matchedAt === null) return { crm: null, canRefresh: false };
  const refused = connection.status === 'needs_key';
  return {
    crm: { name: CRM_NAMES[connection.kind], freshMs: CRM_TOTALS_FRESH_MS[connection.kind], now: deps.clock(), refused },
    canRefresh: !refused && can(actor, 'crm.totals', { ownerUserId: actor.userId }),
  };
}

function emptyOverview(company: string, today: string, period: OverviewPeriod): OverviewRead {
  const overview = overviewOf({
    book: emptyBook(company), deals: null, dealsUnread: false, markets: [], programs: [], reviews: [], closedOn: {}, unreadMaps: 0, quiet: [], today, period, crm: null,
  });
  return { overview, partners: {}, deals: {}, dealsCurrency: null, canRefresh: false };
}

/**
 * The company's Deals file, read only when there is one and it is the actor's: none is made. One that isn't the
 * actor's counts as none, as This week's waiting registrations do; one that can't be read is `dealsUnread`.
 */
async function dealsOf(deps: Deps, actor: Actor, company: string): Promise<{ deals: DealBook | null; dealsUnread: boolean }> {
  const entry = await deps.directory.dealBook(company);
  if (!entry || !isOwner(actor, entry)) return { deals: null, dealsUnread: false };
  const read = await deps.dealBooks.read({ fileId: entry.fileId });
  if (read.ok) return { deals: read.snapshot.value, dealsUnread: false };
  failed(deps, entry.fileId, read.error);
  return { deals: null, dealsUnread: true };
}

/**
 * The directory's markets that are not archived, in its order, each read for its partner hypotheses; side by side, as
 * the Programs page reads them. One that can't be read keeps its counts (they come from Partners) with `hypotheses`
 * null. One gone from the directory since it was listed is left out.
 */
async function marketsOf(deps: Deps, actor: Actor, company: string): Promise<OverviewMarket[]> {
  const listed = (await deps.directory.markets(company)).filter((m) => !m.archived && isOwner(actor, m));
  const read = await Promise.all(listed.map(async ({ marketId, displayName }): Promise<OverviewMarket | null> => {
    const entry = await deps.directory.market(marketId);
    if (!entry) return null;
    const file = await deps.markets.read({ fileId: entry.fileId });
    if (!file.ok) {
      failed(deps, entry.fileId, file.error);
      return { marketId, displayName, hypotheses: null };
    }
    return { marketId, displayName, hypotheses: file.snapshot.value.hypotheses.map(({ id, name, status }) => ({ id, name, status })) };
  }));
  return read.filter((m) => m !== null);
}

/**
 * The directory's programs, in its order, each read for its name and level names (as `programLevels` reads them), side
 * by side. One that can't be read has `levels` null and no name; one gone from the directory since it was listed is
 * left out.
 */
async function programsOf(deps: Deps, actor: Actor, company: string): Promise<OverviewProgram[]> {
  const listed = (await deps.directory.programs(company)).filter((p) => isOwner(actor, p));
  const read = await Promise.all(listed.map(async ({ programId, displayName, partnerType }): Promise<OverviewProgram | null> => {
    const entry = await deps.directory.program(programId);
    if (!entry) return null;
    const file = await deps.programs.read({ fileId: entry.fileId });
    if (!file.ok) {
      failed(deps, entry.fileId, file.error);
      return { programId, displayName, partnerType, name: '', levels: null };
    }
    const program = file.snapshot.value;
    return { programId, displayName, partnerType, name: program.name, levels: { ...levelNames(program), prefOn: program.prefOn } };
  }));
  return read.filter((p) => p !== null);
}

/**
 * The held reviews of the MAPs of signed partners (exited ones too: their reviews still count in their period), one MAP
 * after the other, as This week reads them, since they share the person's Google budget [builder's call: the few
 * markets, programs and cases are read side by side; costs if wrong, a slower page for a company with many MAPs, or a
 * burst of reads for one with many markets]. A MAP whose partner type is gone
 * from Partners, or whose partner was never signed, is not read. One that can't be read is counted in `unreadMaps`.
 * The cases the reviews held in the period check against are read once each, side by side (`caseCurrencies`).
 * The MAPs of signed partners not in Exit also go to the paper partnership watch as `quietMaps`: the plan and its progress
 * date, from the read already made. [builder's call] A listed MAP of such a partner that is not read (gone from the
 * directory, or the read failed) goes in `unreadable`, with the record's facts alone as This week builds one, so its partner
 * is left out of the watch, never counted as having no MAP. Costs if wrong: a partner whose MAP file is briefly down is
 * missing from the check that day, and comes back when the file reads again.
 */
async function reviewsOf(
  deps: Deps, actor: Actor, company: string, book: PartnerBook, range: PeriodRange,
): Promise<{ reviews: OverviewReview[]; unreadMaps: number; quietMaps: QuietMap[] }> {
  let unreadMaps = 0;
  const quietMaps: QuietMap[] = [];
  const held: Array<{ review: Omit<OverviewReview, 'currency' | 'caseUnread'>; caseId: string | null }> = [];
  for (const listed of (await deps.directory.maps(company)).filter((m) => isOwner(actor, m))) {
    const found = recordIn(book, listed);
    if (!found || found.record.signedDate === null) continue;
    // A running partnership's MAP that can't be read is `unreadable` for the watch: the record's facts alone, as This week builds it.
    const watched = found.record.stage !== 'exit';
    const unreadable = () => {
      if (!watched) return;
      const plan = joinPlan(newMapPlan({ partnerId: listed.partnerId, partnerType: listed.partnerType, contacts: [] }), found.record, startedOn(listed));
      quietMaps.push({ mapId: listed.mapId, partnerId: listed.partnerId, plan, lastProgressAt: lastProgress(listed), unreadable: true });
    };
    const entry = await deps.directory.map(listed.mapId);
    if (!entry) { unreadable(); continue; }
    const read = await deps.maps.read({ fileId: entry.fileId });
    if (!read.ok) {
      unreadMaps += 1;
      failed(deps, entry.fileId, read.error);
      unreadable();
      continue;
    }
    const plan = joinPlan(read.snapshot.value, found.record, startedOn(entry));
    if (watched) quietMaps.push({ mapId: listed.mapId, partnerId: listed.partnerId, plan, lastProgressAt: lastProgress(listed), unreadable: false });
    const heldHere = plan.reviews.filter((r): r is MapReview & { heldOn: IsoDate } => r.state === 'held' && r.heldOn !== null);
    // Decided by the controller (decision 12, "as its scorecard shows them"): a held review's case is the one its own page
    // uses (`pickedCase`): its pick, else the newest shared case, else the newest; none when the partnership has no case.
    // Only reviews held in the period get one: the numbers count no other review's money, so the rest read as without a
    // case. The partnership's cases are listed once per MAP (database reads, no Google read), only when it needs them.
    const options = heldHere.some((r) => inRange(r.heldOn, range)) ? await caseOptionsOf(deps, entry) : [];
    for (const r of heldHere) {
      held.push({
        caseId: inRange(r.heldOn, range) ? pickedCase(options, r)?.caseId ?? null : null,
        review: {
          mapId: listed.mapId, partnerId: listed.partnerId, reviewId: r.id, heldOn: r.heldOn,
          numbers: plan.reviewNumbers.filter((n) => n.reviewId === r.id),
          hypothesisAnswers: plan.reviewItems.flatMap((i) => (
            i.reviewId === r.id && i.kind === 'hypothesis' && i.refId !== null && i.answer !== null ? [{ hypothesisId: i.refId, answer: i.answer }] : []
          )),
        },
      });
    }
  }
  const currencies = await caseCurrencies(deps, actor, held.flatMap((h) => (h.caseId === null ? [] : [h.caseId])));
  const reviews = held.map(({ review, caseId }): OverviewReview => {
    if (caseId === null) return { ...review, currency: null, caseUnread: false };
    const currency = currencies.get(caseId) ?? null;
    return { ...review, currency, caseUnread: currency === null };
  });
  return { reviews, unreadMaps, quietMaps };
}

/**
 * Each case's currency (`offer.currency`), by case id, each read once; null for one that can't be read. [builder's
 * call] A case gone from the directory, or not the actor's, counts as one that can't be read: its currency is unknown,
 * so its money is left out (and there is no file to log). Costs if wrong: a deleted case's review drops out of the money
 * lines instead of showing them with no sign.
 */
async function caseCurrencies(deps: Deps, actor: Actor, caseIds: string[]): Promise<Map<string, Currency | null>> {
  const read = await Promise.all([...new Set(caseIds)].map(async (caseId): Promise<[string, Currency | null]> => {
    const entry = await deps.directory.businessCase(caseId);
    if (!entry || !isOwner(actor, entry)) return [caseId, null];
    const file = await deps.cases.read({ fileId: entry.fileId });
    if (file.ok) return [caseId, file.snapshot.value.offer.currency];
    failed(deps, entry.fileId, file.error);
    return [caseId, null];
  }));
  return new Map(read);
}

/**
 * The names behind the Overview's ids: every partner id in its lists and checks, and every deal in its deals and in the
 * CRM block's partner lines (and each deal's partner, which the screen links to). [builder's call] A partner id the
 * Partners file no longer has (a deal left after a hand edit) has no entry. Costs if wrong: the screen shows that deal
 * without its partner.
 */
function namesOf(overview: Overview, book: PartnerBook, deals: DealBook | null): Pick<OverviewRead, 'partners' | 'deals'> {
  const ids = new Set<string>();
  const add = (list: readonly string[]) => { for (const id of list) ids.add(id); };
  const addRefs = (refs: ReadonlyArray<{ partnerId: string }>) => { for (const r of refs) ids.add(r.partnerId); };
  const { stages, programs, results, checks } = overview;
  for (const list of Object.values(stages.steps)) add(list);
  for (const list of Object.values(stages.signedStages)) add(list);
  add(stages.signed); add(stages.closed); add(stages.exited);
  for (const p of programs) { add(p.reg); add(p.pref); add(p.signed90); add(p.withDeal); }
  addRefs(results.reviews);
  for (const line of results.lines) addRefs(line.reviews);
  addRefs(results.reached.reached); addRefs(results.reached.of);
  for (const group of results.byProgram) {
    addRefs(group.reviews);
    for (const line of group.lines) addRefs(line.reviews);
  }
  for (const check of checks) {
    switch (check.kind) {
      case 'marketNoSigned': add(check.reached); break;
      case 'hypothesisDoesntHold': addRefs(check.reviews); break;
      case 'signedNoDeal': add(check.signed90); add(check.withDeal); break;
      case 'belowTarget': addRefs(check.below); addRefs(check.of); break;
      case 'noActivity': add(check.partners); break;
      default: {
        // Exhaustive: a check added later must name its partners here, or the screen shows them unnamed.
        const unknown: never = check;
        throw new Error(`No names for the check ${JSON.stringify(unknown)}`);
      }
    }
  }

  const dealNames: OverviewRead['deals'] = {};
  const dealById = new Map((deals?.deals ?? []).map((d) => [d.id, d]));
  // The deals block's, and the partner deals beside the CRM's totals (each line opens its deals).
  const lines = overview.crm === null ? [] : [overview.crm.won, overview.crm.open].flatMap((t) => [...t.partner.deals, ...t.us.deals, ...t.notSet.deals]);
  const held = [...(overview.deals ? [...overview.deals.open, ...overview.deals.won, ...overview.deals.lost] : []), ...lines];
  for (const id of held) {
    const deal = dealById.get(id);
    if (!deal) continue;
    dealNames[id] = { customer: deal.customer, name: deal.name, partnerId: deal.partnerId, value: deal.value };
    ids.add(deal.partnerId);
  }

  const company = new Map(book.accounts.map((a) => [a.id, a.company]));
  const partners: OverviewRead['partners'] = {};
  for (const p of book.partners) {
    if (ids.has(p.id)) partners[p.id] = { accountId: p.accountId, company: company.get(p.accountId) ?? '', partnerType: p.partnerType };
  }
  return { partners, deals: dealNames };
}
