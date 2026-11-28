'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5, 6 and 8): the block "Deals". Each count opens its deals right
// below its row, each deal opening its partner.
import type { OverviewRead } from '@partner-desk/commands';
import { DEAL_STAGES, type DealStage } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { formatScore } from '@/reviews/review-model';
import { cn } from '@/ui/cn';
import { Block, CountLink, EMPTY, InPeriod, NOTE, Pair, ROW } from './block';
import { DEALS_ADDRESS } from './overview-links';
import { CountButton, ShortList, useShortList, type ListOf } from './short-list';

/**
 * Open deals and their value, then the open deals per stage, won and lost in the period with their values, and the
 * registrations waiting for an answer. Values are in the Company facts currency. [builder's call] The waiting count
 * links to Deals, which lists those registrations first: the Overview holds no ids for them. Costs if wrong: one link.
 * [builder's call] The stage row names only the stages that hold an open deal ("Registered 1 · Demo 2", as the plan
 * words it), and it shares Open's list, shown below both rows, so opening one never moves the other's numbers. Costs if
 * wrong: a stage at 0 shown as plain text, as the Stages block shows a step; one filter.
 */
export function DealsBlock({ read }: { read: OverviewRead }) {
  const { deals, unread } = read.overview;
  const currency = read.dealsCurrency;
  const atStage = (stage: DealStage) => deals?.byStage.find((s) => s.stage === stage)?.ids ?? [];
  const openList = useShortList<'open' | DealStage>({
    open: { kind: 'deals', ids: deals?.open ?? [] },
    // `as const`: each stage's list is typed with the kind 'deals' itself, not a string that only the cast lets through.
    ...(Object.fromEntries(DEAL_STAGES.map((stage) => [stage, { kind: 'deals' as const, ids: atStage(stage) }])) as Record<DealStage, ListOf>),
  });
  const stages = DEAL_STAGES.filter((stage) => atStage(stage).length > 0);
  const inPeriod = useShortList({ won: { kind: 'deals', ids: deals?.won ?? [] }, lost: { kind: 'deals', ids: deals?.lost ?? [] } });
  // A sum shows only when a deal behind it has a value: deals with none add up to nothing, not to €0.
  const money = (ids: readonly string[], value: number) => ids.some((id) => (read.deals[id]?.value ?? null) !== null) && (
    <><span className="text-ink-3" aria-hidden> · </span><span>{formatScore('weBill', value, currency)}</span></>
  );
  return (
    <Block title={COPY.OVERVIEW_DEALS}>
      {deals === null ? <p className={unread.deals ? NOTE : EMPTY}>{unread.deals ? COPY.OVERVIEW_UNREAD_DEALS : COPY.OVERVIEW_NO_DEALS}</p> : (
        <div className="divide-y divide-line text-sm">
          <div>
            <dl className={ROW}>
              <Pair label={COPY.OVERVIEW_OPEN} strong>
                <CountButton {...openList.opener('open')} label={COPY.OVERVIEW_COUNT(COPY.OVERVIEW_OPEN, deals.open.length)} />
                {money(deals.open, deals.openValue)}
              </Pair>
              <Pair label={COPY.OVERVIEW_WAITING} strong>
                <CountLink href={DEALS_ADDRESS} n={deals.waiting} label={COPY.OVERVIEW_COUNT(COPY.OVERVIEW_WAITING, deals.waiting)} />
              </Pair>
            </dl>
            {stages.length > 0 && (
              <dl className={cn(ROW, 'pt-0')}>
                {stages.map((stage) => (
                  <Pair key={stage} label={DEAL_STAGE_LABELS[stage]}>
                    <CountButton {...openList.opener(stage)} label={COPY.OVERVIEW_COUNT(DEAL_STAGE_LABELS[stage], atStage(stage).length)} />
                  </Pair>
                ))}
              </dl>
            )}
            {openList.shown && <ShortList id={openList.listId} list={openList.shown} read={read} className="mb-2" />}
          </div>
          <InPeriod period={read.overview.range.period}
            list={inPeriod.shown && <ShortList id={inPeriod.listId} list={inPeriod.shown} read={read} className="basis-full" />}>
            {([['won', COPY.OVERVIEW_WON, deals.won, deals.wonValue], ['lost', COPY.OVERVIEW_LOST, deals.lost, deals.lostValue]] as const).map(([key, label, ids, value]) => (
              <Pair key={key} label={label}>
                <CountButton {...inPeriod.opener(key)} label={COPY.OVERVIEW_COUNT(label, ids.length)} />
                {money(ids, value)}
              </Pair>
            ))}
          </InPeriod>
        </div>
      )}
    </Block>
  );
}
