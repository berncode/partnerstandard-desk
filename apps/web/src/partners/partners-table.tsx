'use client';

import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { COPY } from '@partner-desk/copy';
import type { Partner, PartnerBook } from '@partner-desk/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { HealthBadge, NotSignedBadge } from '@/maps/badges';
import { cn } from '@/ui/cn';
import { SavingName } from '@/ui/pieces';
import { partnerHref } from '@/partner/partner-model';
import type { ProgramOption } from '@/programs/title';
import { companyName, formatDate, mapHealthOf, marketNamesOf, programText, stageText, type MapsListed, type MarketOption } from './partners-model';

const cell = 'min-w-0 wrap-anywhere px-4 py-0.5 sm:px-7 md:table-cell md:px-3 md:py-2 md:align-middle md:first:pl-7 md:last:pr-7 print:px-2 print:first:pl-0 print:last:pr-0';
const fact = `${cell} grid grid-cols-[6rem_minmax(0,1fr)] before:text-xs before:text-ink-3 before:content-[attr(data-label)] md:before:hidden`;

/**
 * The list: a dense edge-to-edge table from a tablet up, and on a phone each partner is stacked cleanly, so nothing
 * scrolls sideways. A row opens the partner (the company name is the link; a click anywhere on the row does the same),
 * once its add is saved, and its partner type too (`savedIdFor`).
 */
export function PartnersTable({ partners, book, markets, programs = [], programsListed = true, mapHealth = false, maps, savedIdFor }: {
  partners: readonly Partner[]; book: PartnerBook; markets: readonly MarketOption[]; programs?: readonly ProgramOption[];
  /** False when the list of programs couldn't be read: a partner's program is then its stored id. */
  programsListed?: boolean;
  /** Shows the MAP health column (spec 5.7): the health and the next milestone the partner record keeps. */
  mapHealth?: boolean;
  /** The partner types with a MAP in the directory: a MAP with no health is "Nothing planned yet", not "No MAP". */
  maps?: MapsListed;
  savedIdFor: (id: string) => string | null;
}) {
  const router = useRouter();
  // The Program column shows once the company has a program, or a partner is in one (a deleted one, say).
  const showProgram = programs.length > 0 || partners.some((p) => p.programId !== null);
  const columns = [COPY.COLUMN_COMPANY, COPY.COLUMN_PARTNER_TYPE, COPY.COLUMN_STAGE, COPY.COLUMN_MARKETS,
    ...(showProgram ? [COPY.COLUMN_PROGRAM] : []), ...(mapHealth ? [COPY.COLUMN_MAP_HEALTH] : []), COPY.COLUMN_UPDATED];
  return (
    <div className="overflow-x-auto bg-canvas">
      <table className="block w-full text-[13px] md:table">
        <thead className="sr-only md:not-sr-only md:table-header-group">
          <tr className="border-b border-line bg-work-area text-left text-xs text-ink-2">
            {columns.map((title, i) => (
              <th key={title} scope="col" className={`h-8 px-3 font-medium whitespace-nowrap md:first:pl-7 md:last:pr-7 ${i === columns.length - 1 ? 'md:text-right' : ''}`}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {partners.map((p) => {
            const names = marketNamesOf(book, markets, p.id);
            const account = book.accounts.find((item) => item.id === p.accountId);
            // The page opens on this type, so both the company and the type must be saved.
            const id = savedIdFor(p.accountId);
            const href = id === null || savedIdFor(p.id) === null ? null : partnerHref(id, p.partnerType);
            const name = companyName(book, p);
            const program = programText(p, programs, programsListed);
            return (
              <tr key={p.id} data-testid="partner-row"
                className={cn('block border-b border-line py-2 md:table-row md:py-0', href && 'cursor-pointer transition-colors focus-within:bg-surface-2 hover:bg-surface-2')}
                onClick={(e) => { if (href && !(e.target as HTMLElement).closest('a')) router.push(href); }}>
                <td className={`${cell} mb-1 block md:mb-0`}>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    {href
                      ? <Link href={href} className="rounded-sm text-sm font-semibold text-ink outline-none hover:underline focus-visible:desk-focus">{name}</Link>
                      : <SavingName className="text-sm font-semibold text-ink">{name}</SavingName>}
                    {account?.website && <span className="text-xs text-ink-3">{account.website}</span>}
                  </div>
                </td>
                <td className={`${fact} text-ink-2 md:wrap-normal`} data-label={COPY.COLUMN_PARTNER_TYPE}>{PARTNER_TYPE_LABELS[p.partnerType]}</td>
                <td className={`${fact} md:wrap-normal min-[1152px]:whitespace-nowrap`} data-label={COPY.COLUMN_STAGE}>{stageText(p)}</td>
                <td className={`${fact} text-ink-2`} data-label={COPY.COLUMN_MARKETS}>
                  {names.length > 0 ? names.join(' and ') : <span className="text-ink-3">{COPY.NO_MARKET}</span>}
                </td>
                {showProgram && (
                  <td className={`${fact} text-ink-2`} data-label={COPY.COLUMN_PROGRAM}>
                    {program ? <span className={program === COPY.PROGRAM_GONE ? 'text-ink-3' : undefined}>{program}</span>
                      : <span className="text-ink-3">{COPY.NO_PROGRAM}</span>}
                  </td>
                )}
                {mapHealth && (
                  <td className={fact} data-label={COPY.COLUMN_MAP_HEALTH}>
                    <MapHealthCell partner={p} hasMap={maps?.has(p.id) ?? false} />
                  </td>
                )}
                <td className={`${fact} text-xs tabular-nums text-ink-3 md:text-right md:whitespace-nowrap`} data-label={COPY.COLUMN_UPDATED}>{formatDate(p.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A partner type's MAP health, as its MAP says it everywhere (ruling R6), and the next milestone's date. */
function MapHealthCell({ partner, hasMap }: { partner: Partner; hasMap: boolean }) {
  const health = mapHealthOf(partner, hasMap);
  if (health === 'not_signed') return <NotSignedBadge />;
  if (health === 'none') return <span className="text-ink-3">{COPY.NO_MAP}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <HealthBadge health={health} />
      {partner.mapNextMilestone && <span className="text-[11.5px] tabular-nums text-ink-3">{COPY.MAP_NEXT_ON(formatDate(partner.mapNextMilestone))}</span>}
    </div>
  );
}
