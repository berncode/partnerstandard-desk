// The Overview's numbers (plan decisions 7 to 13). Pure: every date comes from `input.today`, nothing is read here.
import { RECRUITMENT_STEPS } from '@partner-desk/method';
import type { CrmTotal } from '../crm/contract';
import { crmProblems } from '../crm/problems';
import { keptTotalsOf, rangeKey, type KeptTotals } from '../crm/totals';
import { waitingForAnswer } from '../deals/registration-views';
import { openByStage } from '../deals/stages';
import type { Deal, DealBroughtBy } from '../deals/types';
import { addDays } from '../maps/dates';
import { levelOf } from '../partners/derived';
import type { Partner } from '../partners/types';
import { viewOf } from '../partners/views';
import { PROGRAM_TYPES } from '../programs/catalog';
import type { Currency } from '../programs/types';
import { CHECK_LIMITS } from './checks';
import { dealsWonOf, programOfReview } from './review-lookups';
import { marketCounts } from './market-counts';
import { inRange, periodRange, type PeriodRange } from './period';
import type {
  OverviewCrm, OverviewCrmLine, OverviewCrmTotal, OverviewInput, OverviewNumbers, OverviewReview, ResultKey, ResultLine, ReviewRef,
} from './types';

// [builder's call] Exit counts as a fourth signed stage, though the approved sketch showed three: a partner moved to Exit
// and not yet marked exited is active, so it would be counted nowhere else (controller's ruling, final review). Costs if
// wrong: one more count in the Stages block.
const SIGNED_STAGES = ['onboarding', 'growth', 'expansion', 'exit'] as const;
const MONEY_KEYS: ResultKey[] = ['weBill', 'partnerEarns'];

export function overviewNumbers(input: OverviewInput): OverviewNumbers {
  const { book, deals, today } = input;
  const range = periodRange(input.period, today);

  // [builder's call] Ids in every list sort by the company name, then the id, so a test and a screen see one order.
  // Costs one sort per list; a partner without an account sorts by its id alone.
  const company = new Map(book.accounts.map((a) => [a.id, a.company]));
  const nameOf = (partner: Partner) => company.get(partner.accountId) ?? '';
  const partnerById = new Map(book.partners.map((x) => [x.id, x]));
  const compare = (a: Partner, b: Partner) => nameOf(a).localeCompare(nameOf(b)) || a.id.localeCompare(b.id);
  const sortedPartners = book.partners.slice().sort(compare);
  const idsOf = (keep: (partner: Partner) => boolean) => sortedPartners.filter(keep).map((x) => x.id);
  // By the partner's company name, then the partner id; a partner not in the book sorts first, by its id.
  const byPartnerId = (a: string, b: string) => {
    const pa = partnerById.get(a), pb = partnerById.get(b);
    return (pa === undefined ? '' : nameOf(pa)).localeCompare(pb === undefined ? '' : nameOf(pb)) || a.localeCompare(b);
  };

  const steps = Object.fromEntries(
    RECRUITMENT_STEPS.map((step) => [step, idsOf((x) => viewOf(x) === 'potential' && (x.step ?? 'researched') === step)]),
  ) as OverviewNumbers['stages']['steps'];
  const signedStages = Object.fromEntries(
    SIGNED_STAGES.map((stage) => [stage, idsOf((x) => viewOf(x) === 'active' && x.stage === stage)]),
  ) as OverviewNumbers['stages']['signedStages'];

  const stages = {
    steps, signedStages,
    signed: idsOf((x) => inRange(x.signedDate, range)),
    // [builder's call] A close without its event (closed before Desk kept events, or by a hand edit of the file) has no
    // date, as the Partners file keeps none for closing: the partner counts as closed on Partners, never as closed in the
    // period. Costs if wrong: such a partner is missing from every period's Closed; counting it would need a date we lack.
    closed: idsOf((x) => x.closed !== null && inRange(input.closedOn[x.id] ?? null, range)),
    exited: idsOf((x) => inRange(x.exitedDate, range)),
  };

  const markets = input.markets.map((m) => ({ marketId: m.marketId, displayName: m.displayName, counts: marketCounts(book, m.marketId) }));

  const withDealIds = new Set<string>();
  for (const d of deals?.deals ?? []) withDealIds.add(d.partnerId);
  for (const r of deals?.registrations ?? []) if (r.state === 'accepted') withDealIds.add(r.partnerId);
  const programs = programRows(input, idsOf, withDealIds, addDays(today, -CHECK_LIMITS.activationDays));

  const { results, inPeriod } = resultsOf(input, range, partnerById, byPartnerId);

  return {
    range, stages, markets, programs, results,
    deals: deals === null ? null : dealNumbers(input, range, byPartnerId),
    crm: crmNumbers(input, range, byPartnerId),
    unread: {
      maps: input.unreadMaps,
      markets: input.markets.filter((m) => m.hypotheses === null).length,
      programs: input.programs.filter((p) => p.levels === null).length,
      cases: inPeriod.filter((r) => r.caseUnread).length,
      deals: input.dealsUnread,
    },
  };
}

