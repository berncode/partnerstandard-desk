// What the Overview reads (`OverviewInput`, made by the command from the files) and what it works out (`OverviewNumbers`).
// Pure: the command does the reading, so nothing here knows a file.
import type { RecruitmentStep } from '@partner-desk/method';
import type { CrmTotal } from '../crm/contract';
import type { DealBook, DealStage } from '../deals/types';
import type { HypothesisStatus } from '../markets/types';
import type { IsoDate, IsoDateTime, PartnerBook } from '../partners/types';
import type { Currency, ProgramType } from '../programs/types';
import type { HypothesisAnswer, ReviewNumber } from '../reviews/types';
import type { MarketCounts } from './market-counts';
import type { OverviewPeriod, PeriodRange } from './period';

export interface OverviewMarket {
  marketId: string;
  displayName: string;
  /** The market file's partner hypotheses; null when the file could not be read. */
  hypotheses: Array<{ id: string; name: string; status: HypothesisStatus }> | null;
}
export interface OverviewProgram {
  programId: string;
  displayName: string;
  /** The program's own name (`Program.name`), for telling twins apart; '' when its file could not be read. */
  name: string;
  partnerType: ProgramType;
  /** Level names (`levelNames`) and `prefOn`; null when the file could not be read. */
  levels: { reg: string; pref: string; prefOn: boolean } | null;
}
export interface OverviewReview {
  mapId: string;
  partnerId: string;
  reviewId: string;
  heldOn: IsoDate;
  numbers: ReviewNumber[];
  /** The review's hypothesis answers with a hypothesis id (`ReviewItem` kind 'hypothesis', refId not null, answer not null). */
  hypothesisAnswers: Array<{ hypothesisId: string; answer: HypothesisAnswer }>;
  /** Its case's currency; null without a case. */
  currency: Currency | null;
  /** It names a case whose file could not be read: its money is left out. */
  caseUnread: boolean;
}
export interface OverviewInput {
  book: PartnerBook;
  /** Null: no Deals file, or one that could not be read (`dealsUnread`). */
  deals: DealBook | null;
  dealsUnread: boolean;
  /** Not archived, in the directory's order. */
  markets: OverviewMarket[];
  programs: OverviewProgram[];
  /** Every held review of every MAP read whose partner type is in the Partners file. */
  reviews: OverviewReview[];
  /** The owner's date of each partner's newest close event, by partner id. */
  closedOn: Readonly<Record<string, IsoDate>>;
  unreadMaps: number;
  /** The signed partners with no activity for 90 days (`quietPartners`), by partner id, in its order. */
  quiet: string[];
  today: IsoDate;
  period: OverviewPeriod;
  /**
   * The connected CRM, matched and not disconnected; null without one. name: as the screen names it. freshMs: how long
   * its totals stay fresh (`CrmTraits.totalsFreshMs`). now: the time the Overview is read. refused: the CRM refused its
   * key, so nothing is read until a new one and the kept totals stay (Ruling R). Its totals are the Deals file's.
   */
  crm: { name: string; freshMs: number; now: IsoDateTime; refused: boolean } | null;
}
/**
 * Desk's deals the CRM holds that count in one of the CRM's totals, brought by one side. deals: their ids, in the Deals
 * block's order. value: their values added up (a deal with none adds nothing). share: `value` of the CRM's value of the
 * same kind, a ratio from 0 to 1; null for Not set yet, and when the CRM's value is 0 or not kept. [builder's call] Not
 * cut at 1: kept totals older than Desk's last read of the deals may add up to less. Costs if wrong: a share above 100%
 * until the next totals read.
 */
export interface OverviewCrmLine { deals: string[]; value: number; share: number | null }
/** One of the CRM's totals, won in the period or open today, and the partner lines beside it. */
export interface OverviewCrmTotal { total: CrmTotal | null; partner: OverviewCrmLine; us: OverviewCrmLine; notSet: OverviewCrmLine }
/**
 * The CRM's numbers beside Desk's partner deals (design "The Overview, with a CRM connected"). readAt: when the kept
 * totals were read; null when never. stale: the period's won deals aren't kept, or they were read longer ago than the
 * CRM's limit: a read is due. While the period's won deals aren't kept, no total and no line (another range's totals are
 * never shown, Review Focus 1). otherCurrency: the CRM's deals in another currency, won and open, left out of the
 * values. undated: the CRM's won deals with no close date or a later one, in no total.
 */
export interface OverviewCrm {
  name: string;
  /** The CRM refused its key (`OverviewInput.crm.refused`): the screen says so, beside the kept totals. */
  refused: boolean;
  readAt: IsoDateTime | null;
  stale: boolean;
  won: OverviewCrmTotal;
  open: OverviewCrmTotal;
  otherCurrency: number;
  undated: number | null;
}
export interface ReviewRef { mapId: string; reviewId: string; partnerId: string; heldOn: IsoDate }
export type ResultKey = 'dealsWon' | 'weBill' | 'partnerEarns';
export interface ResultLine { key: ResultKey; currency: Currency | null; target: number; actual: number; reviews: ReviewRef[] }
export interface OverviewNumbers {
  range: PeriodRange;
  stages: {
    /** Partner ids, like every count below except a market's `counts`, so the screen can open the list behind it. */
    steps: Record<RecruitmentStep, string[]>;
    /** Active partners per stage after signing; Exit holds those not yet marked exited. */
    signedStages: Record<'onboarding' | 'growth' | 'expansion' | 'exit', string[]>;
    signed: string[]; closed: string[]; exited: string[];
  };
  markets: Array<{ marketId: string; displayName: string; counts: MarketCounts }>;
  programs: Array<{
    programId: string | null; displayName: string; name: string; levels: OverviewProgram['levels'];
    reg: string[]; pref: string[]; signed90: string[]; withDeal: string[];
  }>;
  results: {
    reviews: ReviewRef[];
    lines: ResultLine[];
    reached: { reached: ReviewRef[]; of: ReviewRef[] };
    byProgram: Array<{ programId: string | null; reviews: ReviewRef[]; lines: ResultLine[] }>;
  };
  deals: {
    open: string[]; openValue: number; won: string[]; wonValue: number; lost: string[]; lostValue: number; waiting: number;
    /** The open deals per stage, in the pipeline's order (`DEAL_STAGES`); a deal with no stage at the first (`openStage`). */
    byStage: Array<{ stage: DealStage; ids: string[] }>;
  } | null;
  /** Null without a connected CRM (`OverviewInput.crm`). */
  crm: OverviewCrm | null;
  unread: { maps: number; markets: number; programs: number; cases: number; deals: boolean };
}
export type { MarketCounts, OverviewPeriod, PeriodRange };
