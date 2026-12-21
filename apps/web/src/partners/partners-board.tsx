'use client';

// The stage columns and the cards follow the Recruitment app's board.
import { confirmedRecommendation, deskRecommendation, type Partner, type PartnerBook, type Recommendation } from '@partner-desk/core';
import { PARTNER_TYPE_LABELS, type View } from '@partner-desk/method';
import { COPY } from '@partner-desk/copy';
import Link from 'next/link';
import { Chip, type ChipTone } from '@/ui/chip';
import { cn } from '@/ui/cn';
import { BoardColumn, BoardColumns } from '@/ui/board';
import { SavingName } from '@/ui/pieces';
import { partnerHref } from '@/partner/partner-model';
import { columnsFor, companyName, marketNamesOf, type MarketOption } from './partners-model';

const RECOMMENDATION_TONE: Record<Recommendation['kind'], ChipTone> = { proceed: 'brand', call: 'info', not_now: 'warn', skip: 'danger', stop: 'danger' };

/** The board: one column per step (Potential) or per stage (Active). Columns sit side by side from a tablet up and stack on a phone. */
export function PartnersBoard({ view, partners, book, markets, savedIdFor }: {
  view: Exclude<View, 'closed'>; partners: readonly Partner[]; book: PartnerBook; markets: readonly MarketOption[];
  /** The id a link may use, or null while the add of the company or of its partner type is still being saved. */
  savedIdFor: (id: string) => string | null;
}) {
  const columns = columnsFor(partners, view);
  return (
    <BoardColumns>
      {columns.map(({ value, title, partners: inColumn }) => (
        <BoardColumn key={value} title={title} count={inColumn.length}>
          {inColumn.map((p) => {
            // The page opens on this type, so both the company and the type must be saved.
            const id = savedIdFor(p.accountId);
            const href = id === null || savedIdFor(p.id) === null ? null : partnerHref(id, p.partnerType);
            return <Card key={p.id} partner={p} name={companyName(book, p)} names={marketNamesOf(book, markets, p.id)} href={href} view={view} />;
          })}
        </BoardColumn>
      ))}
    </BoardColumns>
  );
}

/**
 * A partner on the board: company, type, markets and, in recruitment, the check's advice. The whole card opens the
 * partner, once its add is saved (`href` null until then).
 */
function Card({ partner: p, name, names, href, view }: { partner: Partner; name: string; names: string[]; href: string | null; view: View }) {
  const recommendation = view === 'potential' ? (confirmedRecommendation(p.confirmed) ?? deskRecommendation(p.desk)) : null;
  return (
    <li data-testid="partner-card" className={cn('relative min-w-0 rounded-md border border-line bg-surface p-2.5', href && 'transition-colors focus-within:desk-focus hover:border-line-strong')}>
      {href
        ? <Link href={href} className="block text-[13px] font-medium text-ink break-words outline-none after:absolute after:inset-0 after:rounded-md">{name}</Link>
        : <SavingName className="text-[13px] font-medium text-ink">{name}</SavingName>}
      <p className="mt-0.5 text-xs break-words text-ink-3">{PARTNER_TYPE_LABELS[p.partnerType]}</p>
      {recommendation && <div className="mt-1.5"><Chip tone={RECOMMENDATION_TONE[recommendation.kind]}>{recommendation.text}</Chip></div>}
      <p className="mt-1.5 text-xs break-words text-ink-3">{names.length > 0 ? names.join(' and ') : COPY.NO_MARKET}</p>
    </li>
  );
}