function programRows(
  input: OverviewInput, idsOf: (keep: (p: Partner) => boolean) => string[], withDealIds: Set<string>, cutoff: string,
): OverviewNumbers['programs'] {
  const known = new Set(input.programs.map((p) => p.programId));
  const row = (programId: string | null, displayName: string, name: string, levels: OverviewNumbers['programs'][number]['levels'], keep: (p: Partner) => boolean) => {
    // [builder's call] The level counts take active partners only. Costs if wrong: they differ from the Programs page,
    // which counts every partner with that program id (closed ones too); the fix is to drop the view check here.
    const active = (p: Partner) => viewOf(p) === 'active' && keep(p);
    const signed90 = idsOf((p) => active(p) && p.signedDate !== null && p.signedDate <= cutoff);
    return {
      programId, displayName, name, levels,
      // A partner with no program has no level: it is counted at the starting level.
      reg: idsOf((p) => active(p) && levelOf(p) !== 'pref'),
      pref: idsOf((p) => active(p) && levelOf(p) === 'pref'),
      signed90,
      withDeal: signed90.filter((id) => withDealIds.has(id)),
    };
  };
  const rows = input.programs.map((p) => row(p.programId, p.displayName, p.name, p.levels, (x) => x.programId === p.programId));
  // [builder's call] "No program" is active partners of a type that has programs whose programId is null or names no
  // program in the directory; its row shows only when it holds a partner. Costs: one rule; an empty row would be noise.
  const types: readonly string[] = PROGRAM_TYPES;
  const none = row(null, '', '', null, (x) => types.includes(x.partnerType) && (x.programId === null || !known.has(x.programId)));
  return none.reg.length + none.pref.length > 0 ? [...rows, none] : rows;
}

