'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): the block "Deals". Each count opens its deals right
// below its row, each deal opening its partner.
import type { OverviewRead } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { formatScore } from '@/reviews/review-model';
import { Block, CountLink, EMPTY, InPeriod, NOTE, Pair, ROW } from './block';
import { DEALS_ADDRESS } from './overview-links';
import { CountButton, ShortList, useShortList } from './short-list';

/**
 * Open deals and their value, won and lost in the period with theirs, and the registrations waiting for an answer.
 * Values are in the Company facts currency. [builder's call] The waiting count links to Deals, which lists those
 * registrations first: the Overview holds no ids for them. Costs if wrong: one link.
 */
export function DealsBlock({ read }: { read: OverviewRead }) {
  const { deals, unread } = read.overview;
  const currency = read.dealsCurrency;
  const openList = useShortList({ open: { kind: 'deals', ids: deals?.open ?? [] } });
  const inPeriod = useShortList({ won: { kind: 'deals', ids: deals?.won ?? [] }, lost: { kind: 'deals', ids: deals?.lost ?? [] } });
  const money = (n: number, value: number) => n > 0 && (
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
                {money(deals.open.length, deals.openValue)}
              </Pair>
              <Pair label={COPY.OVERVIEW_WAITING} strong>
                <CountLink href={DEALS_ADDRESS} n={deals.waiting} label={COPY.OVERVIEW_COUNT(COPY.OVERVIEW_WAITING, deals.waiting)} />
              </Pair>
            </dl>
            {openList.shown && <ShortList id={openList.listId} list={openList.shown} read={read} className="mb-2" />}
          </div>
          <InPeriod period={read.overview.range.period}
            list={inPeriod.shown && <ShortList id={inPeriod.listId} list={inPeriod.shown} read={read} className="basis-full" />}>
            {([['won', COPY.OVERVIEW_WON, deals.won, deals.wonValue], ['lost', COPY.OVERVIEW_LOST, deals.lost, deals.lostValue]] as const).map(([key, label, ids, value]) => (
              <Pair key={key} label={label}>
                <CountButton {...inPeriod.opener(key)} label={COPY.OVERVIEW_COUNT(label, ids.length)} />
                {money(ids.length, value)}
              </Pair>
            ))}
          </InPeriod>
        </div>
      )}
    </Block>
  );
}
