'use client';

// The open deals by stage: one column per open stage, each card a deal. The cards follow the Partners board's: the
// partner's link covers the card, and the page only reads.
import { formatMapDate } from '@/maps/format';
import { openByStage, stageSinceOf, type Currency, type Deal, type IsoDate } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import Link from 'next/link';
import { dealValue } from '@/deals/deal-row';
import type { DealPartner } from '@/deals/deals-page';
import { partnerHref } from '@/partner/partner-model';
import { BoardColumn, BoardColumns } from '@/ui/board';

// [builder's call] Cards follow sortDeals (newest update first), with no "longest in stage first" order; a deal with no
// since shows no line. Costs if wrong: one sort.
export function DealsBoard({ deals, partners, currency, today }: {
  deals: readonly Deal[]; partners: readonly DealPartner[]; currency: Currency | null; today: IsoDate;
}) {
  return (
    <BoardColumns>
      {openByStage(deals).map(({ stage, deals: inColumn }) => (
        <BoardColumn key={stage} title={DEAL_STAGE_LABELS[stage]} count={inColumn.length}>
          {inColumn.map((deal) => <Card key={deal.id} deal={deal} partner={partners.find((p) => p.id === deal.partnerId)} currency={currency} today={today} />)}
        </BoardColumn>
      ))}
    </BoardColumns>
  );
}

function Card({ deal, partner, currency, today }: { deal: Deal; partner: DealPartner | undefined; currency: Currency | null; today: IsoDate }) {
  const since = stageSinceOf(deal);
  return (
    <li data-testid="deal-card" className="relative min-w-0 rounded-xl border border-line bg-surface p-3 focus-within:ring-2 focus-within:ring-brand hover:border-ink-3">
      <p className="text-sm font-semibold break-words">{deal.customer}</p>
      {deal.name && <p className="mt-0.5 text-xs break-words text-ink-3">{deal.name}</p>}
      {partner ? (
        <>
          <Link href={partnerHref(partner.accountId, partner.partnerType, 'deals')} className="mt-2 block text-xs font-medium break-words outline-none after:absolute after:inset-0 after:rounded-xl">{partner.company}</Link>
          <p className="text-xs break-words text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</p>
        </>
      ) : (
        <p className="mt-2 text-xs font-medium text-ink-3">{COPY.DEALS_REMOVED_PARTNER}</p>
      )}
      {(deal.value !== null || since !== null) && (
        <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-ink-3">
          {deal.value !== null && <span className="tabular-nums text-ink-2">{dealValue(deal.value, currency)}</span>}
          {since !== null && <span>{COPY.DEAL_STAGE_SINCE(formatMapDate(since, today))}</span>}
        </p>
      )}
    </li>
  );
}