function resultsOf(
  input: OverviewInput, range: PeriodRange, partnerById: Map<string, Partner>, byPartnerId: (a: string, b: string) => number,
): { results: OverviewNumbers['results']; inPeriod: OverviewReview[] } {
  const inPeriod = input.reviews
    .filter((r) => inRange(r.heldOn, range))
    .sort((a, b) => byPartnerId(a.partnerId, b.partnerId) || a.reviewId.localeCompare(b.reviewId));
  const ref = (r: OverviewReview): ReviewRef => ({ mapId: r.mapId, reviewId: r.reviewId, partnerId: r.partnerId, heldOn: r.heldOn });
  const programOf = (r: OverviewReview) => programOfReview(input, r);

  const linesOf = (reviews: OverviewReview[]): ResultLine[] => {
    const lines: ResultLine[] = [];
    const add = (key: ResultKey, currency: Currency | null, group: OverviewReview[]) => {
      let target = 0, actual = 0;
      const refs: ReviewRef[] = [];
      for (const r of group) {
        const n = r.numbers.find((x) => x.key === key);
        if (n === undefined || n.target === null || n.actual === null) continue;
        target += n.target; actual += n.actual; refs.push(ref(r));
      }
      if (refs.length > 0) lines.push({ key, currency, target, actual, reviews: refs });
    };
    add('dealsWon', null, reviews);
    for (const key of MONEY_KEYS) {
      const readable = reviews.filter((r) => !r.caseUnread);
      const currencies = [...new Set(readable.map((r) => r.currency))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
      for (const currency of currencies) add(key, currency, readable.filter((r) => r.currency === currency));
    }
    return lines;
  };

  const reachable = inPeriod.filter((r) => {
    const n = dealsWonOf(r);
    return n !== null && n.target !== null && n.actual !== null;
  });
  const reached = reachable.filter((r) => {
    const n = dealsWonOf(r)!;
    return n.actual! >= n.target!;
  });

  const ids = [...new Set(inPeriod.map(programOf))];
  const order = input.programs.map((p) => p.programId as string | null).concat(null).filter((id) => ids.includes(id));
  const byProgram = ids.length >= 2
    ? order.map((programId) => {
        const group = inPeriod.filter((r) => programOf(r) === programId);
        return { programId, reviews: group.map(ref), lines: linesOf(group) };
      })
    : [];

  return {
    results: { reviews: inPeriod.map(ref), lines: linesOf(inPeriod), reached: { reached: reached.map(ref), of: reachable.map(ref) }, byProgram },
    inPeriod,
  };
}

function dealNumbers(input: OverviewInput, range: PeriodRange, byPartnerId: (a: string, b: string) => number): NonNullable<OverviewNumbers['deals']> {
  const book = input.deals!;
  const sorted = book.deals.slice().sort((a, b) => byPartnerId(a.partnerId, b.partnerId) || a.id.localeCompare(b.id));
  const sum = (list: typeof sorted) => list.reduce((total, d) => total + (d.value ?? 0), 0);
  const open = sorted.filter((d) => d.status === 'open');
  const won = sorted.filter((d) => d.status === 'won' && inRange(d.closedOn, range));
  const lost = sorted.filter((d) => d.status === 'lost' && inRange(d.closedOn, range));
  // The board's columns decide which stage a deal is at. [builder's call] Each stage's ids keep the Overview's order (by
  // company name, then id), not the board's (newest change first), as every other list here. Costs if wrong: one sort.
  const byStage = openByStage(book.deals).map(({ stage, deals }) => {
    const at = new Set(deals.map((d) => d.id));
    return { stage, ids: open.filter((d) => at.has(d.id)).map((d) => d.id) };
  });
  return {
    open: open.map((d) => d.id), openValue: sum(open), won: won.map((d) => d.id), wonValue: sum(won),
    lost: lost.map((d) => d.id), lostValue: sum(lost), waiting: waitingForAnswer(book, input.book).length, byStage,
  };
}

/**
 * The CRM's totals kept in the Deals file, and beside each the Desk deals the CRM holds that count in it, by who brought
 * them (the Global Constraints): won with a close day in the period, or open today. A deal whose CRM stage has no match
 * or that has no CRM close date (a `stage` or `close_date` problem) counts nowhere, as it counts in none of the CRM's
 * totals. Until the period's won deals are kept, no total and no line. [builder's call] With a CRM and no readable
 * Deals file, the block is there with nothing kept (the screen says it reads the CRM), not left out as without a CRM.
 * Costs if wrong: none known; the CRM's totals live in that file.
 */
function crmNumbers(input: OverviewInput, range: PeriodRange, byPartnerId: (a: string, b: string) => number): OverviewCrm | null {
  const { crm, deals: book } = input;
  if (crm === null) return null;
  const kept: KeptTotals = book === null ? { readAt: null, won: {}, open: null, undated: null } : keptTotalsOf(book);
  const wonTotal = kept.won[rangeKey(range)] ?? null;
  // A time that can't be read is as old as none.
  const age = kept.readAt === null ? Number.NaN : Date.parse(crm.now) - Date.parse(kept.readAt);
  const stale = wonTotal === null || !(age <= crm.freshMs);
  if (wonTotal === null || book === null) {
    return { name: crm.name, readAt: kept.readAt, stale, refused: crm.refused, won: noLines(), open: noLines(), otherCurrency: 0, undated: null };
  }

  const left = new Set(crmProblems(book).filter((p) => p.kind === 'stage' || p.kind === 'close_date').map((p) => p.crmDealId));
  const held = book.deals
    .filter((d) => d.crmId !== null && !left.has(d.crmId))
    .sort((a, b) => byPartnerId(a.partnerId, b.partnerId) || a.id.localeCompare(b.id));
  return {
    name: crm.name, readAt: kept.readAt, stale, refused: crm.refused,
    won: linesOf(held.filter((d) => d.status === 'won' && inRange(d.closedOn, range)), wonTotal),
    open: linesOf(held.filter((d) => d.status === 'open'), kept.open),
    otherCurrency: wonTotal.otherCurrency + (kept.open?.otherCurrency ?? 0),
    undated: kept.undated,
  };
}

const noLine = (): OverviewCrmLine => ({ deals: [], value: 0, share: null });
const noLines = (): OverviewCrmTotal => ({ total: null, partner: noLine(), us: noLine(), notSet: noLine() });

/** A total and its three partner lines; Not set yet has no share (a to-do, not a result). */
function linesOf(deals: Deal[], total: CrmTotal | null): OverviewCrmTotal {
  const line = (broughtBy: DealBroughtBy): OverviewCrmLine => {
    const mine = deals.filter((d) => d.broughtBy === broughtBy);
    const value = mine.reduce((sum, d) => sum + (d.value ?? 0), 0);
    const share = broughtBy === 'unset' || total === null || total.value === 0 ? null : value / total.value;
    return { deals: mine.map((d) => d.id), value, share };
  };
  return { total, partner: line('partner'), us: line('us'), notSet: line('unset') };
}
