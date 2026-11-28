'use client';

// New for PartnerStandard Desk (strategy overview, Task 5): the block "Markets". Every number here is one the Partners
// page shows exactly, so each opens Partners filtered (plan decision 14) and none needs a short list.
import type { OverviewRead } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { RECRUITMENT_STEPS, STEP_LABELS } from '@partner-desk/method';
import { partnersAddress } from '@/partners/partners-model';
import { AppLink } from '@/ui/preview';
import { Block, CELL_NAME, CELL_NUMBER, CountLink, EMPTY, HEAD, NAME, NOTE } from './block';
import { marketAddress } from './overview-links';

/** One row per market that is not archived, with the counts of its card; each number opens Partners filtered. */
export function MarketsBlock({ read }: { read: OverviewRead }) {
  const { markets, unread } = read.overview;
  return (
    <Block title={COPY.OVERVIEW_MARKETS} className="lg:col-span-2">
      {markets.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NO_MARKETS}</p> : (
        // Wider than a phone: the table scrolls sideways inside its card, never the page.
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_MARKET}</span></th>
                {RECRUITMENT_STEPS.map((step) => <th key={step} scope="col" className="py-1.5 pl-3 text-right font-medium">{STEP_LABELS[step]}</th>)}
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_SIGNED}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_CLOSED}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {markets.map(({ marketId, displayName, counts }) => (
                <tr key={marketId}>
                  <th scope="row" className={CELL_NAME}><AppLink href={marketAddress(marketId)} className={NAME}>{displayName}</AppLink></th>
                  {RECRUITMENT_STEPS.map((step) => (
                    <td key={step} className={CELL_NUMBER}>
                      <CountLink href={partnersAddress({ view: 'potential', stage: step, market: marketId })} n={counts.steps[step]}
                        label={COPY.OVERVIEW_CELL(displayName, STEP_LABELS[step], counts.steps[step])} />
                    </td>
                  ))}
                  <td className={CELL_NUMBER}>
                    <CountLink href={partnersAddress({ view: 'active', market: marketId })} n={counts.signed} label={COPY.OVERVIEW_CELL(displayName, COPY.OVERVIEW_SIGNED, counts.signed)} />
                  </td>
                  <td className={CELL_NUMBER}>
                    <CountLink href={partnersAddress({ view: 'closed', market: marketId })} n={counts.closed} label={COPY.OVERVIEW_CELL(displayName, COPY.OVERVIEW_CLOSED, counts.closed)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unread.markets > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_MARKETS(unread.markets)}</p>}
    </Block>
  );
}
