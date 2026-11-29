// What the Overview reads (`OverviewInput`, made by the command from the files) and what it works out (`OverviewNumbers`).
// Pure: the command does the reading, so nothing here knows a file.
import type { RecruitmentStep } from '@partner-desk/method';
import type { DealBook, DealStage } from '../deals/types';
import type { HypothesisStatus } from '../markets/types';
import type { IsoDate, PartnerBook } from '../partners/types';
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
  unread: { maps: number; markets: number; programs: number; cases: number; deals: boolean };
}
export type { MarketCounts, OverviewPeriod, PeriodRange };
