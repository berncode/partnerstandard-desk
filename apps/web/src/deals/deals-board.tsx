'use client';

// The open deals by stage: one column per open stage, each card a deal. The cards follow the Partners board's: the
// partner's link covers the card, and the page only reads.
import { formatMapDate } from '@/maps/format';
import { dealFlowOf, openByStage, shownLead, stageSinceOf, type Currency, type Deal, type DealFlow, type IsoDate } from '@partner-desk/core';
import { COPY, DEAL_LEAD_LABELS, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import Link from 'next/link';
import { dealValue } from '@/deals/deal-row';
import type { DealPartner } from '@/deals/deals-page';
import { partnerHref } from '@/partner/partner-model';
import { BoardColumn, BoardColumns } from '@/ui/board';

// [builder's call] Cards follow sortDeals (newest update first), with no "longest in stage first" order; a deal with no
// since shows no line. Costs if wrong: one sort.
// `flows`: the company's deal-flow agreements, for who leads each card's stage.
export function DealsBoard({ deals, partners, currency, today, flows }: {
  deals: readonly Deal[]; partners: readonly DealPartner[]; currency: Currency | null; today: IsoDate; flows: readonly DealFlow[];
}) {
  return (
    <BoardColumns>
      {openByStage(deals).map(({ stage, deals: inColumn }) => (
        <BoardColumn key={stage} title={DEAL_STAGE_LABELS[stage]} count={inColumn.length}>
          {inColumn.map((deal) => (
            <Card key={deal.id} deal={deal} partner={partners.find((p) => p.id === deal.partnerId)} currency={currency} today={today}
              lead={leadLine(deal, flows)} />
          ))}
        </BoardColumn>
      ))}
    </BoardColumns>
  );
}

/** Who leads the card's stage, as its row says it ("Together", "We lead · changed for this deal"); null with none. */
function leadLine(deal: Deal, flows: readonly DealFlow[]): string | null {
  const shown = shownLead(deal, dealFlowOf({ dealFlows: flows }, deal.partnerId));
  return shown === null ? null : COPY.DEAL_LEAD_SHOWN(DEAL_LEAD_LABELS[shown.lead], shown.changed);
}

/** The card's last line beside the value: since and the lead, either alone, or none. */
function sinceLine(since: IsoDate | null, lead: string | null, today: IsoDate): string | null {
  if (since === null) return lead;
  return lead === null ? COPY.DEAL_STAGE_SINCE(formatMapDate(since, today)) : COPY.DEAL_CARD_SINCE_LEAD(formatMapDate(since, today), lead);
}

function Card({ deal, partner, currency, today, lead }: {
  deal: Deal; partner: DealPartner | undefined; currency: Currency | null; today: IsoDate; lead: string | null;
}) {
  const since = sinceLine(stageSinceOf(deal), lead, today);
  return (
    <li data-testid="deal-card" className="relative min-w-0 rounded-md border border-line bg-surface p-2.5 transition-colors focus-within:ring-2 focus-within:ring-brand hover:border-line-strong">
      <p className="text-[13px] font-medium text-ink break-words">{deal.customer}</p>
      {deal.name && <p className="mt-0.5 text-xs break-words text-ink-3">{deal.name}</p>}
      {partner ? (
        <>
          <Link href={partnerHref(partner.accountId, partner.partnerType, 'deals')} className="mt-1.5 block text-xs font-medium text-ink-2 break-words outline-none after:absolute after:inset-0 after:rounded-md">{partner.company}</Link>
          <p className="text-[11.5px] break-words text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</p>
        </>
      ) : (
        <p className="mt-1.5 text-xs font-medium text-ink-3">{COPY.DEALS_REMOVED_PARTNER}</p>
      )}
      {(deal.value !== null || since !== null) && (
        <p className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-ink-3">
          {deal.value !== null && <span className="tabular-nums text-ink">{dealValue(deal.value, currency)}</span>}
          {since !== null && <span className="tabular-nums">{since}</span>}
        </p>
      )}
    </li>
  );
}
